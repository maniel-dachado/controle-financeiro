import test from "node:test";
import assert from "node:assert/strict";
import { formatDateBr, parseDateBr } from "../src/domain/dates.js";
import { applyDue, dueDate, resolveOccurrence } from "../src/domain/recurring.js";
import { chartData } from "../src/domain/charts.js";
import { receiptSuggestion } from "../src/domain/receipt.js";
import { createEmptyState } from "../src/services/storage.js";
import { exportStateJson, parseBackupJson } from "../src/services/backup.js";

test("datas brasileiras preservam dia e mês e rejeitam datas impossíveis", () => {
  assert.equal(parseDateBr(" 04/05/2026 "), "2026-05-04");
  assert.equal(formatDateBr("2026-05-04"), "04/05/2026");
  assert.equal(parseDateBr("29/02/2024"), "2024-02-29");
  for (const value of ["29/02/2026", "31/04/2026", "04/13/2026", "01/01/26", "", null]) {
    assert.equal(parseDateBr(value), null);
  }
  assert.equal(formatDateBr("2026-02-31"), "");
});

const rule = {
  id: "mensal", type: "expense", description: "Aluguel fictício", amountCents: 180000,
  accountId: "acc_main", categoryId: "cat_housing", date: "2026-01-31", through: "2026-01",
};
const metadata = { id: "tx_marco", createdAt: "2026-03-31T12:00:00Z" };

test("abrir várias vezes registra os atrasados uma vez e preserva o dia 31", () => {
  const initial = { ...createEmptyState(), recurring: [rule] };
  let created = 0;
  const factory = () => ({ ...metadata, id: `tx_${++created}` });
  const posted = applyDue(initial, "2026-04-30", factory);
  assert.deepEqual(posted.transactions.map(tx => tx.date), ["2026-02-28", "2026-03-31", "2026-04-30"]);
  assert.equal(posted.recurring[0].through, "2026-04");
  assert.deepEqual(initial.transactions, []);
  assert.equal(initial.recurring[0].through, "2026-01");

  const reopened = parseBackupJson(exportStateJson(posted)).state;
  assert.equal(applyDue(reopened, "2026-04-30", factory), reopened);
  assert.equal(applyDue(reopened, "2026-05-30", factory), reopened);
  assert.equal(created, 3);
  const may = applyDue(reopened, "2026-05-31", factory);
  assert.equal(may.transactions.at(-1).date, "2026-05-31");
  assert.equal(created, 4);
});

test("uma regra futura não gera lançamento ao processar outra já vencida", () => {
  const future = { ...rule, id: "futura", date: "2026-05-10", through: "2026-05" };
  const state = { ...createEmptyState(), recurring: [rule, future] };
  assert.equal(applyDue(state, "2026-02-27", assert.fail), state);
  const posted = applyDue(state, "2026-03-30", () => metadata);
  assert.deepEqual(posted.transactions.map(tx => tx.date), ["2026-02-28"]);
  assert.deepEqual(posted.recurring, [{ ...rule, through: "2026-02" }, future]);
});

test("um lançamento manual cobre apenas uma das duas recorrências equivalentes", () => {
  const manual = {
    ...metadata, id: "manual", description: "ALUGUEL  FICTICIO", date: "2026-02-28",
    type: rule.type, amountCents: rule.amountCents, accountId: rule.accountId, categoryId: rule.categoryId,
  };
  const state = { ...createEmptyState(), transactions: [manual], recurring: [rule] };
  const covered = applyDue(state, manual.date, assert.fail);
  assert.deepEqual(covered.transactions, [manual]);
  assert.equal(covered.recurring[0].through, "2026-02");

  const two = { ...state, recurring: [rule, { ...rule, id: "segunda" }] };
  const posted = applyDue(two, manual.date, () => metadata);
  assert.deepEqual(posted.transactions.map(tx => tx.id), ["manual", metadata.id]);
  assert.deepEqual(posted.recurring.map(item => item.through), ["2026-02", "2026-02"]);
  assert.equal(applyDue(posted, manual.date, assert.fail), posted);
});

test("a coincidência de recorrências exige mesma conta e tipo, mas independe da categoria", () => {
  const state = createEmptyState();
  state.accounts.push({ id: "outra", name: "Segunda conta", currency: "BRL" });
  const tx = {
    ...metadata, id: "manual", accountId: rule.accountId, type: rule.type, categoryId: "cat_other",
    description: rule.description, amountCents: rule.amountCents, date: "2026-02-28",
  };
  for (const change of [{ accountId: "outra" }, { type: "income", categoryId: "cat_salary" }]) {
    const initial = { ...state, recurring: [rule], transactions: [{ ...tx, ...change }] };
    const posted = applyDue(initial, tx.date, () => metadata);
    assert.equal(posted.transactions.length, 2);
    assert.equal(posted.transactions[1].accountId, rule.accountId);
    assert.equal(posted.transactions[1].type, rule.type);
  }
  const covered = applyDue({ ...state, recurring: [rule], transactions: [tx] }, tx.date, assert.fail);
  assert.deepEqual(covered.transactions, [tx]);
  assert.equal(covered.recurring[0].through, "2026-02");
});

