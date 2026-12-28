/**
 * Funções puras de cálculo financeiro (sem DOM, sem localStorage, sem rede).
 * Regra invariante: balanceCents === incomeCents - expenseCents.
 */

/**
 * @typedef {import("./types.js").Transaction} Transaction
 * @typedef {{ month?: string, type?: Transaction["type"] | "", categoryId?: string }} TransactionFilters
 */

/**
 * Filtra transações por mês ("YYYY-MM") e, opcionalmente, tipo e categoria.
 * @param {Transaction[]} transactions
 * @param {TransactionFilters} filters
 * @returns {Transaction[]}
 */
export function filterTransactions(transactions, filters = {}) {
  const { month = "", type = "", categoryId = "" } = filters;

  return transactions.filter((tx) => {
    if (month && tx.date.slice(0, 7) !== month) return false;
    if (type && tx.type !== type) return false;
    if (categoryId && tx.categoryId !== categoryId) return false;
    return true;
  });
}

/**
 * @typedef {{
 *   incomeCents: number,
 *   expenseCents: number,
 *   balanceCents: number,
 *   expenseByCategoryCents: Record<string, number>
 * }} TransactionSummary
 */

/**
 * Calcula entradas, saídas, saldo e despesas agrupadas por categoria.
 * @param {Transaction[]} transactions
 * @returns {TransactionSummary}
 */
export function summarizeTransactions(transactions) {
  let incomeCents = 0;
  let expenseCents = 0;
  /** @type {Map<string, number>} */
  const byCategory = new Map();

  for (const tx of transactions) {
    if (tx.type === "income") {
      incomeCents += tx.amountCents;
    } else if (tx.type === "expense") {
      expenseCents += tx.amountCents;
      byCategory.set(tx.categoryId, (byCategory.get(tx.categoryId) ?? 0) + tx.amountCents);
    }
  }

  if (!Number.isSafeInteger(incomeCents) || !Number.isSafeInteger(expenseCents)) {
    throw new RangeError("Total fora do intervalo seguro de centavos.");
  }
  return {
    incomeCents,
    expenseCents,
    balanceCents: incomeCents - expenseCents,
    expenseByCategoryCents: Object.fromEntries(byCategory),
  };
}
