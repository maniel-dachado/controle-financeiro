/**
 * Funções puras para validação e cálculo de posição/carteira de investimentos.
 */
import { isTimestamp, isValidIsoDate } from "./types.js";

/**
 * @typedef {import("./contracts.js").AssetClass} AssetClass
 * @typedef {import("./contracts.js").QuoteSource} QuoteSource
 * @typedef {import("./contracts.js").InvestmentAsset} InvestmentAsset
 */

/** @type {readonly AssetClass[]} */
export const ASSET_CLASSES = ["fixed_income", "stock", "fii", "crypto", "cash", "other"];

/** @type {readonly QuoteSource[]} */
export const QUOTE_SOURCES = ["manual", "fixed_rate", "crypto_public", "fx_public", "edge_b3"];

const MS_PER_DAY = 86_400_000;
export const MAX_ANNUAL_RATE_BPS = 100_000;
export const MAX_SYMBOL_LENGTH = 32;

/**
 * Converte data ISO válida para número inteiro de dias UTC.
 * @param {string} iso
 * @returns {number}
 */
function utcDayNumber(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(0);
  dt.setUTCFullYear(y, m - 1, d);
  return Math.floor(dt.getTime() / MS_PER_DAY);
}

/**
 * Valida um ativo de investimento antes de salvar ou importar.
 * @param {Partial<InvestmentAsset>} asset
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateInvestmentAsset(asset) {
  const errors = [];

  if (!asset || typeof asset !== "object") {
    return { ok: false, errors: ["Dados do investimento inválidos."] };
  }
  if (typeof asset.symbol !== "string" || !asset.symbol.trim() ||
      asset.symbol !== asset.symbol.trim() || asset.symbol.length > MAX_SYMBOL_LENGTH) {
    errors.push(`Código/símbolo do ativo é obrigatório, sem espaços nas pontas e com até ${MAX_SYMBOL_LENGTH} caracteres.`);
  }
  if (typeof asset.name !== "string" || !asset.name.trim()) {
    errors.push("Nome do ativo é obrigatório.");
  }
  if (typeof asset.assetClass !== "string" || !ASSET_CLASSES.includes(/** @type {AssetClass} */ (asset.assetClass))) {
    errors.push("Classe de ativo inválida.");
  }
  if (typeof asset.quantity !== "number" || !Number.isFinite(asset.quantity) || asset.quantity <= 0) {
    errors.push("Quantidade deve ser um número finito maior que zero.");
  }
  if (typeof asset.avgCostCents !== "number" || !Number.isSafeInteger(asset.avgCostCents) || asset.avgCostCents < 0) {
    errors.push("Preço médio deve ser um inteiro seguro maior ou igual a zero.");
  }
  if (typeof asset.currentPriceCents !== "number" || !Number.isSafeInteger(asset.currentPriceCents) ||
      asset.currentPriceCents < 0) {
    errors.push("Preço atual deve ser um inteiro seguro maior ou igual a zero.");
  }
  if (typeof asset.quoteSource !== "string" || !QUOTE_SOURCES.includes(/** @type {QuoteSource} */ (asset.quoteSource))) {
    errors.push("Fonte de cotação inválida.");
  }
  if (!isValidIsoDate(asset.purchaseDate ?? "")) {
    errors.push("Data de compra inválida (use YYYY-MM-DD).");
  }
  if (asset.annualRateBps !== undefined) {
    if (typeof asset.annualRateBps !== "number" || !Number.isSafeInteger(asset.annualRateBps) ||
        asset.annualRateBps < 0 || asset.annualRateBps > MAX_ANNUAL_RATE_BPS) {
      errors.push(`Taxa anual (bps) deve ser um inteiro entre 0 e ${MAX_ANNUAL_RATE_BPS}.`);
    }
  }
  if (asset.lastQuotedAt !== undefined && !isTimestamp(asset.lastQuotedAt)) {
    errors.push("Data da última cotação inválida.");
  }
  if (asset.notes !== undefined && typeof asset.notes !== "string") {
    errors.push("Observações devem ser texto.");
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/**
 * Estima o preço unitário de um ativo de renda fixa com capitalização diária composta.
 * @param {Pick<InvestmentAsset, "avgCostCents" | "annualRateBps" | "purchaseDate">} asset
 * @param {string} asOfDate
 * @returns {number}
 */
export function estimateFixedIncomePriceCents(asset, asOfDate) {
  if (!isValidIsoDate(asset.purchaseDate) || !isValidIsoDate(asOfDate)) {
    return asset.avgCostCents;
  }
  const days = Math.max(0, utcDayNumber(asOfDate) - utcDayNumber(asset.purchaseDate));
  const bps = asset.annualRateBps ?? 0;
  if (days === 0 || bps <= 0) return asset.avgCostCents;

  const rate = bps / 10_000;
  const estimated = Math.round(asset.avgCostCents * Math.pow(1 + rate, days / 365));
  if (!Number.isFinite(estimated) || estimated > Number.MAX_SAFE_INTEGER) {
    return Number.MAX_SAFE_INTEGER;
  }
  return Math.max(0, estimated);
}

/**
 * @typedef {{
 *   investedCents: number,
 *   currentValueCents: number,
 *   gainCents: number,
 *   gainPct: number
 * }} InvestmentPosition
 */

/**
 * Calcula valor investido, valor atual e rentabilidade de um ativo.
 * @param {InvestmentAsset} asset
 * @param {string} [asOfDate]
 * @returns {InvestmentPosition}
 */
export function calculatePosition(asset, asOfDate) {
  const unitPriceCents = asset.quoteSource === "fixed_rate" &&
      asOfDate !== undefined && isValidIsoDate(asOfDate) && typeof asset.annualRateBps === "number"
    ? estimateFixedIncomePriceCents(asset, asOfDate)
    : asset.currentPriceCents;

  const investedCents = Math.round(asset.quantity * asset.avgCostCents);
  const currentValueCents = Math.round(asset.quantity * unitPriceCents);
  if (!Number.isSafeInteger(investedCents) || !Number.isSafeInteger(currentValueCents)) {
    throw new RangeError("Valor da posição fora do intervalo seguro de centavos.");
  }

  const gainCents = currentValueCents - investedCents;
  const gainPct = investedCents === 0
    ? 0
    : Math.round((gainCents / investedCents) * 10_000) / 100;

  return { investedCents, currentValueCents, gainCents, gainPct };
}

/**
 * @typedef {InvestmentPosition & {
 *   id: string,
 *   symbol: string,
 *   name: string,
 *   assetClass: AssetClass,
 *   quantity: number,
 *   quoteSource: QuoteSource,
 *   unitPriceCents: number
 * }} PortfolioPositionItem
 */

/**
 * @typedef {{
 *   totalInvestedCents: number,
 *   totalCurrentCents: number,
 *   totalGainCents: number,
 *   totalGainPct: number,
 *   byClassCents: Record<string, number>,
 *   positions: PortfolioPositionItem[]
 * }} PortfolioSummary
 */

/**
 * Resume toda a carteira de investimentos e a alocação por classe.
 * @param {InvestmentAsset[]} [investments]
 * @param {string} [asOfDate]
 * @returns {PortfolioSummary}
 */
export function summarizePortfolio(investments = [], asOfDate) {
  let totalInvestedCents = 0;
  let totalCurrentCents = 0;
  /** @type {Map<string, number>} */
  const byClass = new Map();
  /** @type {PortfolioPositionItem[]} */
  const positions = [];

  for (const asset of investments) {
    const unitPriceCents = asset.quoteSource === "fixed_rate" &&
        asOfDate !== undefined && isValidIsoDate(asOfDate) && typeof asset.annualRateBps === "number"
      ? estimateFixedIncomePriceCents(asset, asOfDate)
      : asset.currentPriceCents;
    const position = calculatePosition(asset, asOfDate);

    totalInvestedCents += position.investedCents;
    totalCurrentCents += position.currentValueCents;
    const nextClassTotal = (byClass.get(asset.assetClass) ?? 0) + position.currentValueCents;
    if (!Number.isSafeInteger(totalInvestedCents) || !Number.isSafeInteger(totalCurrentCents) ||
        !Number.isSafeInteger(nextClassTotal)) {
      throw new RangeError("Total da carteira fora do intervalo seguro de centavos.");
    }
    byClass.set(asset.assetClass, nextClassTotal);

    positions.push({
      id: asset.id,
      symbol: asset.symbol,
      name: asset.name,
      assetClass: asset.assetClass,
      quantity: asset.quantity,
      quoteSource: asset.quoteSource,
      unitPriceCents,
      ...position,
    });
  }

  const totalGainCents = totalCurrentCents - totalInvestedCents;
  const totalGainPct = totalInvestedCents === 0
    ? 0
    : Math.round((totalGainCents / totalInvestedCents) * 10_000) / 100;

  return {
    totalInvestedCents,
    totalCurrentCents,
    totalGainCents,
    totalGainPct,
    byClassCents: Object.fromEntries(byClass),
    positions,
  };
}
