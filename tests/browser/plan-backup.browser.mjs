import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyState } from "../../src/services/storage.js";
import { openSite } from "./session.mjs";

test("restaurar backup limpa a simulação anterior apenas após confirmação", async t => {
  const page = await openSite(t);
  await page.clock.setFixedTime(new Date("2026-02-12T15:00:00Z"));
  await page.reload();
  await page.click("#plan summary");
  await page.fill("#plan-date", "2026-02-28");
  await page.fill("#plan-bill", "100,00");
  await page.fill("#plan-reserve", "50,25");
  const fields = () => page.locator("#plan input").evaluateAll(inputs => inputs.map(el => el.value));
  const original = await fields();
  assert.match(await page.innerText("#plan-result"), /Déficit estimado.*150,25/);
  await page.click('[data-tab="more"]');
  const backup = {
    name: "carteira.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(createEmptyState())),
  };
  async function restore(confirm) {
    page.once("dialog", dialog => confirm ? dialog.accept() : dialog.dismiss());
    await page.setInputFiles("#import-json", backup);
    await page.locator("#backup-status").filter({ hasText: confirm ? "restaurado" : "cancelada" }).waitFor();
  }
  await restore(false);
  assert.deepEqual(await fields(), original);
  await restore(true);
  await page.click('[data-tab="home"]');
  assert.deepEqual(await fields(), ["", "", ""]);
  assert.match(await page.innerText("#plan-result"), /Escolha a data/);
  assert.equal(await page.locator("#plan-items li").count(), 0);
});
