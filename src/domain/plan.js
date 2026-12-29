import { applyDue } from "./recurring.js";
import { isValidIsoDate } from "./types.js";

/** @param {number} cents */
function checked(cents) {
  if (!Number.isSafeInteger(cents)) throw new RangeError("Valor fora do intervalo seguro.");
  return cents;
}

/** @param {string} today */
export function planLimit(today) {
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + 365);
  return date.getUTCFullYear() > 9999 ? "9999-12-31" : date.toISOString().slice(0, 10);
}

/**
 * Simulação isolada. A v1 não registra a liquidação da fatura, por isso o
 * saldo a pagar é informado explicitamente e compras no cartão ficam fora.
 * @param {import("./contracts.js").AppState} state
 * @param {string} today
 * @param {string} until
 * @param {number} billCents
 * @param {number} reserveCents
 */
export function projectCash(state, today, until, billCents, reserveCents) {
  if (!isValidIsoDate(today) || !isValidIsoDate(until) || until < today || until > planLimit(today)) {
    throw new RangeError("Escolha uma data entre hoje e os próximos 365 dias.");
  }
  if (checked(billCents) < 0 || checked(reserveCents) < 0) {
    throw new RangeError("Faturas e reserva não podem ser negativas.");
  }

  const ids = new Set(state.transactions.map(tx => tx.id));
  let counter = 0;
  const metadata = () => {
    let id;
    do { id = "preview-" + counter++; } while (ids.has(id));
    return { id, createdAt: today + "T00:00:00.000Z" };
  };

  const income = applyDue({
    ...state,
    transactions: state.transactions.filter(tx =>
      tx.type === "income" && tx.paymentMethod !== "credit_card" && tx.date <= today),
    recurring: state.recurring?.filter(rule => rule.type === "income" && rule.paymentMethod !== "credit_card"),
  }, today, metadata);
  const expenses = applyDue({
    ...state,
    transactions: state.transactions.filter(tx =>
      tx.type === "expense" && tx.paymentMethod !== "credit_card" && tx.date <= until),
    recurring: state.recurring?.filter(rule => rule.type === "expense" && rule.paymentMethod !== "credit_card"),
  }, until, metadata);

  let cashCents = income.transactions.reduce((sum, tx) => checked(sum + tx.amountCents), 0);
  let scheduledCents = 0;
  const items = [];
  for (const tx of expenses.transactions) {
    if (tx.date <= today) {
      cashCents = checked(cashCents - tx.amountCents);
    } else {
      scheduledCents = checked(scheduledCents + tx.amountCents);
      items.push(tx);
    }
  }
  items.sort((a, b) => a.date.localeCompare(b.date));
  const availableCents = checked(cashCents - scheduledCents - billCents - reserveCents);
  return { cashCents, scheduledCents, availableCents, items };
}
