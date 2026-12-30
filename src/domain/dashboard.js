import { resolveStatementMonth } from "./cards.js";

/** @typedef {import("./contracts.js").CreditCard} CreditCard */
/** @typedef {import("./contracts.js").Transaction} Transaction */

/**
 * Detalha os componentes do resultado mensal usando o mês efetivo da fatura.
 * @param {Transaction[]} transactions Já filtradas por categoria e tipo.
 * @param {string} month
 * @param {CreditCard[]} cards
 * @param {string} group
 */
export function monthlyEntries(transactions, month, cards, group) {
  const index = new Map(cards.map(card => [card.id, card]));
  return transactions.filter(tx => {
    if ("settlement" in tx && tx.settlement) return false;
    const kind = tx.type === "income" ? "income" : tx.paymentMethod === "credit_card" ? "card" : "account";
    if (group !== "all" && group !== kind) return false;
    return (kind === "card" ? resolveStatementMonth(tx, index) : tx.date.slice(0, 7)) === month;
  }).sort((a, b) => b.date.localeCompare(a.date));
}

/** @param {string} value */
function normalize(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

/**
 * @param {Transaction[]} rows
 * @param {import("./contracts.js").Category[]} categories
 * @param {string} query
 */
export function searchHistory(rows, categories, query) {
  const term = normalize(query);
  if (!term) return rows;
  const names = new Map(categories.map(category => [category.id, category.name]));
  return rows.filter(tx => normalize(tx.description + " " + (names.get(tx.categoryId) ?? "")).includes(term));
}
