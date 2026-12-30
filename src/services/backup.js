import { DEFAULT_CARDS, SCHEMA_VERSION, isId, isTimestamp, isValidIsoDate, validateTransaction } from "../domain/types.js";
import { isValidBudget, isValidMonth } from "../domain/budgets.js";
import { computeStatementMonth } from "../domain/cards.js";
import { SETTLEMENT_VERSION, validateSettlements } from "../domain/settlements.js";
import { summarizePortfolio } from "../domain/investments.js";

/**
 * @typedef {import("../domain/types.js").AppState} AppState
 * @typedef {import("../domain/types.js").Account} Account
 * @typedef {import("../domain/types.js").Category} Category
 * @typedef {import("../domain/types.js").Transaction} Transaction
 * @typedef {import("../domain/types.js").Budget} Budget
 * @typedef {import("../domain/contracts.js").MonthlyRule} MonthlyRule
 * @typedef {"light" | "dark" | "system"} ThemePreference
 * @typedef {"account" | "credit_card"} PaymentMethod
 * @typedef {"fixed_income" | "stock" | "fii" | "crypto" | "cash" | "other"} AssetClass
 * @typedef {"crypto_public" | "fx_public" | "edge_b3" | "fixed_rate" | "manual"} QuoteSource
 * @typedef {{ id: string, name: string, limitCents: number, closingDay: number, dueDay: number, active: boolean }} CreditCardRecord
 * @typedef {{
 *   id: string,
 *   symbol: string,
 *   name: string,
 *   assetClass: AssetClass,
 *   quantity: number,
 *   avgCostCents: number,
 *   currentPriceCents: number,
 *   quoteSource: QuoteSource,
 *   annualRateBps?: number,
 *   purchaseDate: string,
 *   lastQuotedAt?: string,
 *   notes?: string,
 * }} InvestmentAssetRecord
 * @typedef {Transaction & { paymentMethod?: PaymentMethod, cardId?: string, statementMonth?: string }} TransactionRecord
 * @typedef {MonthlyRule & { totalMonths?: number, endMonth?: string, paymentMethod?: PaymentMethod, cardId?: string }} MonthlyRuleRecord
 * @typedef {Omit<AppState, "transactions" | "recurring" | "cards" | "investments" | "theme"> & {
 *   transactions: TransactionRecord[],
 *   recurring?: MonthlyRuleRecord[],
 *   cards?: CreditCardRecord[],
 *   investments?: InvestmentAssetRecord[],
 *   theme?: ThemePreference,
 * }} BackupState
 * @typedef {{state: BackupState, rejectedCount: number}} BackupResult
 */

const UNSAFE_KEYS = ["__proto__", "constructor", "prototype"];
const VALID_THEMES = new Set(["light", "dark", "system"]);
const VALID_PAYMENT_METHODS = new Set(["account", "credit_card"]);
const VALID_ASSET_CLASSES = new Set(["fixed_income", "stock", "fii", "crypto", "cash", "other"]);
const VALID_QUOTE_SOURCES = new Set(["crypto_public", "fx_public", "edge_b3", "fixed_rate", "manual"]);

/**
 * @param {unknown} value
 * @returns {value is ThemePreference}
 */
export function isValidTheme(value) {
  return typeof value === "string" && VALID_THEMES.has(value);
}

/**
 * @param {Record<string, unknown>} obj
 * @returns {boolean}
 */
function hasUnsafeKeys(obj) {
  return UNSAFE_KEYS.some((key) => Object.hasOwn(obj, key));
}

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isCardDay(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 31;
}

/**
 * @param {unknown} value
 * @returns {value is number}
 */
function isNonNegativeSafeInt(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !hasUnsafeKeys(/** @type {Record<string, unknown>} */ (value));
}

/**
 * @param {unknown} item
 * @returns {item is Account}
 */
function isAccount(item) {
  return isRecord(item) && isId(item.id) && isText(item.name) && item.currency === "BRL";
}

/**
 * @param {unknown} item
 * @returns {item is Category}
 */
function isCategory(item) {
  return isRecord(item) && isId(item.id) && isText(item.name) &&
    (item.kind === "income" || item.kind === "expense");
}

/**
 * @template {Account | Category} T
 * @param {unknown} items
 * @param {(item: unknown) => item is T} isValid
 * @param {(item: T) => T} clone
 * @returns {Map<string, T>}
 */
