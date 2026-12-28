import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

test("Salário do dia 31 recupera fevereiro e março uma só vez ao reabrir", async t => {
  const page = await openSite(t);
  await page.clock.setFixedTime(new Date("2026-01-31T15:00:00Z"));
  await page.reload();
  await page.click('[data-action="income"]');
  await page.getByRole("button", { name: "Salário", exact: true }).click();
  await page.fill('[name="amount"]', "3200,00");
  await page.check('[name="monthly"]');
  await page.click("#tx-form button[type=submit]");
  const dates = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem("controle-financeiro:state")).transactions.map(tx => tx.date));
  assert.deepEqual(await dates(), ["2026-01-31"]);
  await page.clock.setFixedTime(new Date("2026-04-05T15:00:00Z"));
  for (let i = 0; i < 2; i++) {
    await page.reload();
    assert.deepEqual(await dates(), ["2026-01-31", "2026-02-28", "2026-03-31"]);
  }
});
