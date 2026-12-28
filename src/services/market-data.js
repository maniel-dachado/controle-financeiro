/**
 * Serviço de cotações de mercado com cache (memória + localStorage, TTL 5 min),
 * timeout de 10s, conversão segura para centavos inteiros e fallback gracioso.
 *
 * Nenhum token de API de terceiros fica no frontend: cotações B3 usam a
 * Edge Function autenticada do Supabase (`market-quotes`).
 */

import { isTimestamp } from "../domain/types.js";
import { parseDateBr } from "../domain/dates.js";

const CACHE_KEY = "controle-financeiro:market-cache:v2";
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const CDI_CACHE_KEY = "__bcb_cdi_bps__";
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** @type {Record<string, string>} */
const COINGECKO_IDS = {
  BTC: "bitcoin",
  ETH: "ethereum",
  SOL: "solana",
  USDT: "tether",
  USDC: "usd-coin",
};

/** @type {Record<string, string>} */
const FX_PAIRS = {
  USD: "USD-BRL",
  EUR: "EUR-BRL",
  GBP: "GBP-BRL",
};

const TICKER_PATTERN = /^[A-Z0-9]{4,8}$/;
const B3_BATCH_SIZE = 20; // Limite por requisição da função market-quotes.

/**
 * @typedef {{ priceCents: number, lastQuotedAt: string, source: string }} QuoteUpdate
 * @typedef {{ symbol: string, reason: string }} QuoteError
 * @typedef {{ symbol: string, source: "fixed_rate", message: string }} QuoteNote
 * @typedef {{ symbol: string, quoteSource: string }} InvestmentQuoteTarget
 * @typedef {{ url: string, anonKey: string }} SupabaseConfigLike
 * @typedef {{ access_token: string }} SupabaseSessionLike
 * @typedef {{ supabaseConfig?: SupabaseConfigLike | null, session?: SupabaseSessionLike | null, getB3Session?: () => Promise<SupabaseSessionLike> }} QuoteAuth
 * @typedef {{ priceCents: number, lastQuotedAt: string, source: string, cachedAt: number }} CachedQuoteEntry
 * @typedef {{
 *   updates: Record<string, QuoteUpdate>,
 *   errors: QuoteError[],
 *   notes: QuoteNote[],
 *   updatedAt: string,
 * }} RefreshQuotesResult
 */

/** @type {Map<string, CachedQuoteEntry>} */
const memoryCache = new Map();
let cacheLoaded = false;

/**
 * @param {string} symbol
 * @returns {string}
 */
