import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

test("detalhe da fatura acompanha o fechamento, os filtros e o teclado", async t => {
  const page = await openSite(t, 390);
  await page.click('[data-action="expense"]');
  await page.fill("[name=amount]", "123,45");
  await page.fill("#tx-date", "26/12/2025");
  await page.fill("[name=description]", "Compra de dezembro");
  await page.selectOption("[name=paymentMethod]", "credit_card");
  await page.click("#tx-submit-btn");
  await page.click('[data-tab="home"]');
  await page.fill("#filter-month", "2026-01");
  await page.click('[data-breakdown="card"]');
  assert.match(await page.innerText("#breakdown-items"), /Compra de dezembro/);
  assert.match(await page.innerText("#breakdown-amount"), /123,45/);
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#breakdown"), false);
  await page.selectOption("#filter-type", "income");
  await page.click('[data-breakdown="all"]');
  assert.equal(await page.locator("#breakdown li").count(), 0);
  assert.match(await page.innerText("#breakdown-note"), /Nenhum lançamento/);
});
