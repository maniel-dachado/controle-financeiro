import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

test("Cartão após o fechamento, filtros do histórico e edição da data da compra", async t => {
  const page = await openSite(t);
  const tab = name => page.click(`[data-tab="${name}"]`);
  const month = value => page.fill("#filter-month", value);
  const verifyBill = async value => {
    for (const selector of ["#total-card-bill", ".cards-total-value", ".cardlet-amount"]) {
      assert.equal((await page.textContent(selector)).replace(/\s/g, ""), "R$" + value);
    }
    assert.equal((await page.textContent("#total-expense")).replace(/\s/g, ""), "R$0,00");
    const balance = value === "0,00" ? "R$0,00" : "-R$" + value;
    assert.equal((await page.textContent("#total-balance")).replace(/\s/g, ""), balance);
  };
  await page.click('[data-action="expense"]');
  await page.fill("[name=amount]", "123,45");
  await page.fill("#tx-date", "26/12/2025");
  await page.fill("[name=description]", "Compra teste");
  await page.selectOption("[name=paymentMethod]", "credit_card");
  assert.match(await page.textContent("#tx-statement-preview"), /01\/2026/);
  await page.click("#tx-submit-btn");
  assert.equal(await page.textContent("#tx-error"), "");
  await tab("home");
  await month("2025-12");
  await verifyBill("0,00");
  await month("2026-01");
  await verifyBill("123,45");
  await tab("history");
  assert.equal(await page.locator(".tx-edit").count(), 0);
  await month("2025-12");
  assert.match(await page.textContent("#tx-list"), /fatura 01\/2026/);
  await page.selectOption("#filter-type", "income");
  assert.equal(await page.locator(".tx-edit").count(), 0);
  await page.selectOption("#filter-type", "expense");
  await page.click(".tx-edit");
  assert.equal(await page.inputValue("[name=paymentMethod]"), "credit_card");
  await page.fill("#tx-date", "25/12/2025");
  await page.click("#tx-submit-btn");
  assert.equal(await page.textContent("#tx-error"), "");
  await tab("home");
  await page.reload();
  await month("2025-12");
  await verifyBill("123,45");
  await month("2026-01");
  await verifyBill("0,00");
});