function normalizeSymbol(symbol) {
  return symbol.trim().toUpperCase();
}

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function toPositiveCents(value) {
  const num = typeof value === "string" ? Number(value) : value;
  if (typeof num !== "number" || !Number.isFinite(num) || num <= 0) return null;
  const cents = Math.round(num * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

/** @param {unknown} seconds */
function providerTime(seconds) {
  if (typeof seconds === "string" && /^\d+$/.test(seconds)) seconds = Number(seconds);
  if (typeof seconds !== "number" || !Number.isSafeInteger(seconds) || seconds <= 0 ||
      seconds * 1000 > Date.now() + MAX_FUTURE_SKEW_MS) return null;
  return new Date(seconds * 1000).toISOString();
}

function loadCacheFromStorage() {
  if (cacheLoaded) return;
  cacheLoaded = true;
  try {
    const raw = globalThis.window?.localStorage?.getItem(CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (UNSAFE_KEYS.has(key)) continue;
      if (
        !entry ||
        typeof entry !== "object" ||
        Array.isArray(entry) ||
        Object.hasOwn(entry, "__proto__") ||
        Object.hasOwn(entry, "constructor") ||
        Object.hasOwn(entry, "prototype")
      ) {
        continue;
      }
      const isValidPrice = key === CDI_CACHE_KEY
        ? typeof entry.priceCents === "number" && Number.isSafeInteger(entry.priceCents) && entry.priceCents >= 0
        : typeof entry.priceCents === "number" && Number.isSafeInteger(entry.priceCents) && entry.priceCents > 0;
      if (
        isValidPrice &&
        isTimestamp(entry.lastQuotedAt) &&
        typeof entry.source === "string" &&
        typeof entry.cachedAt === "number" &&
        Number.isFinite(entry.cachedAt) &&
        entry.cachedAt <= now + MAX_FUTURE_SKEW_MS
      ) {
        memoryCache.set(key, /** @type {CachedQuoteEntry} */ (entry));
      }
    }
  } catch {
    // Cache inválido ou indisponível: ignora silenciosamente.
  }
}

function persistCacheToStorage() {
  try {
    const storage = globalThis.window?.localStorage;
    if (!storage) return;
    /** @type {Record<string, CachedQuoteEntry>} */
    const snapshot = Object.create(null);
    const now = Date.now();
    for (const [key, entry] of memoryCache.entries()) {
      if (UNSAFE_KEYS.has(key)) continue;
      if (entry.cachedAt <= now + MAX_FUTURE_SKEW_MS && now - entry.cachedAt < CACHE_TTL_MS) {
        snapshot[key] = entry;
      } else {
        memoryCache.delete(key);
      }
    }
    storage.setItem(CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // Sem espaço ou storage bloqueado: mantém apenas em memória.
  }
}

/**
 * @param {string} key
 * @param {boolean} force
 * @returns {QuoteUpdate | null}
 */
function readCached(key, force) {
  if (force) return null;
  loadCacheFromStorage();
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt >= CACHE_TTL_MS) {
    memoryCache.delete(key);
    return null;
  }
  return {
    priceCents: entry.priceCents,
    lastQuotedAt: entry.lastQuotedAt,
    source: entry.source,
  };
}

/**
 * @param {string} key
 * @param {QuoteUpdate} update
 */
function writeCached(key, update) {
  loadCacheFromStorage();
  memoryCache.set(key, { ...update, cachedAt: Date.now() });
}

/**
 * @param {string} url
 * @param {RequestInit} [init]
 * @returns {Promise<Response>}
 */
async function fetchWithTimeout(url, init = {}) {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function formatFetchError(error) {
  if (error && typeof error === "object" && "name" in error && error.name === "AbortError") {
    return "Tempo limite esgotado ao buscar cotação.";
  }
  return "Falha de rede ao buscar cotação.";
}

/**
 * @param {string[]} symbols
 * @param {Record<string, QuoteUpdate>} updates
 * @param {QuoteError[]} errors
 */
async function fetchCryptoQuotes(symbols, updates, errors) {
  /** @type {Array<{ symbol: string, coinId: string }>} */
  const supported = [];
  for (const symbol of symbols) {
    const coinId = Object.hasOwn(COINGECKO_IDS, symbol) ? COINGECKO_IDS[symbol] : undefined;
    if (!coinId) {
      errors.push({ symbol, reason: "Criptomoeda não suportada para cotação automática." });
    } else {
      supported.push({ symbol, coinId });
    }
  }
  if (!supported.length) return;

  const idsParam = [...new Set(supported.map((item) => item.coinId))].join(",");
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(idsParam)}&vs_currencies=brl&include_last_updated_at=true`;

  try {
    const response = await fetchWithTimeout(url, { headers: { Accept: "application/json" } });
    if (!response.ok) {
      for (const { symbol } of supported) {
        errors.push({ symbol, reason: `API de cripto indisponível (HTTP ${response.status}).` });
      }
      return;
    }
    const data = /** @type {Record<string, { brl?: unknown, last_updated_at?: unknown }>} */ (await response.json());
    for (const { symbol, coinId } of supported) {
      const priceCents = toPositiveCents(data?.[coinId]?.brl);
      if (priceCents === null) {
        errors.push({ symbol, reason: "Cotação BRL não retornada pela CoinGecko." });
        continue;
      }
      const lastQuotedAt = providerTime(data[coinId].last_updated_at);
      if (!lastQuotedAt) {
        errors.push({ symbol, reason: "Horário da cotação inválido na CoinGecko." });
        continue;
      }
      const update = { priceCents, lastQuotedAt, source: "crypto_public" };
      updates[`${update.source}:${symbol}`] = update;
      writeCached(`crypto_public:${symbol}`, update);
    }
  } catch (error) {
    const reason = formatFetchError(error);
    for (const { symbol } of supported) {
      errors.push({ symbol, reason });
    }
  }
}

/**
 * @param {string[]} symbols
 * @param {Record<string, QuoteUpdate>} updates
 * @param {QuoteError[]} errors
 */
async function fetchFxQuotes(symbols, updates, errors) {
  /** @type {Array<{ symbol: string, pair: string, key: string }>} */
  const supported = [];
  for (const symbol of symbols) {
    const pair = Object.hasOwn(FX_PAIRS, symbol) ? FX_PAIRS[symbol] : undefined;
    if (!pair) {
      errors.push({ symbol, reason: "Moeda não suportada para cotação automática." });
    } else {
      supported.push({ symbol, pair, key: pair.replace("-", "") });
    }
  }
  if (!supported.length) return;

  const pairsParam = [...new Set(supported.map((item) => item.pair))].join(",");
  const url = `https://economia.awesomeapi.com.br/last/${pairsParam}`;

  try {
    const response = await fetchWithTimeout(url, { headers: { Accept: "application/json" } });
    if (!response.ok) {
      for (const { symbol } of supported) {
        errors.push({ symbol, reason: `API de câmbio indisponível (HTTP ${response.status}).` });
      }
      return;
    }
    const data = /** @type {Record<string, { bid?: unknown, timestamp?: unknown }>} */ (await response.json());
    for (const { symbol, key } of supported) {
      const priceCents = toPositiveCents(data?.[key]?.bid);
      if (priceCents === null) {
        errors.push({ symbol, reason: "Cotação não retornada pela AwesomeAPI." });
        continue;
      }
      const lastQuotedAt = providerTime(data[key].timestamp);
      if (!lastQuotedAt) {
        errors.push({ symbol, reason: "Horário da cotação inválido na AwesomeAPI." });
        continue;
      }
      const update = { priceCents, lastQuotedAt, source: "fx_public" };
      updates[`${update.source}:${symbol}`] = update;
      writeCached(`fx_public:${symbol}`, update);
    }
  } catch (error) {
    const reason = formatFetchError(error);
    for (const { symbol } of supported) {
      errors.push({ symbol, reason });
    }
  }
}

/**
 * @param {string[]} symbols
 * @param {QuoteAuth} auth
 * @param {Record<string, QuoteUpdate>} updates
 * @param {QuoteError[]} errors
 */
async function fetchB3Quotes(symbols, auth, updates, errors) {
  if (symbols.length > B3_BATCH_SIZE) {
    for (let i = 0; i < symbols.length; i += B3_BATCH_SIZE) {
      await fetchB3Quotes(symbols.slice(i, i + B3_BATCH_SIZE), auth, updates, errors);
    }
    return;
  }
  /** @type {string[]} */
  const validSymbols = [];
  for (const symbol of symbols) {
    if (!TICKER_PATTERN.test(symbol)) {
      errors.push({ symbol, reason: "Ticker B3 inválido." });
    } else {
      validSymbols.push(symbol);
    }
  }
  if (!validSymbols.length) return;

  const supabaseUrl = auth.supabaseConfig?.url?.replace(/\/+$/, "");
  const anonKey = auth.supabaseConfig?.anonKey;
  let accessToken = auth.session?.access_token;
  if (auth.getB3Session && supabaseUrl && anonKey) {
    try {
      accessToken = (await auth.getB3Session()).access_token;
    } catch {
      for (const symbol of validSymbols) {
        errors.push({ symbol, reason: "Não foi possível validar a sessão da B3. Confira sua conexão e o login no Supabase." });
      }
      return;
    }
  }

  if (!supabaseUrl || !supabaseUrl.startsWith("https://") || !anonKey || !accessToken) {
    for (const symbol of validSymbols) {
      errors.push({
        symbol,
        reason: "Configure o Supabase e faça login para atualizar cotações da B3.",
      });
    }
    return;
  }

  try {
    const response = await fetchWithTimeout(`${supabaseUrl}/functions/v1/market-quotes`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ symbols: validSymbols }),
    });

    if (!response.ok) {
      for (const symbol of validSymbols) {
        errors.push({
          symbol,
          reason: response.status === 401
            ? "Sessão expirada. Faça login novamente no Supabase."
            : `Edge Function indisponível (HTTP ${response.status}).`,
        });
      }
      return;
    }

    const payload = /** @type {{ quotes?: unknown, errors?: unknown }} */ (await response.json());
    const validSet = new Set(validSymbols);
    /** @type {Set<string>} */
    const received = new Set();

    if (Array.isArray(payload?.quotes)) {
      for (const item of payload.quotes) {
        if (!item || typeof item !== "object") continue;
        const symbol = typeof item.symbol === "string" ? normalizeSymbol(item.symbol) : "";
        if (!validSet.has(symbol)) continue;
        const priceCents = typeof item.priceCents === "number" && Number.isSafeInteger(item.priceCents) && item.priceCents > 0
          ? item.priceCents
          : null;
        if (priceCents === null) continue;
        const quoteTime = item.updatedAt;
        if (!isTimestamp(quoteTime) || Date.parse(quoteTime) > Date.now() + MAX_FUTURE_SKEW_MS) continue;
        const update = { priceCents, lastQuotedAt: quoteTime, source: "edge_b3" };
        updates[`${update.source}:${symbol}`] = update;
        writeCached(`edge_b3:${symbol}`, update);
        received.add(symbol);
      }
    }

    if (Array.isArray(payload?.errors)) {
      for (const item of payload.errors) {
        if (!item || typeof item !== "object") continue;
        const symbol = typeof item.symbol === "string" ? normalizeSymbol(item.symbol) : "";
        if (!symbol || received.has(symbol)) continue;
        const reason = typeof item.reason === "string" && item.reason.trim()
          ? item.reason.trim()
          : "Cotação não encontrada.";
        errors.push({ symbol, reason });
        received.add(symbol);
      }
    }

    for (const symbol of validSymbols) {
      if (!received.has(symbol)) {
        errors.push({ symbol, reason: "Cotação não retornada pelo servidor." });
      }
    }
  } catch (error) {
    const reason = formatFetchError(error);
    for (const symbol of validSymbols) {
      errors.push({ symbol, reason });
    }
  }
}

