import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyState } from "../src/services/storage.js";
import { parseNote, budgetAfter, calendarDays } from "../src/domain/notebook.js";

test("anotação identifica valor, entrada explícita e a última categoria usada", () => {
  const state = createEmptyState();
  assert.deepEqual(parseNote("Padaria 18,50", state), {
    description: "Padaria", categoryId: "cat_food", type: "expense", amountCents: 1850,
  });
  assert.deepEqual(parseNote("+ Salário R$ 4.000,99", state), {
    description: "Salário", categoryId: "cat_salary", type: "income", amountCents: 400099,
  });
  state.transactions.push({ date: "2026-06-01", description: "Café", categoryId: "cat_leisure", type: "expense" });
  assert.equal(parseNote("CAFE 12", state).categoryId, "cat_leisure");
  for (const text of ["Só texto", "35", "Café 0", "Café 1,234", "Café 9007199254740999"]) {
    assert.equal(parseNote(text, state), null);
  }
});

test("calendário civil mantém os dois tipos no mesmo dia e respeita fevereiro bissexto", () => {
  const days = calendarDays("2024-02", [
    { date: "2024-02-29", type: "expense" }, { date: "2024-02-29", type: "income" },
    { date: "2024-03-01", type: "income" },
  ]);
  assert.equal(days.length, 29);
  assert.deepEqual(days.at(-1), { date: "2024-02-29", weekday: 4, income: true, expense: true, count: 2 });
  assert.equal(days[0].count, 0);
});

test("prévia usa a categoria e o mês escolhidos sem mudar o orçamento", () => {
  const state = createEmptyState();
  state.budgets.push({ month: "2026-05", categoryId: "cat_food", limitCents: 10000 });
  state.transactions.push({ date: "2026-05-01", categoryId: "cat_food", type: "expense", amountCents: 8500 });
  const copy = structuredClone(state);
  assert.equal(budgetAfter(state, "2026-05-13", "cat_food", 1501), -1);
  assert.equal(budgetAfter(state, "2026-06-13", "cat_food", 1501), null);
  assert.deepEqual(state, copy);
});
