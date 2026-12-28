import { filterTransactions, summarizeTransactions } from "./ledger.js";
import { parsePositiveBrlToCents } from "./money.js";

/**
 * @typedef {import("./types.js").Budget} Budget
 * @typedef {import("./types.js").AppState} AppState
 * @typedef {{ id: string, name: string, spent: number } & (
 *   { limit?: undefined } |
 *   { limit: number, exceeded: boolean, difference: number, progress: number }
 * )} MonthlyExpense
 */

/**
 * @param {unknown} month
 * @returns {month is string}
 */
export function isValidMonth(month) {
  return typeof month === "string" && /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

/**
 * @param {{ month: string, categoryId: string, limitCents: number | null }} budget
 * @param {import("./types.js").Category[]} categories
 * @returns {budget is Budget}
 */
export function isValidBudget(budget, categories) {
  return isValidMonth(budget?.month) &&
    typeof budget.limitCents === "number" && Number.isSafeInteger(budget.limitCents) && budget.limitCents >= 0 &&
    categories.some((item) => item.kind === "expense" && item.id === budget.categoryId);
}

/**
 * @param {AppState} state
 * @param {string} month
 * @returns {MonthlyExpense[]}
 */
export function monthlyExpenses(state, month) {
  const transactions = filterTransactions(state.transactions, { month, type: "expense" });
  const { expenseByCategoryCents } = summarizeTransactions(transactions);
  const limits = new Map(state.budgets.filter((b) => b.month === month)
    .map((b) => [b.categoryId, b.limitCents]));

  return state.categories.filter((item) => item.kind === "expense").map(({ id, name }) => {
    const spent = Object.hasOwn(expenseByCategoryCents, id) ? expenseByCategoryCents[id] : 0;
    const limit = limits.get(id);
    if (limit === undefined) return { id, name, spent };

    const remaining = limit - spent;
    return {
      id, name, spent, limit,
      exceeded: remaining < 0,
      difference: Math.abs(remaining),
      // Com limite zero, qualquer despesa preenche a barra.
      progress: limit === 0 ? Number(spent > 0) : Math.min(spent / limit, 1),
    };
  });
}

/**
 * Retorna a nova lista ou null se o valor digitado for inválido.
 * @param {AppState} state
 * @param {string} month
 * @param {string} categoryId
 * @param {string} raw
 * @returns {Budget[] | null}
 */
export function updateBudget(state, month, categoryId, raw) {
  const others = state.budgets.filter((b) => b.month !== month || b.categoryId !== categoryId);
  const value = raw.trim();
  if (!value) return others;
  const limitCents = /^0+(?:[.,]0{1,2})?$/.test(value) ? 0 : parsePositiveBrlToCents(value);
  const budget = { month, categoryId, limitCents };
  return isValidBudget(budget, state.categories) ? [...others, budget] : null;
}