/**
 * Atualiza cotações em lote sem lançar exceções (retorna parciais + erros por ativo).
 * As chaves de `updates` combinam fonte e símbolo normalizado, como no cache.
 *
 * @param {InvestmentQuoteTarget[]} investments
 * @param {QuoteAuth & { force?: boolean }} [options]
 * @returns {Promise<RefreshQuotesResult>}
 */
export async function refreshQuotes(investments, options = {}) {
  const { supabaseConfig = null, session = null, force = false } = options;
  const updatedAt = new Date().toISOString();
  /** @type {Record<string, QuoteUpdate>} */
  const updates = {};
  /** @type {QuoteError[]} */
  const errors = [];
  /** @type {QuoteNote[]} */
  const notes = [];

  if (!Array.isArray(investments) || investments.length === 0) {
    return { updates, errors, notes, updatedAt };
  }

  /** @type {Set<string>} */
  const cryptoPending = new Set();
  /** @type {Set<string>} */
  const fxPending = new Set();
  /** @type {Set<string>} */
  const b3Pending = new Set();
  /** @type {Set<string>} */
  const notedFixed = new Set();

  for (const asset of investments) {
    if (!asset || typeof asset.symbol !== "string" || typeof asset.quoteSource !== "string") continue;
    const symbol = normalizeSymbol(asset.symbol);
    if (!symbol) continue;

    if (asset.quoteSource === "manual") continue;
    if (asset.quoteSource === "fixed_rate") {
      if (!notedFixed.has(symbol)) {
        notedFixed.add(symbol);
        notes.push({
          symbol,
          source: "fixed_rate",
          message: "Renda fixa calculada localmente pela taxa anual e dias decorridos.",
        });
      }
      continue;
    }

    if (
      asset.quoteSource !== "crypto_public" &&
      asset.quoteSource !== "fx_public" &&
      asset.quoteSource !== "edge_b3"
    ) {
      continue;
    }

    const cached = readCached(`${asset.quoteSource}:${symbol}`, force);
    if (cached) {
      updates[`${asset.quoteSource}:${symbol}`] = cached;
      continue;
    }

    if (asset.quoteSource === "crypto_public") cryptoPending.add(symbol);
    if (asset.quoteSource === "fx_public") fxPending.add(symbol);
    if (asset.quoteSource === "edge_b3") b3Pending.add(symbol);
  }

  await Promise.all([
    fetchCryptoQuotes([...cryptoPending], updates, errors),
    fetchFxQuotes([...fxPending], updates, errors),
    fetchB3Quotes([...b3Pending], { supabaseConfig, session, getB3Session: options.getB3Session }, updates, errors),
  ]);

  persistCacheToStorage();

  return { updates, errors, notes, updatedAt };
}

