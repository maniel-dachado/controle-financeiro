import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { openSite } from "./session.mjs";

test("projeção combina baixa parcial com fatura manual restante sem contar o débito duas vezes", async t => {
  if (!existsSync(new URL("../../src/domain/settlements.js", import.meta.url))) {
    return t.skip("A branch de planejamento ainda não inclui o PR de conciliação.");
  }
  const page = await openSite(t);
  await page.clock.setFixedTime(new Date("2025-01-15T15:00:00Z"));
  await page.reload();

  for (const [method, amount, description] of [
    ["credit_card", "600,00", "Compra fatura teste"],
    ["account", "200,00", "Baixa parcial teste"],
  ]) {
    await page.locator('[data-action="expense"]').click();
    await page.fill("[name=amount]", amount);
    await page.fill("#tx-date", "12/01/2025");
    await page.fill("[name=description]", description);
    await page.selectOption('[name="paymentMethod"]', method);
    await page.locator("#tx-submit-btn").click();
    assert.equal(await page.textContent("#tx-error"), "");
    await page.locator('[data-tab="home"]').click();
  }

  await page.fill("#filter-month", "2025-01");
  await page.click("#plan summary");
  await page.fill("#plan-date", "2025-01-31");
  await page.fill("#plan-bill", "600,00");

  const panel = page.locator("details.settlement").first();
  await panel.locator("summary").click();
  await panel.locator("select").selectOption({ index: 1 });
  page.once("dialog", dialog => dialog.accept());
  await panel.locator("button.settle").click();
  assert.equal(await page.inputValue("#plan-bill"), "");
  assert.doesNotMatch(await page.innerText("#plan-result"), /Déficit estimado/);

  const projectedBalance = async () => {
    const plan = page.locator("#plan");
    if (await plan.getAttribute("open") === null) await plan.locator("summary").click();
    await page.fill("#plan-date", "2025-01-31");
    await page.fill("#plan-bill", "400,00");
    await page.fill("#plan-reserve", "0");
    return (await page.textContent("#plan-result")).replace(/\s/g, "");
  };

  const reconciled = await projectedBalance();
  assert.match(reconciled, /Saldoemcontaatéhoje-R\$200,00/);
  assert.match(reconciled, /Faturasinformadas-R\$400,00/);
  assert.match(reconciled, /Déficitestimado/);
  assert.match(reconciled, /-R\$600,00/);

  await page.locator('[data-tab="home"]').click();
  const undo = page.locator("details.settlement button.unsettle").first();
  page.once("dialog", dialog => dialog.accept());
  await undo.click();
  assert.equal(await page.inputValue("#plan-bill"), "");
  const undone = await projectedBalance();
  assert.match(undone, /Saldoemcontaatéhoje-R\$200,00/);
  assert.match(undone, /Faturasinformadas-R\$400,00/);
  assert.match(undone, /-R\$600,00/);
  assert.equal(undone, reconciled);
});
