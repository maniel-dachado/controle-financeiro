import test from "node:test";
import assert from "node:assert/strict";
import { summarizeCardStatements } from "../src/domain/cards.js";
import { reconcileDebit } from "../src/domain/settlements.js";
import { DEFAULT_CARDS } from "../src/domain/types.js";
import { createEmptyState } from "../src/services/storage.js";

const day = "2026-03-02";
const target = { cardId: DEFAULT_CARDS[0].id, month: "2026-03" };
const debit = {
  id: "debit", type: "expense", amountCents: 300, date: day,
  accountId: "acc_main", categoryId: "cat_other", description: "Pagamento",
  createdAt: day + "T12:00:00Z",
};
const state = {
  ...createEmptyState(),
  cards: DEFAULT_CARDS,
  transactions: [
    { ...debit, id: "purchase", paymentMethod: "credit_card", cardId: target.cardId,
      statementMonth: target.month, amountCents: 500 },
    debit,
  ],
};

test("resumo com lista de cartões incompleta preserva o pagamento da fatura", () => {
  const paid = reconcileDebit(state, debit.id, target, day);
  const [item] = summarizeCardStatements(paid.transactions, target.month, []).byCard;
  assert.equal(item.paidCents, 300);
  assert.equal(item.remainingCents, 200);
});

test("apenas null desfaz a conciliação quando o destino está ausente ou inválido", () => {
  const paid = reconcileDebit(state, debit.id, target, day);
  for (const invalid of [undefined, false, "", 0]) {
    assert.throws(() => reconcileDebit(paid, debit.id, invalid, day), RangeError);
  }
  assert.deepEqual(reconcileDebit(paid, debit.id, null, day), state);
});
