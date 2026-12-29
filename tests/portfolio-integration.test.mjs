import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyState } from "../src/services/storage.js";
import { exportStateJson, parseBackupJson } from "../src/services/backup.js";
import { summarizeMonthlyWithCards, updateTransaction } from "../src/domain/ledger.js";
import { calculateNetWorth } from "../src/domain/net-worth.js";
import { summarizePortfolio } from "../src/domain/investments.js";
import { DEFAULT_CARDS } from "../src/domain/types.js";

function example() {
  return {
    ...createEmptyState(),
    cards: [{ ...DEFAULT_CARDS[0], closingDay: 30 }],
    transactions: [{
      id: "tx_exemplo", date: "2026-12-27", type: "expense", amountCents: 2500,
      description: "Mercado", accountId: "acc_main", categoryId: "cat_food",
      createdAt: "2026-12-27T10:00:00Z", paymentMethod: "credit_card",
      cardId: "card_main", statementMonth: "2027-01",
    }],
    investments: [{
      id: "ativo_exemplo", symbol: "CDB", name: "CDB fictício", assetClass: "fixed_income",
      quantity: 1, avgCostCents: 10000, currentPriceCents: 10000, purchaseDate: "2026-01-01",
      quoteSource: "fixed_rate", annualRateBps: 1000,
    }],
  };
}

test("editar a descrição preserva a fatura original mesmo após mudar o fechamento", () => {
  const state = example();
  const tx = state.transactions[0];
  const result = updateTransaction(state, tx.id, {
    date: tx.date, paymentMethod: tx.paymentMethod, cardId: tx.cardId, description: "Feira",
  });
  assert.equal(result.ok, true);
  assert.equal(result.state.transactions[0].statementMonth, "2027-01");
  const moved = updateTransaction(state, tx.id, { date: "2026-12-10" });
  assert.equal(moved.state.transactions[0].statementMonth, "2026-12");
});

test("após restaurar, patrimônio e resumo usam a mesma fatura e avaliação da carteira", () => {
  const { state, rejectedCount } = parseBackupJson(exportStateJson(example()));
  assert.equal(rejectedCount, 0);
  const date = "2027-01-01";
  const portfolio = summarizePortfolio(state.investments, date);
  const worth = calculateNetWorth(state, "2027-01", date);
  const monthly = month => summarizeMonthlyWithCards(state.transactions, month, state.cards);
  assert.equal(monthly("2026-12").netBalanceCents, 0);
  assert.equal(monthly("2027-01").netBalanceCents, -2500);
  assert.equal(worth.monthCardBillCents, monthly("2027-01").cardStatementCents);
  assert.ok(portfolio.totalCurrentCents > 10000);
  assert.equal(worth.investmentsTotalCents, portfolio.totalCurrentCents);
  assert.equal(worth.netWorthCents, portfolio.totalCurrentCents - 2500);
});
