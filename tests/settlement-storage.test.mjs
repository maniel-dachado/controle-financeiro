import test from "node:test";
import assert from "node:assert/strict";
import { reconcileDebit } from "../src/domain/settlements.js";
import { exportStateJson, parseBackupJson } from "../src/services/backup.js";
import { createEmptyState, loadState, saveState, StorageConflictError } from "../src/services/storage.js";

const date = "2026-03-15";
const target = { cardId: "card_main", month: "2026-03" };
const debit = {
  id: "debit", accountId: "acc_main", categoryId: "cat_other", type: "expense",
  date, description: "Pagamento", amountCents: 1000, createdAt: date + "T12:00:00Z",
};
const legacy = {
  ...createEmptyState(),
  transactions: [
    { ...debit, id: "purchase", paymentMethod: "credit_card", cardId: target.cardId },
    debit,
  ],
};

test("armazenamento local preserva o cartão implícito e volta a v1 após desfazer", t => {
  const key = "controle-financeiro:state";
  const data = new Map([[key, JSON.stringify(legacy)]]);
  globalThis.window = { localStorage: {
    getItem: name => data.get(name) ?? null,
    setItem: (name, value) => data.set(name, value),
  } };
  t.after(() => { delete globalThis.window; });

  const linked = reconcileDebit(loadState(), debit.id, target, date);
  saveState(linked);
  const restored = loadState();
  assert.equal(restored.schemaVersion, 2);
  assert.deepEqual(restored.transactions[1].settlement, target);
  assert.equal(Object.hasOwn(restored, "cards"), false);
  saveState(reconcileDebit(restored, debit.id, null, date));
  assert.deepEqual(loadState(), legacy);

  // Outra aba conciliou enquanto esta ainda tinha a versão antiga.
  data.set(key, exportStateJson(linked));
  assert.throws(() => saveState(legacy), StorageConflictError);
  assert.deepEqual(loadState(), linked);
});

test("backup impede que uma regra recorrente perca uma conciliação silenciosamente", () => {
  for (const state of [legacy, reconcileDebit(legacy, debit.id, target, date)]) {
    const recurring = [{ ...debit, through: target.month, settlement: target }];
    const invalid = { ...state, recurring };
    assert.throws(() => parseBackupJson(JSON.stringify(invalid)), /recorrência/);
    assert.throws(() => exportStateJson(invalid), /recorrência/);
  }
});
