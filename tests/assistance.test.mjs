import test from "node:test";
import assert from "node:assert/strict";
import { findEntries, searchIndex, previousLimits, similarEntry, budgetReview } from "../src/domain/assistance.js";
import { createEmptyState } from "../src/services/storage.js";

const debit = { id: "a", date: "2026-01-02", description: "Café", type: "expense",
  categoryId: "cat_food", amountCents: 1850, accountId: "acc_main", createdAt: "2026-01-02T11:00:00Z" };

test("busca em meses distintos combina categoria, conta, data e valor exato", () => {
  const state = createEmptyState();
  state.transactions = [debit, { ...debit, id: "b", date: "2025-12-31", amountCents: 11850 }];
  const index = searchIndex(state);
  assert.deepEqual(findEntries(index, "cafe R$ 18,50").map(r => r.tx.id), ["a"]);
  assert.deepEqual(findEntries(index, "alimentacao corrente 12/2025").map(r => r.tx.id), ["b"]);
  assert.equal(findEntries(index, "18.50").length, 1);
  assert.equal(findEntries(index, "jantar").length, 0);
});

test("sinaliza coincidência na mesma conta, respeita cartão e data", () => {
  const rows = [debit];
  assert.ok(similarEntry(rows, { ...debit, paymentMethod: "account", description: " cafe " }));
  for (const patch of [{ accountId: "b" }, { cardId: "c", paymentMethod: "credit_card" },
    { amountCents: 1851 }, { type: "income" }, { date: "2026-01-03" }]) {
    assert.ok(!similarEntry(rows, { ...debit, ...patch }));
  }
});

test("virada do ano preserva limites atuais, inclusive zero, e avisa a partir de 80%", () => {
  const state = createEmptyState();
  state.transactions.push({ ...debit, amountCents: 800 });
  state.budgets = [
    { month: "2025-12", categoryId: "cat_food", limitCents: 3000 },
    { month: "2025-12", categoryId: "cat_health", limitCents: 0 },
    { month: "2026-01", categoryId: "cat_food", limitCents: 1000 },
  ];
  const before = structuredClone(state);
  assert.deepEqual(previousLimits(state, "2026-01"), [{ month: "2026-01", categoryId: "cat_health", limitCents: 0 }]);
  assert.equal(budgetReview(state, "2026-01").warnings[0].difference, 200);
  assert.deepEqual(state, before);
  state.transactions[0].amountCents = 799;
  assert.equal(budgetReview(state, "2026-01").warnings.length, 0);
});
