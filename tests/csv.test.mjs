import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseStatementCsv } from "../src/services/csv-parser.js";
import { createEmptyState } from "../src/services/storage.js";
import { exportStateJson } from "../src/services/backup.js";
import { prepareImport, buildTransactions } from "../src/domain/csv-import.js";
import { summarizeTransactions } from "../src/domain/ledger.js";

const csv = await readFile(new URL("../data/mock-transacoes.csv", import.meta.url), "utf8");
const [header, salary, rent, food] = csv.trim().split(/\r?\n/);
const account = "acc_main";
const createdAt = "2026-12-15T10:00:00.000Z";

function build(rows, state) {
  let counter = 0;
  return buildTransactions(rows, state, account, () => ({ id: `tx_${++counter}`, createdAt }));
}

test("prévia do extrato fictício identifica categorias e sugere Renda Extra apenas para Outros de entrada", () => {
  const state = createEmptyState();
  const { rows, rejectedRows } = prepareImport(parseStatementCsv(csv), state, account);
  assert.deepEqual(rejectedRows, []);
  assert.deepEqual(rows.map((row) => row.categoryId), [
    "cat_salary", "cat_housing", "cat_food", "cat_transport", "cat_subs", "cat_extra",
  ]);
  assert.deepEqual(rows.filter((row) => row.fallback).map((row) => row.description), ["Freela Design"]);
  assert.ok(rows.every((row) => !row.duplicate));
  const transactions = build(rows, state);
  assert.deepEqual(summarizeTransactions(transactions), {
    incomeCents: 630000, expenseCents: 232030, balanceCents: 397970,
    expenseByCategoryCents: { cat_housing: 180000, cat_food: 42590, cat_transport: 3850, cat_subs: 5590 },
  });
  assert.doesNotThrow(() => exportStateJson({ ...state, transactions }));
  assert.deepEqual(state.transactions, []);
});

test("vírgula como separador aceita BOM, CRLF, cabeçalho reordenado, aspas e quebras de linha", () => {
  const input = [
    "\uFEFFValor,Descrição,Data", "",
    '"-425,90","Supermercado, ""Bairro""",2026-12-05',
    '+5500.00,"Salario\r\nEmpresa Exemplo",2026-12-01',
    "0,Aluguel Apartamento,2026-12-02",
  ].join("\r\n");
  const { validRows, rejectedRows } = parseStatementCsv(input);
  assert.deepEqual(validRows, [
    { line: 3, date: "2026-12-05", description: 'Supermercado, "Bairro"', amountCents: 42590, type: "expense", category: "" },
    { line: 4, date: "2026-12-01", description: "Salario\nEmpresa Exemplo", amountCents: 550000, type: "income", category: "" },
  ]);
  assert.deepEqual(rejectedRows.map((row) => row.line), [6]);
});

test("linhas inválidas são reportadas sem descartar o restante do arquivo", () => {
  const input = [
    header, salary, "", rent.replace("2026-12-02", "2026-02-29"),
    rent.replace("expense", "income"), salary.replace("5500,00", "0"),
    food.replace("-425,90", "--425,90"), food.replace("Supermercado Bairro", " "),
    food.replace("-425,90", "-1.2,30"), rent + ";extra", rent.replace("2026-12-02", "2024-02-29"),
  ].join("\n");
  const { validRows, rejectedRows } = parseStatementCsv(input);
  assert.deepEqual(validRows.map((row) => row.line), [2, 11]);
  assert.deepEqual(rejectedRows.map((row) => row.line), [4, 5, 6, 7, 8, 9, 10]);
  assert.ok(rejectedRows.every((row) => row.reason));
});

test("arquivo vazio, codificação incorreta, colunas ambíguas ou aspas quebradas bloqueiam a leitura", () => {
  for (const input of [
    "  ", csv + "\uFFFD", "data;valor", "data;valor;descricao;Descrição",
    csv.replace("Aluguel Apartamento", '"Aluguel Apartamento'),
    csv.replace("Aluguel Apartamento", '"Aluguel" Apartamento'),
  ]) assert.throws(() => parseStatementCsv(input));
});

