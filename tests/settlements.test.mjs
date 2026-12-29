import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyState } from "../src/services/storage.js";
import { exportStateJson, parseBackupJson } from "../src/services/backup.js";
import { summarizeCardStatements } from "../src/domain/cards.js";
import { updateTransaction, summarizeTransactions, summarizeMonthlyWithCards } from "../src/domain/ledger.js";
import { calculateNetWorth } from "../src/domain/net-worth.js";
import { reconcileDebit } from "../src/domain/settlements.js";
import { DEFAULT_CARDS } from "../src/domain/types.js";

const today = "2026-04-12";
const target = { cardId: "card_main", month: "2026-03" };
const entry = {
  accountId: "acc_main", categoryId: "cat_other", type: "expense",
  date: today, description: "Débito", createdAt: today + "T12:00:00Z",
};
const base = {
  ...createEmptyState(),
  cards: [{ ...DEFAULT_CARDS[0], limitCents: 100000 }, { ...DEFAULT_CARDS[0], id: "second" }],
  transactions: [
    { ...entry, id: "salary", categoryId: "cat_salary", type: "income", amountCents: 500000, date: "2026-03-01" },
    { ...entry, id: "purchase", paymentMethod: "credit_card", cardId: "card_main", date: "2026-03-10", amountCents: 60000 },
  ],
};
const partialDebit = { ...entry, id: "partial", amountCents: 20000 };
const partialInput = { ...base, transactions: [...base.transactions, partialDebit] };
const partial = reconcileDebit(partialInput, "partial", target, today);
const completed = reconcileDebit({
  ...partial, transactions: [...partial.transactions, { ...entry, id: "remaining", amountCents: 40000 }],
}, "remaining", target, today);

test("baixas em outro mês reduzem caixa e dívida em igual valor sem alterar patrimônio", () => {
  for (const [state, paid] of [[base, 0], [partial, 20000], [completed, 60000]]) {
    const worth = calculateNetWorth(state, "2026-04");
    assert.equal(worth.accountBalanceCents, 500000 - paid);
    assert.equal(worth.creditCardLiabilityCents, 60000 - paid);
    assert.equal(worth.netWorthCents, 440000);
    const march = summarizeCardStatements(state.transactions, "2026-03", state.cards);
    assert.equal(march.totalCents, 60000);
    assert.equal(march.byCard[0].paidCents, paid);
    assert.equal(march.byCard[0].remainingCents, 60000 - paid);
    assert.equal(march.byCard[0].availableCents, 40000 + paid);
    assert.equal(march.byCard[1].paidCents, 0);
    assert.equal(summarizeMonthlyWithCards(state.transactions, "2026-04").netBalanceCents, 0);
    assert.equal(summarizeMonthlyWithCards(state.transactions, "2026-03").netBalanceCents, 440000);
    assert.deepEqual(summarizeTransactions(state.transactions).expenseByCategoryCents, { cat_other: 60000 });
  }
});

test("desfazer restaura o lançamento e a versão original sem mutação", () => {
  assert.deepEqual(reconcileDebit(partial, "partial", null, today), partialInput);
  assert.equal(partialDebit.settlement, undefined);
  assert.deepEqual(partial.transactions.at(-1).settlement, target);
  assert.equal(partial.schemaVersion, 2);
});

test("rejeita dupla baixa, excesso, receita, cartão, débito futuro e fatura incorreta", () => {
  for (const id of ["partial", "salary", "purchase", "unknown"]) {
    assert.throws(() => reconcileDebit(partial, id, target, today), RangeError);
  }
  assert.throws(() => reconcileDebit(partialInput, "partial", target, "2026-04-11"), RangeError);
  for (const wrong of [{ ...target, month: "2026-04" }, { ...target, cardId: "second" }]) {
    assert.throws(() => reconcileDebit(partialInput, "partial", wrong, today), RangeError);
  }
  const extra = { ...entry, id: "extra", amountCents: 1 };
  assert.throws(() => reconcileDebit({ ...completed, transactions: [...completed.transactions, extra] },
    "extra", target, today), RangeError);
});

test("bloqueia alteração de pagamento e redução da compra abaixo do total pago", () => {
  assert.equal(updateTransaction(partial, "partial", { amountCents: 10 }).ok, false);
  assert.equal(updateTransaction(completed, "purchase", { amountCents: 59999 }).ok, false);
  assert.equal(updateTransaction(partial, "purchase", { amountCents: 50000 }).ok, true);
});

test("backup v1 e v2 preserva vínculos e rejeita perda de compra, versão ou referência", () => {
  for (const state of [base, partial, completed]) {
    assert.deepEqual(parseBackupJson(exportStateJson(state)).state, state);
  }
  for (const mutate of [
    s => { s.schemaVersion = 1; },
    s => { s.transactions.splice(1, 1); },
    s => { s.transactions[2].settlement.cardId = "outro"; },
    s => { s.transactions[2].settlement.month = "2026-14"; },
    s => { s.transactions[2].amountCents = 60001; },
    s => { s.transactions.push(s.transactions[2]); },
  ]) {
    const invalid = structuredClone(partial);
    mutate(invalid);
    assert.throws(() => parseBackupJson(JSON.stringify(invalid)));
  }
});