function indexCatalog(items, isValid, clone) {
  if (!Array.isArray(items) || !items.length) {
    throw new Error("O arquivo deve conter contas e categorias.");
  }
  /** @type {Map<string, T>} */
  const index = new Map();
  for (const item of items) {
    if (!isValid(item) || index.has(item.id)) {
      throw new Error("Há contas ou categorias inválidas ou duplicadas.");
    }
    index.set(item.id, clone(item));
  }
  return index;
}

/**
 * Valida os campos opcionais de pagamento (conta ou cartão de crédito).
 * @param {Record<string, unknown>} item
 * @param {Map<string, CreditCardRecord>} cardIndex
 * @param {"income" | "expense"} type
 * @returns {{ paymentMethod?: PaymentMethod, cardId?: string } | null}
 */
function extractPaymentFields(item, cardIndex, type) {
  const { paymentMethod, cardId } = item;
  if (paymentMethod !== undefined) {
    if (typeof paymentMethod !== "string" || !VALID_PAYMENT_METHODS.has(paymentMethod)) {
      return null;
    }
  }
  if (paymentMethod === "credit_card") {
    if (type !== "expense") return null;
    if (!isId(cardId) || !cardIndex.has(cardId)) return null;
    return { paymentMethod: "credit_card", cardId };
  }
  if (cardId !== undefined) return null;

  /** @type {{ paymentMethod?: PaymentMethod }} */
  const extra = {};
  if (paymentMethod === "account") {
    extra.paymentMethod = "account";
  }
  return extra;
}

/**
 * @param {unknown} data
 * @returns {BackupResult}
 */
