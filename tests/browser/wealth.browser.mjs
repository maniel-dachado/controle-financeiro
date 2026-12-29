import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";
import { DEFAULT_CARDS } from "../../src/domain/types.js";
import { createEmptyState } from "../../src/services/storage.js";
import { exportStateJson } from "../../src/services/backup.js";

test("Patrimônio usa a renda fixa atual e desconta a compra apenas uma vez ao mudar o mês", async t => {
  const page = await openSite(t);
  await page.clock.setFixedTime(new Date("2027-01-01T15:00:00Z"));
  const backup = exportStateJson({
    ...createEmptyState(),
    cards: [{ ...DEFAULT_CARDS[0], closingDay: 20 }],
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
  });
  await page.evaluate(json => localStorage.setItem("controle-financeiro:state", json), backup);
  await page.reload();
  assert.match(await page.innerText("#net-worth-total"), /85,00$/);
  assert.match(await page.innerText(".nw-legend"), /110,00/);
  assert.match(await page.innerText("#total-card-bill"), /25,00$/);
  assert.match(await page.innerText(".nw-footer"), /01\/2027.*25,00$/);
  await page.fill("#filter-month", "2026-12");
  assert.match(await page.innerText(".nw-footer"), /12\/2026.*0,00$/);
  assert.match(await page.innerText("#total-card-bill"), /\s0,00$/);
  assert.match(await page.innerText("#net-worth-total"), /85,00$/);
});
