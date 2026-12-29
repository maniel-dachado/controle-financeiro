/**
 * Os contratos ajudam o editor. Dados externos ainda precisam de validação.
 * @typedef {import("./contracts.js").TransactionType} TransactionType
 * @typedef {import("./contracts.js").PaymentMethod} PaymentMethod
 * @typedef {import("./contracts.js").AssetClass} AssetClass
 * @typedef {import("./contracts.js").QuoteSource} QuoteSource
 * @typedef {import("./contracts.js").Account} Account
 * @typedef {import("./contracts.js").CreditCard} CreditCard
 * @typedef {import("./contracts.js").Category} Category
 * @typedef {import("./contracts.js").Transaction} Transaction
 * @typedef {import("./contracts.js").Budget} Budget
 * @typedef {import("./contracts.js").MonthlyRule} MonthlyRule
 * @typedef {import("./contracts.js").InvestmentAsset} InvestmentAsset
 * @typedef {import("./contracts.js").AppState} AppState
 */

export const SCHEMA_VERSION = 1;

// CSV e backup precisam aceitar os mesmos identificadores e horários.
/**
 * @param {unknown} value
 * @returns {value is string}
 */
export function isId(value) {
  return typeof value === "string" && value.length > 0 &&
    value === value.trim() && !(value in Object.prototype);
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
export function isTimestamp(value) {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    isValidIsoDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}

/** @type {Account[]} */
export const DEFAULT_ACCOUNTS = [
  { id: "acc_main", name: "Conta Corrente", currency: "BRL" },
];

/** @type {CreditCard[]} */
export const DEFAULT_CARDS = [
  { id: "card_main", name: "Cartão Principal", limitCents: 0, closingDay: 25, dueDay: 5, active: true },
];

/** @type {Category[]} */
export const DEFAULT_CATEGORIES = [
  { id: "cat_salary", name: "Salário", kind: "income" },
  { id: "cat_extra", name: "Renda Extra", kind: "income" },
  { id: "cat_housing", name: "Moradia", kind: "expense" },
  { id: "cat_food", name: "Alimentação", kind: "expense" },
  { id: "cat_transport", name: "Transporte", kind: "expense" },
  { id: "cat_health", name: "Saúde", kind: "expense" },
  { id: "cat_subs", name: "Assinaturas", kind: "expense" },
  { id: "cat_leisure", name: "Lazer", kind: "expense" },
  { id: "cat_other", name: "Outros", kind: "expense" },
];

/**
 * Valida uma data real no formato ISO "YYYY-MM-DD" (rejeita ex.: "2026-02-31").
 * @param {unknown} dateStr
 * @returns {dateStr is string}
 */
export function isValidIsoDate(dateStr) {
  if (typeof dateStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split("-").map(Number);
  if (y === 0) return false;
  // Date.UTC converte anos de 1 a 99 em 1901 a 1999.
  const parsed = new Date(0);
  parsed.setUTCFullYear(y, m - 1, d);
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

/**
 * Valida campos essenciais de uma transação antes de salvar.
 * @param {Partial<Omit<Transaction, "type" | "amountCents" | "paymentMethod">> & {type?: string, amountCents?: number | null, paymentMethod?: string}} input
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateTransaction(input) {
  const errors = [];

  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["Dados da transação inválidos."] };
  }
  if (typeof input.description !== "string" || !input.description.trim()) {
    errors.push("Descrição é obrigatória.");
  }
  if (input.type !== "income" && input.type !== "expense") {
    errors.push("Tipo deve ser 'income' (entrada) ou 'expense' (saída).");
  }
  if (typeof input.amountCents !== "number" || !Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    errors.push("Valor deve ser maior que zero.");
  }
  if (!isValidIsoDate(input.date ?? "")) {
    errors.push("Data inválida (use YYYY-MM-DD).");
  }
  if (typeof input.accountId !== "string" || !input.accountId.trim()) {
    errors.push("Conta é obrigatória.");
  }
  if (typeof input.categoryId !== "string" || !input.categoryId.trim()) {
    errors.push("Categoria é obrigatória.");
  }
  if (input.paymentMethod !== undefined &&
      input.paymentMethod !== "account" && input.paymentMethod !== "credit_card") {
    errors.push("Forma de pagamento inválida (use 'account' ou 'credit_card').");
  }
  if (input.type === "income" && input.paymentMethod === "credit_card") {
    errors.push("Entradas não podem usar cartão de crédito.");
  }
  if (input.paymentMethod === "credit_card") {
    if (typeof input.cardId !== "string" || !input.cardId.trim()) {
      errors.push("Cartão é obrigatório para compras no crédito.");
    }
  } else {
    if (input.cardId !== undefined) {
      errors.push("Cartão só pode ser informado para compras no crédito.");
    }
    if (input.statementMonth !== undefined) {
      errors.push("Mês da fatura só pode ser informado para compras no crédito.");
    }
  }
  if (input.paymentMethod === "credit_card" && input.statementMonth !== undefined &&
      (typeof input.statementMonth !== "string" ||
       !/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(input.statementMonth))) {
    errors.push("Mês da fatura inválido (use YYYY-MM).");
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
