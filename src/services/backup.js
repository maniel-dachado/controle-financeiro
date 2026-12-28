import { SCHEMA_VERSION, isId, isTimestamp, validateTransaction } from "../domain/types.js";
import { isValidBudget, isValidMonth } from "../domain/budgets.js";

/**
 * @typedef {import("../domain/types.js").AppState} AppState
 * @typedef {import("../domain/types.js").Account} Account
 * @typedef {import("../domain/types.js").Category} Category
 * @typedef {import("../domain/types.js").Transaction} Transaction
 * @typedef {import("../domain/types.js").Budget} Budget
 * @typedef {import("../domain/contracts.js").MonthlyRule} MonthlyRule
 * @typedef {{state: AppState, rejectedCount: number}} BackupResult
 */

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
  return value !== null && typeof value === "object" && !Array.isArray(value);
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
 * @returns {Map<string, T>}
 */
function indexCatalog(items, isValid) {
  if (!Array.isArray(items) || !items.length) {
    throw new Error("O arquivo deve conter contas e categorias.");
  }
  /** @type {Map<string, T>} */
  const index = new Map();
  for (const item of items) {
    if (!isValid(item) || index.has(item.id)) {
      throw new Error("Há contas ou categorias inválidas ou duplicadas.");
    }
    index.set(item.id, item);
  }
  return index;
}

/**
 * @param {unknown} data
 * @returns {BackupResult}
 */
function validateState(data) {
  if (!isRecord(data) || data.schemaVersion !== SCHEMA_VERSION) {
    throw new Error("Versão do backup ausente ou incompatível.");
  }
  // Os arquivos da fase 2 ainda não tinham orçamentos.
  const { transactions, budgets = [], recurring = [] } = data;
  if (!Array.isArray(transactions) || !Array.isArray(budgets)) {
    throw new Error("Estrutura de lançamentos ou orçamentos inválida.");
  }
  if (!Array.isArray(recurring)) throw new Error("Estrutura de recorrências inválida.");
  const accountIndex = indexCatalog(data.accounts, isAccount);
  const categoryIndex = indexCatalog(data.categories, isCategory);
  const accounts = [...accountIndex.values()];
  const categories = [...categoryIndex.values()];

  /**
   * @param {unknown} tx
   * @returns {tx is Omit<Transaction, "createdAt">}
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
  /**
   * @param {unknown} tx
   * @returns {tx is Transaction}
   */
  function acceptTransaction(tx) {
    if (!validFields(tx) || !("createdAt" in tx) || !isTimestamp(tx.createdAt) ||
        transactionIds.has(tx.id)) return false;
    const { id, type, amountCents } = tx;
    transactionIds.add(id);
    totals[type] += amountCents;
    if (!Number.isSafeInteger(totals[type])) {
      throw new Error("O total de entradas ou saídas ultrapassa o limite seguro em centavos.");
    }
    return true;
  }
  const validTransactions = transactions.filter(acceptTransaction);

  /** @type {Set<string>} */
  const ruleIds = new Set();
  /**
   * @param {unknown} rule
   * @returns {rule is MonthlyRule}
   */
  function acceptRule(rule) {
    if (!validFields(rule) || ruleIds.has(rule.id) || !("through" in rule) ||
        !isValidMonth(rule.through) || rule.through < rule.date.slice(0, 7) ||
        rule.through === "9999-12") return false;
    ruleIds.add(rule.id);
    return true;
  }
  const validRules = recurring.filter(acceptRule);

  /** @type {Set<string>} */
  const budgetKeys = new Set();
  /**
   * @param {unknown} budget
   * @returns {budget is Budget}
   */
  function acceptBudget(budget) {
    if (!isRecord(budget)) return false;
    const { month, categoryId, limitCents } = budget;
    if (typeof month !== "string" || typeof categoryId !== "string" || typeof limitCents !== "number" ||
        !isValidBudget({ month, categoryId, limitCents }, categories)) return false;
    const key = `${month}:${categoryId}`;
    if (budgetKeys.has(key)) return false;
    budgetKeys.add(key);
    return true;
  }
  const validBudgets = budgets.filter(acceptBudget);

  return {
    state: {
      schemaVersion: SCHEMA_VERSION, accounts, categories,
      transactions: validTransactions, budgets: validBudgets,
      ...(data.recurring === undefined ? {} : { recurring: validRules }),
    },
    rejectedCount: transactions.length - validTransactions.length +
      budgets.length - validBudgets.length + recurring.length - validRules.length,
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
 * @param {AppState} state
 * @returns {string}
 */
export function exportStateJson(state) {
  const result = validateState(state);
  if (result.rejectedCount) {
    throw new Error("Há lançamentos, orçamentos ou recorrências inválidos ou duplicados.");
  }
  return JSON.stringify(result.state);
}
