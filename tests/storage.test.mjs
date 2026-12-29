import test from "node:test";
import assert from "node:assert/strict";
import {
  createEmptyState, loadState, saveState, serializeCurrentState, StorageConflictError,
} from "../src/services/storage.js";
import { exportStateJson, parseBackupJson } from "../src/services/backup.js";

const tx = {
  id: "tx_1", accountId: "acc_main", categoryId: "cat_food", type: "expense",
  description: "Mercado", amountCents: 4590, date: "2026-12-02", createdAt: "2026-12-02T12:00:00Z",
};
const budget = { month: "2026-12", categoryId: "cat_food", limitCents: 5000 };
const state = { ...createEmptyState(), transactions: [tx], budgets: [budget] };
const key = "controle-financeiro:state";

function memoryStorage(t) {
  const data = new Map();
  const storage = {
    getItem: (name) => data.get(name) ?? null,
    setItem: (name, value) => data.set(name, value),
  };
  globalThis.window = { localStorage: storage };
  t.after(() => { delete globalThis.window; });
  return storage;
}

test("backup preserva os dados e aceita versão 1 sem orçamentos", () => {
  const restored = parseBackupJson(exportStateJson(state));
  assert.deepEqual(restored, { state, rejectedCount: 0 });
  const legacy = { ...state, schemaVersion: 1, budgets: undefined };
  assert.deepEqual(parseBackupJson(JSON.stringify(legacy)), {
    state: { ...state, budgets: [] }, rejectedCount: 0,
  });
});

test("backup rejeita JSON, versão e catálogos inválidos", () => {
  assert.throws(() => parseBackupJson("{"));
  for (const change of [
    { schemaVersion: 999 }, { schemaVersion: undefined }, { transactions: null },
    { accounts: [] }, { categories: [...state.categories, state.categories[0]] },
  ]) assert.throws(() => parseBackupJson(JSON.stringify({ ...state, ...change })));
});

test("tipos incorretos na raiz e nos catálogos invalidam o backup inteiro", () => {
  for (const data of [
    null, [], { ...state, schemaVersion: "1" }, { ...state, budgets: {} },
    { ...state, accounts: [{ ...state.accounts[0], name: ["Conta Corrente"] }] },
    { ...state, categories: [...state.categories, { id: 42, name: "Outros", kind: "expense" }] },
    { ...state, categories: [...state.categories, null] },
  ]) assert.throws(() => parseBackupJson(JSON.stringify(data)), { name: "Error" });
});

test("registros com tipos incorretos não são convertidos nem ocultam registros válidos posteriores", () => {
  const invalidTransactions = [
    null, [], { ...tx, amountCents: "4590" }, { ...tx, description: ["Mercado"] },
    { ...tx, date: [tx.date] }, { ...tx, createdAt: 1796212800000 }, { ...tx, accountId: [tx.accountId] },
  ];
  const invalidBudgets = [
    null, { ...budget, limitCents: "5000" }, { ...budget, limitCents: false },
    { ...budget, month: [budget.month] }, { ...budget, categoryId: [budget.categoryId] },
  ];
  const raw = JSON.stringify({
    ...state, transactions: [...invalidTransactions, tx], budgets: [...invalidBudgets, budget],
  });
  assert.deepEqual(parseBackupJson(raw), {
    state, rejectedCount: invalidTransactions.length + invalidBudgets.length,
  });
});

test("registros inválidos e duplicados são reportados e impedem exportação parcial", () => {
  const mixed = {
    ...state,
    transactions: [
      tx, tx, { ...tx, id: "tx_2", amountCents: 0 }, { ...tx, id: "tx_3", accountId: "desconhecida" },
      { ...tx, id: "tx_4", categoryId: "cat_salary" }, { ...tx, id: "tx_5", date: "2026-02-31" },
    ],
    budgets: [budget, budget, { ...budget, month: "2027-01", limitCents: -1 }],
  };
  assert.deepEqual(parseBackupJson(JSON.stringify(mixed)), { state, rejectedCount: 7 });
  assert.throws(() => exportStateJson(mixed));
});

test("soma insegura é rejeitada mesmo com lançamentos individuais válidos", () => {
  const large = { ...tx, id: "tx_2", amountCents: Number.MAX_SAFE_INTEGER };
  const unsafe = { ...state, transactions: [large, tx] };
  assert.throws(() => parseBackupJson(JSON.stringify(unsafe)));
  assert.throws(() => exportStateJson(unsafe));
});

test("backup bloqueia carteira cuja soma excede o limite de centavos", () => {
  const asset = {
    symbol: "EXEMPLO", name: "Exemplo", assetClass: "other", quantity: 1, avgCostCents: 100,
    currentPriceCents: Number.MAX_SAFE_INTEGER, quoteSource: "manual", purchaseDate: "2026-01-01",
  };
  const overflow = { ...state, investments: [{ ...asset, id: "a1" }, { ...asset, id: "a2" }] };
  assert.throws(() => parseBackupJson(JSON.stringify(overflow)), RangeError);
  assert.throws(() => exportStateJson(overflow), RangeError);
});

test("compra antiga sem fatura salva precisa ter fechamento calculável", () => {
  const card = { id: "c1", name: "Exemplo", limitCents: 5000, closingDay: 15, dueDay: 21, active: true };
  const purchase = { ...tx, paymentMethod: "credit_card", cardId: card.id, date: "9999-12-31" };
  const backup = { ...state, cards: [card], transactions: [purchase] };
  assert.equal(parseBackupJson(JSON.stringify(backup)).rejectedCount, 1);
  assert.throws(() => exportStateJson(backup));
  purchase.date = "9999-12-15";
  assert.equal(parseBackupJson(JSON.stringify(backup)).rejectedCount, 0);
});

test("cadastro e exclusão sobrevivem à recarga e preservam o orçamento", (t) => {
  memoryStorage(t);
  assert.deepEqual(loadState(), createEmptyState());
  saveState(state);
  assert.deepEqual(loadState(), state);
  const afterDeletion = { ...state, transactions: [] };
  saveState(afterDeletion);
  assert.deepEqual(loadState(), afterDeletion);
});

test("leitura corrompida bloqueia gravação sem sobrescrever o original", (t) => {
  const storage = memoryStorage(t);
  loadState();
  for (const raw of ["{", JSON.stringify({ ...state, transactions: [tx, tx] })]) {
    storage.setItem(key, raw);
    assert.throws(loadState);
    assert.throws(() => saveState(createEmptyState()), StorageConflictError);
    assert.equal(storage.getItem(key), raw);
  }
});

test("mudança em outra aba impede salvar ou exportar até recarregar", (t) => {
  const storage = memoryStorage(t);
  const stale = loadState();
  storage.setItem(key, exportStateJson(state));
  assert.throws(() => saveState(stale), StorageConflictError);
  assert.throws(() => serializeCurrentState(stale), StorageConflictError);
  assert.deepEqual(loadState(), state);
  assert.equal(serializeCurrentState(state), exportStateJson(state));
});

test("falha de gravação mantém o conteúdo e permite nova tentativa", (t) => {
  const storage = memoryStorage(t);
  loadState();
  saveState(state);
  const original = storage.setItem;
  storage.setItem = () => { throw new Error("Sem espaço"); };
  const next = { ...state, transactions: [] };
  assert.throws(() => saveState(next), /Sem espaço/);
  assert.equal(storage.getItem(key), exportStateJson(state));
  storage.setItem = original;
  saveState(next);
  assert.deepEqual(loadState(), next);
});
