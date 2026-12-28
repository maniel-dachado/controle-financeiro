import test from "node:test";
import assert from "node:assert/strict";
import { parsePositiveBrlToCents, formatCents } from "../src/domain/money.js";
import { DEFAULT_CATEGORIES, isValidIsoDate, validateTransaction } from "../src/domain/types.js";
import { filterTransactions, summarizeTransactions } from "../src/domain/ledger.js";
import { isValidMonth, monthlyExpenses, updateBudget } from "../src/domain/budgets.js";

const food = {
  id: "tx_1", date: "2026-12-02", createdAt: "2026-12-02T12:00:00Z",
  description: "Mercado", amountCents: 4590, type: "expense",
  accountId: "acc_main", categoryId: "cat_food",
};
const transactions = [
  food,
  { ...food, id: "tx_2", amountCents: 10 },
  { ...food, id: "tx_3", amountCents: 1000, categoryId: "cat_transport" },
  { ...food, id: "tx_4", amountCents: 10000, type: "income", categoryId: "cat_salary" },
  { ...food, id: "tx_5", date: "2026-11-30" },
  { ...food, id: "tx_6", date: "2027-01-01" },
];
const month = "2026-12";

test("conversão exata em centavos e apresentação em reais", () => {
  for (const [input, cents] of [
    ["10", 1000], ["10,5", 1050], ["1.250,90", 125090], [" 45.90 ", 4590], [100, 10000],
  ]) assert.equal(parsePositiveBrlToCents(input), cents, String(input));
  assert.equal(parsePositiveBrlToCents("0,10") + parsePositiveBrlToCents("0,20"), 30);
  assert.match(formatCents(4590), /^R\$\s45,90$/);
  assert.match(formatCents(-1200), /^-R\$\s12,00$/);
  assert.match(formatCents(-1), /^-R\$\s0,01$/);
  assert.match(formatCents(Number.MAX_SAFE_INTEGER), /^R\$\s90\.071\.992\.547\.409,91$/);
  assert.throws(() => formatCents(1.5), TypeError);
});

test("valores inválidos, nulos ou inseguros são rejeitados", () => {
  for (const input of [null, undefined, "", " ", "abc", 0, "0,00", "-5", "1,234", "1.2,30", NaN, "90071992547409,92"]) {
    assert.equal(parsePositiveBrlToCents(input), null, String(input));
  }
});

test("datas reais, anos bissextos e meses completos", () => {
  assert.ok(isValidIsoDate("2024-02-29"));
  assert.ok(isValidIsoDate("0099-12-31"));
  assert.equal(isValidIsoDate("0000-01-01"), false);
  for (const date of ["2026-02-29", "2026-02-31", "2026-13-01", "2026-1-01", "01/12/2026"]) {
    assert.equal(isValidIsoDate(date), false, date);
  }
  assert.ok(isValidMonth(month));
  for (const value of ["", "2026-1", "2026-00", "2026-13", "0000-01"]) {
    assert.equal(isValidMonth(value), false, value);
  }
});

test("lançamento exige descrição, valor positivo inteiro, data, tipo, conta e categoria", () => {
  assert.ok(validateTransaction(food).ok);
  for (const change of [
    { description: "  " }, { amountCents: 0 }, { amountCents: -1 }, { amountCents: 1.5 },
    { amountCents: NaN }, { amountCents: Number.MAX_SAFE_INTEGER + 1 }, { date: "2026-02-31" },
    { type: "transfer" }, { accountId: "" }, { categoryId: " " },
    { description: {} }, { accountId: 1 }, { categoryId: true },
  ]) {
    const result = validateTransaction({ ...food, ...change });
    assert.equal(result.ok, false);
    assert.ok(result.errors.length);
  }
});

test("resumo protege a precisão dos totais e trata IDs como dados", () => {
  const summary = summarizeTransactions([{ ...food, categoryId: "constructor" }]);
  assert.equal(summary.expenseByCategoryCents.constructor, 4590);
  assert.throws(() => summarizeTransactions([
    food, { ...food, amountCents: Number.MAX_SAFE_INTEGER },
  ]), RangeError);
});

test("filtros combinados e resumo mensal conciliam categorias com despesas", () => {
  assert.deepEqual(summarizeTransactions([]), {
    incomeCents: 0, expenseCents: 0, balanceCents: 0, expenseByCategoryCents: {},
  });
  const result = summarizeTransactions(filterTransactions(transactions, { month }));
  assert.deepEqual(result, {
    incomeCents: 10000, expenseCents: 5600, balanceCents: 4400,
    expenseByCategoryCents: { cat_food: 4600, cat_transport: 1000 },
  });
  const filters = { month, type: "expense", categoryId: "cat_food" };
  assert.deepEqual(filterTransactions(transactions, { month: "2026-1" }), []);
  assert.deepEqual(filterTransactions(transactions, filters), transactions.slice(0, 2));
  assert.deepEqual(filterTransactions(transactions, { ...filters, type: "income" }), []);
  assert.equal(summarizeTransactions([food]).balanceCents, -4590);
});

test("limite mensal pode ser substituído, zerado ou removido sem afetar outro mês", () => {
  const state = { categories: DEFAULT_CATEGORIES, transactions, budgets: [] };
  const item = () => monthlyExpenses(state, month).find((row) => row.id === "cat_food");
  state.budgets = updateBudget(state, "2027-01", "cat_food", "1.000,00");
  assert.equal(item().limit, undefined);
  state.budgets = updateBudget(state, month, "cat_food", "50");
  assert.equal(item().spent, 4600);
  assert.equal(item().difference, 400);
  assert.equal(item().progress, 0.92);
  assert.equal(item().exceeded, false);
  state.budgets = updateBudget(state, month, "cat_food", "0,00");
  assert.equal(item().exceeded, true);
  assert.equal(item().difference, 4600);
  assert.equal(item().progress, 1);
  state.budgets = updateBudget(state, month, "cat_food", " ");
  assert.deepEqual(state.budgets, [{ month: "2027-01", categoryId: "cat_food", limitCents: 100000 }]);
});

test("limites inválidos e categorias de entrada são rejeitados", () => {
  const state = { categories: DEFAULT_CATEGORIES, transactions: [], budgets: [] };
  for (const value of ["-1", "abc", "1,123", "1.2,30"]) {
    assert.equal(updateBudget(state, month, "cat_food", value), null);
  }
  assert.equal(updateBudget(state, month, "cat_salary", "10"), null);
  assert.equal(updateBudget(state, "2026-13", "cat_food", "10"), null);
  state.budgets = updateBudget(state, month, "cat_food", "0");
  assert.equal(monthlyExpenses(state, month).find((row) => row.id === "cat_food").progress, 0);
});
