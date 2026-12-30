import { DEFAULT_CARDS } from "./types.js";
import { isValidMonth, monthlyExpenses } from "./budgets.js";
import { formatCentsForInput, parsePositiveBrlToCents } from "./money.js";
import { formatDateBr } from "./dates.js";

/** @typedef {import("./contracts.js").AppState} AppState */
/** @typedef {import("./contracts.js").Transaction} Transaction */

/** @param {string} value */
function fold(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

/** @param {AppState} state */
export function searchIndex(state) {
  const categories = new Map(state.categories.map(c => [c.id, c.name]));
  const accounts = new Map(state.accounts.map(a => [a.id, a.name]));
  const cards = new Map((state.cards ?? DEFAULT_CARDS).map(c => [c.id, c.name]));
  return state.transactions.map(tx => {
    const category = categories.get(tx.categoryId);
    const source = tx.cardId ? cards.get(tx.cardId) : accounts.get(tx.accountId);
    const meta = [formatDateBr(tx.date), category, source].filter(Boolean).join(" · ");
    const kind = tx.type === "income" ? "entrada" : "saída";
    const text = fold([tx.description, meta, kind, tx.date, formatCentsForInput(tx.amountCents)].join(" "));
    return { tx, meta, text };
  }).sort((a, b) => b.tx.date.localeCompare(a.tx.date) || b.tx.createdAt.localeCompare(a.tx.createdAt));
}

/** @param {ReturnType<typeof searchIndex>} index @param {string} raw */
export function findEntries(index, raw) {
  const terms = fold(raw).replace(/r\$\s*/g, "").split(" ").filter(Boolean);
  if (!terms.length) return index;
  const tokens = terms.map(term => ({
    term,
    amount: /[.,]/.test(term) ? parsePositiveBrlToCents(term) : null,
  }));
  return index.filter(({ tx, text }) => tokens.every(({term, amount}) =>
    amount !== null ? tx.amountCents === amount : text.includes(term)
  ));
}

/**
 * Uma coincidência pede revisão. Dois gastos idênticos podem ser legítimos.
 * @param {Transaction[]} rows
 * @param {Omit<Transaction, "id"|"createdAt">} candidate
 */
export function similarEntry(rows, candidate) {
  const description = fold(candidate.description);
  return rows.some(tx => tx.date === candidate.date &&
    tx.type === candidate.type && tx.amountCents === candidate.amountCents &&
    tx.accountId === candidate.accountId && tx.cardId === candidate.cardId &&
    (tx.paymentMethod ?? "account") === (candidate.paymentMethod ?? "account") &&
    fold(tx.description) === description);
}

/** @param {AppState} state @param {string} month */
export function previousLimits(state, month) {
  if (!isValidMonth(month) || month === "0001-01") return [];
  const [year, number] = month.split("-").map(Number);
  const previous = number === 1 ? String(year - 1).padStart(4, "0") + "-12"
    : month.slice(0, 5) + String(number - 1).padStart(2, "0");
  const present = new Set(state.budgets.filter(b => b.month === month).map(b => b.categoryId));
  return state.budgets.filter(b => b.month === previous && !present.has(b.categoryId))
    .map(b => ({ ...b, month }));
}

/** @param {AppState} state @param {string} month */
export function budgetReview(state, month) {
  const expenses = monthlyExpenses(state, month);
  const planned = expenses.filter(item => item.limit !== undefined);
  const warnings = planned.filter(item => item.exceeded || item.progress >= 0.8)
    .sort((a, b) => Number(b.exceeded) - Number(a.exceeded) || b.progress - a.progress);
  return { expenses, planned, warnings };
}
