import test from "node:test";
import assert from "node:assert/strict";
import { projectCash } from "../src/domain/plan.js";

const today = "2026-02-12";
const end = "2026-02-28";
const rent = {
  id: "rent", type: "expense", amountCents: 120000, date: "2026-01-31",
  description: "Aluguel", accountId: "a", categoryId: "home",
};
const state = {
  transactions: [
    { ...rent, id: "salary", type: "income", amountCents: 430000, date: today },
    { ...rent, id: "next", type: "income", date: end },
    { ...rent, id: "card", paymentMethod: "credit_card", date: today },
    { ...rent, id: "later", date: "2026-03-05" },
  ],
  recurring: [{ ...rent, through: "2026-01" }],
};

test("projeção preserva a origem e considera o último dia do mês curto", () => {
  const before = structuredClone(state);
  const plan = projectCash(state, today, end, 40000, 50000);
  assert.equal(plan.cashCents, 430000);
  assert.equal(plan.availableCents, 220000);
  assert.deepEqual(plan.items.map(tx => tx.date), [end]);
  assert.deepEqual(state, before);
});

test("despesa agendada cobre uma recorrência, preservando duas compras iguais", () => {
  const transactions = [...state.transactions, { ...rent, date: end }, { ...rent, id: "second", date: end }];
  const plan = projectCash({ ...state, transactions }, today, end, 0, 0);
  assert.equal(plan.scheduledCents, 240000);
  assert.equal(plan.items.length, 2);
});

test("corte de hoje exclui amanhã e preserva déficit", () => {
  assert.equal(projectCash(state, today, today, 430001, 0).availableCents, -1);
});

test("recusa datas inválidas, centavos fracionários, negativos e estouro", () => {
  for (const date of ["2026-02-11", "2026-02-29", "2027-02-13"]) {
    assert.throws(() => projectCash(state, today, date, 0, 0), RangeError);
  }
  for (const bill of [0.5, -1, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => projectCash(state, today, end, bill, 500000), RangeError);
  }
});