test("estouro de centavos não avança a recorrência manual ou automática", () => {
  const initial = {
    ...createEmptyState(), recurring: [rule],
    transactions: [{
      ...metadata, id: "anterior", accountId: rule.accountId, type: rule.type, categoryId: rule.categoryId,
      description: "Valor limite", amountCents: Number.MAX_SAFE_INTEGER, date: "2026-01-01",
    }],
  };
  const before = exportStateJson(initial);
  assert.throws(() => resolveOccurrence(initial, rule.id, metadata), RangeError);
  assert.throws(() => applyDue(initial, "2026-02-28", () => metadata), RangeError);
  assert.equal(exportStateJson(initial), before);
  assert.equal(resolveOccurrence(initial, rule.id, null).recurring[0].through, "2026-02");
});

test("dezembro de 9999 encerra a regra após a última ocorrência", () => {
  const state = { ...createEmptyState(), recurring: [{ ...rule, through: "9999-11" }] };
  assert.equal(applyDue(state, "9999-12-30", assert.fail), state);
  const final = applyDue(state, "9999-12-31", () => metadata);
  assert.equal(final.transactions[0].date, "9999-12-31");
  assert.deepEqual(final.recurring, []);
  assert.equal(applyDue(final, "9999-12-31", assert.fail), final);
  assert.deepEqual(parseBackupJson(exportStateJson(final)).state, final);
});

test("pular fevereiro mantém o dia 31 em março e confirmar cria um único lançamento", () => {
  const initial = { ...createEmptyState(), recurring: [rule] };
  assert.equal(dueDate(rule), "2026-02-28");
  const skipped = resolveOccurrence(initial, rule.id, null);
  assert.equal(initial.recurring[0].through, "2026-01");
  assert.deepEqual(skipped.transactions, []);
  assert.equal(skipped.recurring[0].through, "2026-02");
  assert.equal(dueDate(skipped.recurring[0]), "2026-03-31");
  const confirmed = resolveOccurrence(skipped, rule.id, metadata);
  assert.deepEqual(skipped.transactions, []);
  assert.deepEqual(confirmed.transactions, [{
    ...metadata, type: "expense", description: rule.description, amountCents: 180000,
    accountId: "acc_main", categoryId: "cat_housing", date: "2026-03-31",
  }]);
  assert.equal(confirmed.recurring[0].through, "2026-03");
  assert.equal(dueDate(confirmed.recurring[0]), "2026-04-30");
  assert.throws(() => resolveOccurrence(confirmed, rule.id, metadata));
  assert.deepEqual(parseBackupJson(exportStateJson(confirmed)).state, confirmed);
});

test("confirmar fevereiro bissexto preserva o dia original e dezembro avança o ano", () => {
  const leap = { ...rule, date: "2023-12-31", through: "2023-12" };
  assert.equal(dueDate(leap), "2024-01-31");
  const state = { ...createEmptyState(), recurring: [{ ...leap, through: "2024-01" }] };
  const february = resolveOccurrence(state, leap.id, metadata);
  assert.equal(february.transactions[0].date, "2024-02-29");
  assert.equal(dueDate(february.recurring[0]), "2024-03-31");
});

test("gráficos incluem seis meses civis e só as despesas do mês escolhido na rosca", () => {
  const state = createEmptyState();
  function add(date, categoryId, amountCents, type = "expense") {
    state.transactions.push({
      ...metadata, id: String(state.transactions.length), type, date, categoryId,
      amountCents, accountId: "acc_main", description: "Exemplo",
    });
  }
  add("2026-07-31", "cat_food", 99000);
  add("2026-08-01", "cat_food", 25);
  add("2026-12-31", "cat_salary", 20000, "income");
  add("2027-01-01", "cat_food", 1000);
  add("2027-01-10", "cat_food", 2000);
  add("2027-01-31", "cat_transport", 1000);
  add("2027-02-01", "cat_food", 99000);
  const filters = { month: "2027-01", categoryId: "", type: "" };
  const data = chartData(state, filters);
  assert.deepEqual(data.months.map((m) => m.key), [
    "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01",
  ]);
  assert.deepEqual(data.months.map((m) => m.expenseCents), [25, 0, 0, 0, 0, 4000]);
  assert.equal(data.peak, 20000);
  assert.equal(data.total, 4000);
  assert.deepEqual(data.slices.map(({ name, cents, share }) => [name, cents, share]), [
    ["Alimentação", 3000, 0.75], ["Transporte", 1000, 0.25],
  ]);
  const food = chartData(state, { ...filters, categoryId: "cat_food" });
  assert.equal(food.peak, 3000);
  assert.equal(food.slices[0].share, 1);
  const income = chartData(state, { ...filters, type: "income" });
  assert.equal(income.months[4].incomeCents, 20000);
  assert.equal(income.total, 0);
  assert.deepEqual(income.slices, []);
  assert.equal(chartData(createEmptyState(), filters).peak, 0);
});

test("a sugestão de leitura prioriza o total pago e ignora troco, imposto e desconto", () => {
  const text = [
    "Mercado Fictício", "Data 25-12-2026", "Subtotal R$ 1.300,00", "Desconto R$ 49,10",
    "TOTAL PAGO R$ 1.250,90", "Dinheiro R$ 1.500,00", "Troco R$ 249,10", "Impostos R$ 10,00",
  ].join("\r\n");
  assert.deepEqual(receiptSuggestion(text), {
    description: "Mercado Fictício", amount: "1.250,90", date: "25/12/2026",
  });
  assert.equal(receiptSuggestion("Valor final R$ 45.90").amount, "45,90");
  assert.equal(receiptSuggestion("Quantidade total 2,00").amount, "");
  assert.equal(receiptSuggestion("SUB-TOTAL R$ 100,00").amount, "");
  assert.deepEqual(receiptSuggestion("31/02/2026\nTOTAL 0,00"), {
    amount: "", date: "", description: "",
  });
});
