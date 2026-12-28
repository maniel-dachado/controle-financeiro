import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

test("Painel compacto no celular, privacidade e atalho de entrada", async t => {
  const page = await openSite(t, 375, 812, "/?widget=1");
  const balance = page.locator("#widget-panel strong").first();
  assert.match(await balance.innerText(), /•••/);
  await page.tap("#widget-toggle");
  assert.match(await balance.innerText(), /0,00/);
  await page.tap('[data-widget-action="income"]');
  assert.equal(await page.locator("#tx-form [name=type]").inputValue(), "income");
  assert.equal(await page.isVisible("#tx-form"), true);
  await page.tap('[data-tab="more"]');
  await page.tap('#widget-setup a[href="?widget=1"]');
  assert.match(await balance.innerText(), /•••/);
  await page.goBack();
  await page.waitForSelector("#widget-setup");
  await page.goForward();
  await page.waitForSelector("#widget-panel");
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  assert.match(await page.title(), /Painel compacto/);
  await page.tap("#widget-open");
  assert.equal(await page.isVisible("#total-balance"), true);
});
