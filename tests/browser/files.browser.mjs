import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { openSite } from "./session.mjs";

const mock = fileURLToPath(new URL("../../data/mock-transacoes.csv", import.meta.url));

test("CSV fictício, cancelamentos, download e restauração do backup no Chrome", async t => {
  const page = await openSite(t, 1280, 820);
  const tab = name => page.locator(`[data-tab="${name}"]`).click();
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem("controle-financeiro:state")));
  async function choose(selector, file) {
    const event = page.waitForEvent("filechooser");
    await page.locator(selector).click();
    await (await event).setFiles(file);
  }
  async function preview() {
    await choose("#csv-file", mock);
    await page.locator("#csv-preview").waitFor();
    assert.equal(await page.locator(".csv-row").count(), 6);
  }

  await tab("more");
  await preview();
  assert.equal(await page.locator(".csv-row :checked[type=checkbox]").count(), 6);
  await page.locator("#csv-cancel").click();
  assert.equal(await state(), null);
  await preview();
  await page.locator("#csv-confirm").click();
  const imported = await state();
  assert.equal(imported.transactions.length, 6);
  await preview();
  assert.equal(await page.locator(".csv-row :checked[type=checkbox]").count(), 0);
  assert.equal(await page.locator("#csv-confirm").isDisabled(), true);
  await page.locator("#csv-cancel").click();

  const pending = page.waitForEvent("download");
  await page.locator("#export-json").click();
  const download = await pending;
  assert.match(download.suggestedFilename(), /^controle-financeiro-\d{4}-\d{2}-\d{2}\.json$/);
  const buffer = await readFile(await download.path());
  assert.deepEqual(JSON.parse(buffer.toString("utf8")), imported);
  const backup = { name: download.suggestedFilename(), mimeType: "application/json", buffer };

  await tab("history");
  await page.locator("#filter-month").fill("2026-12");
  page.once("dialog", dialog => dialog.accept());
  await page.locator(".tx-delete").first().click();
  const changed = await state();
  assert.equal(changed.transactions.length, 5);
  await tab("more");
  page.once("dialog", dialog => dialog.dismiss());
  await choose("#import-json", backup);
  await page.locator("#backup-status").filter({ hasText: "cancelada" }).waitFor();
  assert.deepEqual(await state(), changed);
  page.once("dialog", dialog => dialog.accept());
  await choose("#import-json", backup);
  await page.locator("#backup-status").filter({ hasText: "restaurado" }).waitFor();
  assert.deepEqual(await state(), imported);
  await page.reload();
  await tab("home");
  await page.locator("#filter-month").fill("2026-12");
  assert.match(await page.locator("#total-balance").innerText(), /R\$\s*3\.979,70/);
  assert.deepEqual(await state(), imported);
});