test("duplicatas são sinalizadas no histórico e no arquivo, mas a seleção explícita prevalece", () => {
  const state = createEmptyState();
  const parsed = parseStatementCsv([header, salary, food, food.replace("Supermercado Bairro", "SUPERMERCADO   BAIRRO")].join("\n"));
  state.transactions = [{ ...build(prepareImport(parsed, state, account).rows.slice(0, 1), state)[0],
    id: "anterior", description: "Salário Empresa Exemplo" }];
  const { rows } = prepareImport(parsed, state, account);
  assert.deepEqual(rows.map((row) => row.duplicate), [true, false, true]);
  const selected = build(rows.filter((row) => !row.duplicate), state);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].amountCents, 42590);
  assert.equal(selected[0].accountId, account);
  assert.ok(!("duplicate" in selected[0]) && !("line" in selected[0]));
  assert.equal(build(rows, state).length, 3);
  assert.equal(state.transactions.length, 1);
});

test("categoria desconhecida ou ambígua requer escolha manual compatível com o tipo", () => {
  const state = createEmptyState();
  state.categories.push({ id: "outra", name: "ALIMENTACAO", kind: "expense" });
  const parsed = parseStatementCsv([header, food, rent.replace("Moradia", "")].join("\n"));
  const { rows } = prepareImport(parsed, state, account);
  assert.deepEqual(rows.map((row) => row.categoryId), ["", ""]);
  assert.throws(() => build(rows, state));
  assert.throws(() => build([{ ...rows[0], categoryId: "cat_salary" }], state));
  assert.equal(build([{ ...rows[0], categoryId: "cat_food" }], state)[0].categoryId, "cat_food");
});

test("conta ausente, identificadores repetidos e valores inválidos impedem o lote", () => {
  const state = createEmptyState();
  const parsed = parseStatementCsv(csv);
  assert.throws(() => prepareImport(parsed, state, "inexistente"));
  const { rows } = prepareImport(parsed, state, account);
  const factory = () => ({ id: "tx_unico", createdAt });
  assert.throws(() => buildTransactions(rows.slice(0, 1), state, "inexistente", factory));
  assert.throws(() => buildTransactions(rows, state, account, factory));
  assert.throws(() => build([rows[0], { ...rows[1], amountCents: 0 }], state));
  assert.deepEqual(state.transactions, []);
});

test("importação rejeita identificadores e horários incompatíveis com o backup", () => {
  const state = createEmptyState();
  const { rows } = prepareImport(parseStatementCsv(csv), state, account);
  for (const metadata of [
    { id: " tx_1", createdAt },
    { id: "constructor", createdAt },
    { id: "tx_1", createdAt: "2026-02-31T10:00:00Z" },
    { id: "tx_1", createdAt: "2026-12-10T10:00:00" },
  ]) {
    assert.throws(() => buildTransactions(rows.slice(0, 1), state, account, () => metadata), /identificar/);
  }
});

test("valor decimal sem aspas em CSV separado por vírgulas não perde os centavos silenciosamente", () => {
  const input = [
    "data,descricao,valor,categoria,tipo",
    food.replaceAll(";", ","),
    rent.replace("-1800,00", '"-1.800,00"').replaceAll(";", ","),
  ].join("\n");
  const parsed = parseStatementCsv(input);
  assert.deepEqual(parsed.rejectedRows.map((row) => row.line), [2]);
  assert.deepEqual(parsed.validRows.map((row) => row.amountCents), [180000]);
});

test("reimportação integral sinaliza o lote salvo, mas distingue mudanças de data, centavos ou descrição", () => {
  const state = createEmptyState();
  const parsed = parseStatementCsv(csv);
  state.transactions = build(prepareImport(parsed, state, account).rows, state);
  const changed = [
    food.replace("2026-12-05", "2026-12-06"),
    food.replace("-425,90", "-425,91"),
    food.replace("Supermercado Bairro", "Supermercado"),
  ];
  const extended = parseStatementCsv([csv.trim(), ...changed].join("\n"));
  const { rows } = prepareImport(extended, state, account);
  assert.deepEqual(rows.filter((row) => !row.duplicate).map((row) => row.line), [8, 9, 10]);
  assert.equal(rows.filter((row) => row.duplicate).length, 6);
  const reusedId = () => ({ id: state.transactions[0].id, createdAt });
  assert.throws(() => buildTransactions(rows.slice(-1), state, account, reusedId), /identificar/);
});

test("Outros de entrada no catálogo restaurado prevalece sobre a sugestão e não afeta saídas", () => {
  const state = createEmptyState();
  state.categories.push({ id: "cat_other_income", kind: "income", name: "Outros" });
  const input = csv.replace("Moradia", "Outros");
  const { rows } = prepareImport(parseStatementCsv(input), state, account);
  assert.deepEqual(rows.filter((row) => row.category === "Outros").map((row) => row.categoryId),
    ["cat_other", "cat_other_income"]);
  assert.ok(rows.every((row) => !row.fallback));
});
