import test from "node:test";
import assert from "node:assert/strict";
import { calculateNetWorth } from "../src/domain/net-worth.js";

// Caracteriza a v1. Substituir a expectativa ao introduzir liquidação explícita.
test("v1 mantém a compra anterior no passivo mesmo sem fatura no mês consultado", () => {
  const purchase = {
    id: "mock-1", accountId: "a", categoryId: "mercado", type: "expense",
    amountCents: 60000, date: "2026-03-01", description: "Compra fictícia",
    createdAt: "2026-03-01T15:00:00Z", paymentMethod: "credit_card",
    cardId: "c", statementMonth: "2026-03"
  };
  const state = {
    transactions: [purchase], investments: [],
    cards: [{ id: "c", name: "Teste", active: true, closingDay: 10, dueDay: 18, limitCents: 100000 }]
  };
  const march = calculateNetWorth(state, "2026-03");
  const april = calculateNetWorth(state, "2026-04");
  assert.equal(march.monthCardBillCents, 60000);
  assert.equal(april.monthCardBillCents, 0);
  assert.equal(april.creditCardLiabilityCents, 60000);
  assert.equal(april.netWorthCents, -60000);
});