function validateState(data) {
  if (!isRecord(data) || (data.schemaVersion !== SCHEMA_VERSION && data.schemaVersion !== SETTLEMENT_VERSION)) {
    throw new Error("Versão do backup ausente ou incompatível.");
  }
  // Os arquivos da fase 2 ainda não tinham orçamentos.
  const { transactions, budgets = [], recurring = [], cards = [], investments = [], theme } = data;
  if (!Array.isArray(transactions) || !Array.isArray(budgets)) {
    throw new Error("Estrutura de lançamentos ou orçamentos inválida.");
  }
  if (!Array.isArray(recurring)) throw new Error("Estrutura de recorrências inválida.");
  if (!Array.isArray(cards)) throw new Error("Estrutura de cartões inválida.");
  if (!Array.isArray(investments)) throw new Error("Estrutura de investimentos inválida.");
  if (theme !== undefined && !isValidTheme(theme)) {
    throw new Error("Preferência de tema inválida.");
  }
  const accountIndex = indexCatalog(
    data.accounts,
    isAccount,
    (item) => ({ id: item.id, name: item.name, currency: item.currency }),
  );
  const categoryIndex = indexCatalog(
    data.categories,
    isCategory,
    (item) => ({ id: item.id, name: item.name, kind: item.kind }),
  );
  const accounts = [...accountIndex.values()];
  const categories = [...categoryIndex.values()];

  /** @type {Map<string, CreditCardRecord>} */
  const cardIndex = new Map();
  /** @type {CreditCardRecord[]} */
  const validCards = [];
  if (data.cards === undefined) {
    // Em backups sem lista de cartões, permite validar referências contra os cartões padrão
    // sem injetar a chave `cards` na saída.
    for (const defaultCard of DEFAULT_CARDS) {
      cardIndex.set(defaultCard.id, { ...defaultCard });
    }
  } else {
    for (const card of cards) {
      if (!isRecord(card)) continue;
      const { id, name, limitCents, closingDay, dueDay, active } = card;
      if (!isId(id) || cardIndex.has(id) ||
          !isText(name) ||
          !isNonNegativeSafeInt(limitCents) ||
          !isCardDay(closingDay) ||
          !isCardDay(dueDay) ||
          typeof active !== "boolean") {
        continue;
      }
      /** @type {CreditCardRecord} */
      const cleanCard = { id, name, limitCents, closingDay, dueDay, active };
      cardIndex.set(id, cleanCard);
      validCards.push(cleanCard);
    }
  }

  /** @type {Set<string>} */
  const investmentIds = new Set();
  /** @type {InvestmentAssetRecord[]} */
  const validInvestments = [];
  for (const asset of investments) {
    if (!isRecord(asset)) continue;
    const {
      id, symbol, name, assetClass, quantity, avgCostCents,
      currentPriceCents, quoteSource, annualRateBps, purchaseDate, lastQuotedAt, notes,
    } = asset;
    if (!isId(id) || investmentIds.has(id) ||
        !isText(symbol) || symbol !== symbol.trim() || symbol.length > 32 ||
        !isText(name) ||
        typeof assetClass !== "string" || !VALID_ASSET_CLASSES.has(assetClass) ||
        typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0 ||
        !isNonNegativeSafeInt(avgCostCents) ||
        !isNonNegativeSafeInt(currentPriceCents) ||
        typeof quoteSource !== "string" || !VALID_QUOTE_SOURCES.has(quoteSource) ||
        !isValidIsoDate(purchaseDate)) {
      continue;
    }
    if (annualRateBps !== undefined && (!isNonNegativeSafeInt(annualRateBps) || annualRateBps > 100000)) {
      continue;
    }
    if (lastQuotedAt !== undefined && !isTimestamp(lastQuotedAt)) continue;
    if (notes !== undefined && typeof notes !== "string") continue;

    investmentIds.add(id);
    /** @type {InvestmentAssetRecord} */
    const cleanAsset = {
      id,
      symbol,
      name,
      assetClass: /** @type {AssetClass} */ (assetClass),
      quantity,
      avgCostCents,
      currentPriceCents,
      quoteSource: /** @type {QuoteSource} */ (quoteSource),
      purchaseDate,
      ...(annualRateBps === undefined ? {} : { annualRateBps }),
      ...(lastQuotedAt === undefined ? {} : { lastQuotedAt }),
      ...(notes === undefined ? {} : { notes }),
    };
    validInvestments.push(cleanAsset);
  }
  // Quantidade e preços válidos isoladamente ainda podem estourar o total
  // em centavos. Verifique a carteira antes de substituir os dados locais.
  if (validInvestments.length) summarizePortfolio(validInvestments);

  /**
   * @param {unknown} tx
   * @returns {tx is Record<string, unknown> & Omit<Transaction, "createdAt">}
   */
  function validFields(tx) {
    if (!isRecord(tx)) return false;
    const { id, accountId, categoryId, date, type, description, amountCents } = tx;
    if (!isId(id) ||
        !isText(description) || description !== description.trim() ||
        !isId(accountId) || !accountIndex.has(accountId) || !isId(categoryId) ||
        (type !== "income" && type !== "expense") ||
        categoryIndex.get(categoryId)?.kind !== type ||
        typeof amountCents !== "number" || typeof date !== "string") {
      return false;
    }
    return validateTransaction({ accountId, categoryId, date, type, description, amountCents }).ok;
  }

  /** @type {Set<string>} */
  const transactionIds = new Set();
  const totals = { income: 0, expense: 0 };
  /** @type {TransactionRecord[]} */
  const validTransactions = [];
  for (const tx of transactions) {
    if (isRecord(tx) && tx.settlement !== undefined && data.schemaVersion !== SETTLEMENT_VERSION) {
      throw new Error("Versão incompatível com pagamentos de fatura.");
    }
    if (!validFields(tx) || !("createdAt" in tx) || !isTimestamp(tx.createdAt) ||
        transactionIds.has(tx.id)) continue;
    const paymentExtra = extractPaymentFields(tx, cardIndex, tx.type);
    if (!paymentExtra) continue;
    const { statementMonth } = tx;
    if (statementMonth !== undefined) {
      if (paymentExtra.paymentMethod !== "credit_card" || !isValidMonth(statementMonth)) continue;
    } else if (paymentExtra.cardId) {
      // Compras antigas sem fatura salva precisam permitir o cálculo no painel.
      const card = cardIndex.get(paymentExtra.cardId);
      if (!card) continue;
      try {
        computeStatementMonth(tx.date, card.closingDay);
      } catch (error) {
        if (error instanceof RangeError) continue;
        throw error;
      }
    }

    const { id, accountId, categoryId, type, amountCents, date, description, createdAt } = tx;
    const link = tx.settlement;
    if (link !== undefined && (!isRecord(link) || !isId(link.cardId) || !isValidMonth(link.month))) {
      throw new Error("Vínculo de fatura inválido.");
    }
    totals[type] += amountCents;
    if (!Number.isSafeInteger(totals[type])) {
      throw new Error("O total de entradas ou saídas ultrapassa o limite seguro em centavos.");
    }
    transactionIds.add(id);
    validTransactions.push({
      id,
      accountId,
      categoryId,
      type,
      amountCents,
      date,
      description,
      createdAt,
      ...paymentExtra,
      ...(link ? { settlement: { cardId: link.cardId, month: link.month } } : {}),
      ...(statementMonth === undefined ? {} : { statementMonth: /** @type {string} */ (statementMonth) }),
    });
  }

  /** @type {Set<string>} */
  const ruleIds = new Set();
  /** @type {MonthlyRuleRecord[]} */
  const validRules = [];
  for (const rule of recurring) {
    if (isRecord(rule) && rule.settlement !== undefined) {
      throw new Error("A conciliação deve pertencer a um lançamento, não à regra de recorrência.");
    }
    if (!validFields(rule) || ruleIds.has(rule.id) || !("through" in rule) ||
        !isValidMonth(rule.through) || rule.through < rule.date.slice(0, 7) ||
        rule.through === "9999-12") continue;
    const paymentExtra = extractPaymentFields(rule, cardIndex, rule.type);
    if (!paymentExtra) continue;
    const { totalMonths, endMonth } = rule;
    if (totalMonths !== undefined) {
      if (typeof totalMonths !== "number" || !Number.isSafeInteger(totalMonths) || totalMonths < 1) {
        continue;
      }
      const startYear = Number(rule.date.slice(0, 4));
      const startMonth = Number(rule.date.slice(5, 7));
      if (startYear * 12 + (startMonth - 1) + (totalMonths - 1) > 9999 * 12 + 11) {
        continue;
      }
    }
    if (endMonth !== undefined && (!isValidMonth(endMonth) || endMonth < rule.date.slice(0, 7))) {
      continue;
    }

    const { id, date, type, description, amountCents, categoryId, accountId, through } = rule;
    ruleIds.add(id);
    validRules.push({
      id,
      date,
      type,
      description,
      amountCents,
      categoryId,
      accountId,
      through,
      ...paymentExtra,
      ...(totalMonths === undefined ? {} : { totalMonths: /** @type {number} */ (totalMonths) }),
      ...(endMonth === undefined ? {} : { endMonth: /** @type {string} */ (endMonth) }),
    });
  }

  /** @type {Set<string>} */
  const budgetKeys = new Set();
  /** @type {Budget[]} */
  const validBudgets = [];
  for (const budget of budgets) {
    if (!isRecord(budget)) continue;
    const { month, categoryId, limitCents } = budget;
    if (typeof month !== "string" || typeof categoryId !== "string" || typeof limitCents !== "number" ||
        !isValidBudget({ month, categoryId, limitCents }, categories)) continue;
    const key = `${month}:${categoryId}`;
    if (budgetKeys.has(key)) continue;
    budgetKeys.add(key);
    validBudgets.push({ month, categoryId, limitCents });
  }

  if (data.schemaVersion === SETTLEMENT_VERSION) {
    if (!validTransactions.some(tx => tx.settlement) || validTransactions.length !== transactions.length) {
      throw new Error("Backup com conciliação incompleta. Revise os lançamentos.");
    }
    validateSettlements(validTransactions, [...cardIndex.values()]);
  }
  return {
    state: {
      schemaVersion: data.schemaVersion,
      accounts,
      categories,
      transactions: validTransactions,
      budgets: validBudgets,
      ...(data.recurring === undefined ? {} : { recurring: validRules }),
      ...(data.cards === undefined ? {} : { cards: validCards }),
      ...(data.investments === undefined ? {} : { investments: validInvestments }),
      ...(theme === undefined ? {} : { theme }),
    },
    rejectedCount: transactions.length - validTransactions.length +
      budgets.length - validBudgets.length +
      recurring.length - validRules.length +
      cards.length - validCards.length +
      investments.length - validInvestments.length,
  };
}

/**
 * Analisa em memória. A interface decide se confirma a restauração.
 * @param {string} text
 * @returns {BackupResult}
 */
export function parseBackupJson(text) {
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    // O erro original do parser pode conter trechos do arquivo financeiro.
    throw new Error("O arquivo não contém JSON válido.");
  }
  return validateState(data);
}

/**
 * Nunca grave um backup parcial ou que não possa ser reaberto.
 * @param {BackupState} state
 * @returns {string}
 */
export function exportStateJson(state) {
  const result = validateState(state);
  if (result.rejectedCount) {
    throw new Error("Há lançamentos, orçamentos, recorrências, cartões ou investimentos inválidos ou duplicados.");
  }
  return JSON.stringify(result.state);
}
