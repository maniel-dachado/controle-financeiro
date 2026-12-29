import test from "node:test";
import assert from "node:assert/strict";
import { planLimit, projectCash } from "../src/domain/plan.js";

const today = "2026-06-01";
const until = "2026-06-30";
const rent = {
  id: "rent", date: "2026-05-12", amountCents: 2, type: "expense",
  description: "Aluguel", accountId: "a", categoryId: "home",
};
const rentRule = { ...rent, through: "2026-05" };

test("limita a projeção à última data civil suportada", () => {
  const lastDate = "9999-12-31";
  assert.equal(planLimit("9999-01-02"), lastDate);
  const plan = projectCash({ transactions: [] }, "9999-01-02", lastDate, 0, 0);
  assert.equal(plan.availableCents, 0);
});

test("receita recorrente futura não impede a projeção de despesas em conta", () => {
  const salary = { ...rent, id: "salary", type: "income", amountCents: Number.MAX_SAFE_INTEGER };
  const state = {
    transactions: [salary],
    recurring: [rentRule, { ...salary, amountCents: 1, through: "2026-05" }],
  };
  const plan = projectCash(state, today, until, 0, 0);
  assert.equal(plan.cashCents, Number.MAX_SAFE_INTEGER);
  assert.equal(plan.scheduledCents, 2);
  assert.equal(plan.availableCents, Number.MAX_SAFE_INTEGER - 2);
});

test("compra e recorrência no cartão ficam fora da projeção em conta", () => {
  const card = {
    ...rent, id: "card", paymentMethod: "credit_card", cardId: "card_main",
    amountCents: Number.MAX_SAFE_INTEGER - 2,
  };
  const state = {
    transactions: [card],
    recurring: [rentRule, { ...card, amountCents: 1, through: "2026-05" }],
  };
  const plan = projectCash(state, today, until, 0, 0);
  assert.equal(plan.cashCents, 0);
  assert.equal(plan.scheduledCents, 2);
  assert.equal(plan.availableCents, -2);
  assert.deepEqual(plan.items.map(tx => tx.date), ["2026-06-12"]);
});

test("despesa posterior ao horizonte não bloqueia recorrência prevista em conta", () => {
  const state = {
    transactions: [{ ...rent, date: "2026-07-01", amountCents: Number.MAX_SAFE_INTEGER }],
    recurring: [rentRule],
  };
  const plan = projectCash(state, today, until, 0, 0);
  assert.equal(plan.scheduledCents, 2);
  assert.equal(plan.availableCents, -2);
});
