import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

test("Conciliação parcial no celular persiste e pode ser desfeita sem duplicar o débito", async t => {
  const page = await openSite(t, 390, 844);
  const panel = page.locator("details.settlement").first();
  const openPanel = async () => {
    if (await panel.getAttribute("open") === null) await panel.locator("summary").tap();
  };
  const verify = async (remaining, balance) => {
    assert.match(await page.textContent(".settlement-balance"), remaining);
    for (const selector of ["#total-balance", "#net-worth-total"]) {
      assert.equal((await page.textContent(selector)).replace(/\s/g, ""), balance);
    }
    const count = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("controle-financeiro:state")).transactions.length);
    assert.equal(count, 2);
  };

  for (const [method, amount, description] of [
    ["credit_card", "600,00", "Compra teste"],
    ["account", "200,00", "Pagamento parcial"],
  ]) {
    await page.locator('[data-action="expense"]').tap();
    await page.fill("[name=amount]", amount);
    await page.fill("#tx-date", "12/01/2025");
    await page.fill("[name=description]", description);
    await page.selectOption("[name=paymentMethod]", method);
    await page.locator("#tx-submit-btn").tap();
    assert.equal(await page.textContent("#tx-error"), "");
    await page.locator('[data-tab="home"]').tap();
  }
  await page.fill("#filter-month", "2025-01");
  await verify(/600,00/, "-R$800,00");
  await page.locator('[data-tab="history"]').tap();
  await page.getByRole("button", { name: /Editar Pagamento parcial/ }).tap();
  await page.locator('[data-tab="home"]').tap();
  await openPanel();
  await panel.locator("select").selectOption({ index: 1 });
  page.once("dialog", dialog => dialog.accept());
  await panel.locator("button.settle").tap();
  await verify(/600,00/, "-R$800,00");
  await page.locator('[data-tab="entry"]').tap();
  await page.tap("#tx-cancel-edit");
  await page.locator('[data-tab="home"]').tap();
  await openPanel();
  await panel.locator("select").selectOption({ index: 1 });
  page.once("dialog", dialog => dialog.accept());
  await panel.locator("button.settle").tap();
  await verify(/400,00/, "-R$600,00");
  assert.ok(await panel.evaluate(el => el.open));
  await panel.getByRole("button", { name: /Desfazer conciliação.*Pagamento parcial/ }).waitFor();

  await page.reload();
  await page.fill("#filter-month", "2025-01");
  await verify(/400,00/, "-R$600,00");
  await openPanel();
  page.once("dialog", dialog => dialog.accept());
  await panel.locator("button.unsettle").tap();
  await verify(/600,00/, "-R$800,00");
});