/**
 * Busca a taxa CDI anualizada mais recente (em bps, ex.: 1490 = 14,90% a.a.)
 * na API pública do Banco Central (SGS série 4389).
 * Retorna `null` em caso de falha ou indisponibilidade.
 *
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<{bps: number, date: string} | null>}
 */
export async function fetchCdiQuote(options = {}) {
  const { force = false } = options;
  const cached = readCached(CDI_CACHE_KEY, force);
  if (cached) return { bps: cached.priceCents, date: cached.lastQuotedAt.slice(0, 10) };

  try {
    const response = await fetchWithTimeout(
      "https://api.bcb.gov.br/dados/serie/bcdata.sgs.4389/dados/ultimos/1?formato=json",
      { headers: { Accept: "application/json" } },
    );
    if (!response.ok) return null;
    const rows = await response.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const date = parseDateBr(rows[0]?.data);
    if (!date) return null;
    const rawVal = rows[0]?.valor;
    const value = typeof rawVal === "number"
      ? rawVal
      : typeof rawVal === "string" && rawVal.trim() !== ""
        ? Number(rawVal)
        : NaN;
    if (!Number.isFinite(value) || value < 0 || value > 1000) return null;
    const bps = Math.round(value * 100);
    if (!Number.isSafeInteger(bps)) return null;

    writeCached(CDI_CACHE_KEY, {
      priceCents: bps,
      lastQuotedAt: date + "T00:00:00.000Z",
      source: "bcb_sgs_4389",
    });
    persistCacheToStorage();
    return { bps, date };
  } catch {
    return null;
  }
}

/** @param {{ force?: boolean }} [options] */
export async function fetchCdiAnnualRateBps(options = {}) {
  return (await fetchCdiQuote(options))?.bps ?? null;
}
