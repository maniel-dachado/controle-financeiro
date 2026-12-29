// Supabase Edge Function (Deno): market-quotes
// Busca cotações da B3 via brapi.dev mantendo BRAPI_TOKEN apenas no servidor.
//
// Segredos necessários no Supabase (Dashboard -> Edge Functions -> Secrets):
//   - BRAPI_TOKEN     (necessário fora dos quatro símbolos públicos)
//   - ALLOWED_ORIGIN  (substitui as origens padrão por uma lista separada por vírgula)
//
// Variáveis fornecidas automaticamente pelo runtime do Supabase:
//   - SUPABASE_URL
//   - SUPABASE_PUBLISHABLE_KEYS (ou SUPABASE_ANON_KEY em projetos antigos)

const TICKER_REGEX = /^[A-Z0-9]{4,8}$/;
const PUBLIC_SYMBOLS = new Set(["PETR4", "VALE3", "ITUB4", "MGLU3"]);
const SITE_ORIGINS = "https://maniel-dachado.github.io,http://127.0.0.1:8080,http://localhost:8080,http://127.0.0.1:8187";
const MAX_SYMBOLS_PER_REQUEST = 20;
const REQUEST_TIMEOUT_MS = 10_000;

interface QuoteItem {
  symbol: string;
  priceCents: number;
  updatedAt: string;
}

interface QuoteError {
  symbol: string;
  reason: string;
}

function resolveAllowedOrigin(requestOrigin: string | null): string | null {
  if (!requestOrigin) return null;
  const configured = (Deno.env.get("ALLOWED_ORIGIN") ?? SITE_ORIGINS)
    .split(",")
    .map((item) => item.trim().replace(/\/+$/, "").toLowerCase())
    .filter(Boolean);

  if (configured.length === 0) {
    // Fail-closed: exige configuração explícita de ALLOWED_ORIGIN.
    return null;
  }
  const normalizedOrigin = requestOrigin.trim().replace(/\/+$/, "").toLowerCase();
  return configured.includes(normalizedOrigin) ? requestOrigin : null;
}

function corsHeaders(origin: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Content-Type": "application/json; charset=utf-8",
  };
  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders(origin),
  });
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function publicApiKey(): string | undefined {
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) {
    try {
      const key = JSON.parse(raw)?.default;
      if (typeof key === "string" && key.trim()) return key.trim();
    } catch {
      // Tenta a chave pública legada sem registrar o conteúdo das variáveis.
    }
  }
  return Deno.env.get("SUPABASE_ANON_KEY")?.trim();
}

async function isAuthenticatedUser(authHeader: string | null): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.replace(/\/+$/, "");
  const key = publicApiKey();
  if (!supabaseUrl || !key) return false;

  try {
    const response = await fetchWithTimeout(`${supabaseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: key,
        Authorization: authHeader,
      },
    });
    return response.ok;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  const requestOrigin = req.headers.get("Origin");
  const allowedOrigin = resolveAllowedOrigin(requestOrigin);

  if (req.method === "OPTIONS") {
    if (requestOrigin && !allowedOrigin) {
      return jsonResponse({ error: "Origem não permitida." }, 403, null);
    }
    return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin) });
  }

  if (requestOrigin && !allowedOrigin) {
    return jsonResponse({ error: "Origem não permitida." }, 403, null);
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Use método POST." }, 405, allowedOrigin);
  }

  const authenticated = await isAuthenticatedUser(req.headers.get("Authorization"));
  if (!authenticated) {
    return jsonResponse({ error: "Autenticação obrigatória." }, 401, allowedOrigin);
  }

  const brapiToken = Deno.env.get("BRAPI_TOKEN")?.trim();

  let body: { symbols?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "JSON inválido." }, 400, allowedOrigin);
  }

  if (!Array.isArray(body?.symbols) || body.symbols.length === 0) {
    return jsonResponse({ error: "Informe a lista 'symbols'." }, 400, allowedOrigin);
  }
  if (body.symbols.length > MAX_SYMBOLS_PER_REQUEST) {
    return jsonResponse(
      { error: `Limite máximo de ${MAX_SYMBOLS_PER_REQUEST} ativos por chamada.` },
      400,
      allowedOrigin,
    );
  }

  const validSymbols: string[] = [];
  const seen = new Set<string>();
  const errors: QuoteError[] = [];
  let requiresToken = false;

  for (const rawSymbol of body.symbols) {
    if (typeof rawSymbol !== "string") continue;
    const symbol = rawSymbol.trim().toUpperCase();
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    if (!TICKER_REGEX.test(symbol)) {
      errors.push({ symbol, reason: "Ticker inválido." });
    } else if (!brapiToken && !PUBLIC_SYMBOLS.has(symbol)) {
      requiresToken = true;
      errors.push({ symbol, reason: "Configure BRAPI_TOKEN no Supabase para consultar este ativo." });
    } else {
      validSymbols.push(symbol);
    }
  }

  if (validSymbols.length === 0) {
    return jsonResponse({ quotes: [], errors }, requiresToken ? 200 : 400, allowedOrigin);
  }

  // A brapi exige vírgulas literais entre tickers já validados como alfanuméricos.
  const url = `https://brapi.dev/api/quote/${validSymbols.join(",")}`;
  const quotes: QuoteItem[] = [];

  try {
    const response = await fetchWithTimeout(url, {
      method: "GET",
      headers: {
        ...(brapiToken ? { Authorization: `Bearer ${brapiToken}` } : {}),
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      for (const symbol of validSymbols) {
        errors.push({ symbol, reason: `brapi.dev retornou HTTP ${response.status}.` });
      }
      return jsonResponse({ quotes, errors }, 200, allowedOrigin);
    }

    const payload = await response.json();
    const results = Array.isArray(payload?.results) ? payload.results : [];
    const returned = new Set<string>();

    for (const item of results) {
      const symbol = typeof item?.symbol === "string" ? item.symbol.trim().toUpperCase() : "";
      const price = Number(item?.regularMarketPrice);
      if (!validSymbols.includes(symbol) || returned.has(symbol) || !Number.isFinite(price) || price <= 0) continue;
      const priceCents = Math.round(price * 100);
      if (!Number.isSafeInteger(priceCents) || priceCents <= 0) continue;

      const marketTime = item?.regularMarketTime;
      if (typeof marketTime !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/.test(marketTime) ||
          !Number.isFinite(Date.parse(marketTime))) {
        errors.push({ symbol, reason: "Horário da cotação indisponível. Preço anterior mantido." });
        returned.add(symbol);
        continue;
      }
      const updatedAt = new Date(marketTime).toISOString();
      quotes.push({ symbol, priceCents, updatedAt });
      returned.add(symbol);
    }

    for (const symbol of validSymbols) {
      if (!returned.has(symbol)) {
        errors.push({ symbol, reason: "Cotação não encontrada." });
      }
    }

    return jsonResponse({ quotes, errors }, 200, allowedOrigin);
  } catch (error) {
    const reason = error instanceof Error && error.name === "AbortError"
      ? "Tempo limite esgotado ao consultar brapi.dev."
      : "Erro de rede ao consultar brapi.dev.";
    for (const symbol of validSymbols) {
      errors.push({ symbol, reason });
    }
    return jsonResponse({ quotes, errors }, 200, allowedOrigin);
  }
});
