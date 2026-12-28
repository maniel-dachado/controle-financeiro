import { filterTransactions, summarizeTransactions } from "./ledger.js";

/**
 * @param {import("./types.js").AppState} state
 * @param {Required<import("./ledger.js").TransactionFilters>} filters
 */
export function chartData(state, filters) {
  const [year, month] = filters.month.split("-").map(Number);
  const end = year * 12 + month - 1;
  const months = [];
  // O calendário aceito pelo formulário começa em janeiro do ano 1.
  for (let index = Math.max(12, end - 5); index <= end; index++) {
    const y = String(Math.floor(index / 12)).padStart(4, "0");
    const m = String(index % 12 + 1).padStart(2, "0");
    const key = `${y}-${m}`;
    const rows = filterTransactions(state.transactions, { ...filters, month: key });
    months.push({ key, ...summarizeTransactions(rows) });
  }
  const peak = Math.max(...months.flatMap((item) => [item.incomeCents, item.expenseCents]));
  const current = months[months.length - 1];
  const slices = state.categories
    .filter((item) => item.kind === "expense")
    .map((item, index) => ({
      index, name: item.name, cents: current.expenseByCategoryCents[item.id] ?? 0,
    }))
    .filter((item) => item.cents > 0)
    .sort((a, b) => b.cents - a.cents)
    .map((item) => ({ ...item, share: item.cents / current.expenseCents }));
  return { months, peak, slices, total: current.expenseCents };
}
