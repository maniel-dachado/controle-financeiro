import { parsePositiveBrlToCents } from "./money.js";
import { isValidMonth, monthlyExpenses } from "./budgets.js";

/**
 * @param {import("./contracts.js").AppState} state
 * @param {string} date
 * @param {string} categoryId
 * @param {number} amountCents
 */
export function budgetAfter(state, date, categoryId, amountCents) {
  const month = date.slice(0, 7);
  if (!isValidMonth(month)) return null;
  const item = monthlyExpenses(state, month).find(row => row.id === categoryId);
  if (item?.limit === undefined) return null;
  const remaining = item.limit - item.spent - amountCents;
  return Number.isSafeInteger(remaining) ? remaining : null;
}

/** @param {string} text */
function plain(text) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
}

const suggestions = new Map([
  ["cat_food", /\b(padaria|lanche|cafe|mercado|almoco|jantar|restaurante|ifood|supermercado)\b/],
  ["cat_transport", /\b(uber|onibus|taxi|gasolina|metro|transporte)\b/],
  ["cat_health", /\b(farmacia|medico|dentista|academia)\b/],
  ["cat_housing", /\b(aluguel|luz|condominio|agua)\b/],
  ["cat_subs", /\b(assinatura|streaming)\b/],
  ["cat_leisure", /\b(cinema|teatro|show)\b/],
]);

/**
 * Aceita descrição seguida de valor. A categoria é sempre revisável.
 * @param {string} raw
 * @param {import("./contracts.js").AppState} state
 */
export function parseNote(raw, state) {
  const match = raw.trim().match(/^([+-]?)\s*([^+\-\s].*?)\s+(?:R\$\s*)?([\d.,]+)$/i);
  if (!match) return null;
  const amountCents = parsePositiveBrlToCents(match[3]);
  const description = match[2].trim();
  if (!amountCents || !/\p{L}/u.test(description)) return null;
  /** @type {"income" | "expense"} */
  const type = match[1] === "+" ? "income" : "expense";
  const key = plain(description);
  const past = state.transactions.filter(tx =>
    tx.type === type && !("settlement" in tx && tx.settlement) && plain(tx.description) === key
  ).sort((a,b) => b.date.localeCompare(a.date))[0];
  const guess = type === "income"
    ? (/\bsalario\b/.test(key) ? "cat_salary" : "cat_extra")
    : [...suggestions].find(([, pattern]) => pattern.test(key))?.[0] ?? "cat_other";
  return { description, type, amountCents, categoryId: past?.categoryId ?? guess };
}

/** @param {string} month @param {import("./contracts.js").Transaction[]} rows */
export function calendarDays(month, rows) {
  if (!isValidMonth(month)) return [];
  const start = new Date(month + "-01T00:00:00Z");
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const days = Array.from({ length: end.getUTCDate() }, (_, i) => ({
    date: month + "-" + String(i + 1).padStart(2, "0"),
    weekday: (start.getUTCDay() + i) % 7,
    income: false, expense: false, count: 0,
  }));
  for (const tx of rows) {
    if (!tx.date.startsWith(month + "-")) continue;
    const day = days[Number(tx.date.slice(8)) - 1];
    day[tx.type] = true;
    day.count++;
  }
  return days;
}
