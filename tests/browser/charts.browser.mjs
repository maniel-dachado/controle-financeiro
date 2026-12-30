import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";
import { createEmptyState } from "../../src/services/storage.js";

test("Chrome móvel mostra gráficos filtrados e salva e remove o limite mensal", async (t) => {
  const page = await openSite(t, 390, 844);
  const state = createEmptyState();
  const key = "controle-financeiro:state";
  const text = async (selector) => (await page.locator(selector).innerText()).replace(/\s/g, "");
  const budgets = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)).budgets, key);
  const month = page.locator("#filter-month");
  const checkWidth = async () => assert.ok(await page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth
  ), "A página excede a largura disponível");
  assert.equal(await page.locator(".chart-empty").count(), 2);
  state.transactions = [
    ["2026-12-31", "income", "cat_salary", 120000],
    ["2027-01-01", "expense", "cat_food", 7500],
    ["2027-01-02", "expense", "cat_transport", 2500],
  ].map(([date, type, categoryId, amountCents], i) => ({
    id: "exemplo_" + i, description: "Lançamento fictício", accountId: "acc_main",
    date, type, categoryId, amountCents, createdAt: "2027-01-02T12:00:00Z",
  }));
  await page.evaluate(([k, raw]) => localStorage.setItem(k, raw), [key, JSON.stringify(state)]);
  await page.reload();
  await month.fill("2027-01");
  await checkWidth();
  await page.click(".insights summary");
  const bars = page.locator(".chart-month");
  assert.equal(await bars.count(), 6);
  assert.equal(await page.locator(".chart-ring circle").count(), 2);
  assert.ok(await bars.last().locator("rect").last().isVisible());
  await bars.nth(4).tap();
  assert.match(await text(".chart-detail"), /Dez2026EntradasR\$1\.200,00/);
  const food = page.locator(".chart-key").filter({ hasText: "Alimentação" });
  await food.tap();
  assert.equal(await text(".chart-ring strong"), "75%");
  await food.press("Enter");
  assert.equal(await text(".chart-ring strong"), "100%");
  await page.click("#toggle-filters");
  await page.locator("#filter-category").selectOption("cat_food");
  assert.equal(await text("#total-expense"), "R$75,00");
  assert.equal(await page.locator(".chart-key").count(), 1);
  await page.locator("#filter-type").selectOption("income");
  assert.equal(await page.locator("#filter-category").inputValue(), "");
  assert.equal(await text("#total-expense"), "R$0,00");
  assert.equal(await page.locator(".chart-categories .chart-empty").count(), 1);
  await page.locator('[data-tab="budgets"]').tap();
  const row = page.locator(".budget-row").filter({ hasText: "Alimentação" });
  const input = row.locator("input");
  await checkWidth();
  assert.match(await text(".budget-row:has-text('Alimentação') .budget-status"), /R\$75,00/);
  await input.fill("100,00");
  await row.locator("button").tap();
  assert.deepEqual(await budgets(), [{ month: "2027-01", categoryId: "cat_food", limitCents: 10000 }]);
  assert.equal(await row.locator("progress").getAttribute("value"), "0.75");
  await page.reload();
  await month.fill("2027-01");
  assert.equal(await input.inputValue(), "100,00");
  await input.fill("0");
  await row.locator("button").tap();
  assert.equal((await budgets())[0].limitCents, 0);
  assert.match(await row.innerText(), /Excesso/);
  await input.fill("");
  await row.locator("button").tap();
  assert.deepEqual(await budgets(), []);
  assert.equal(await row.locator("progress").count(), 0);
  assert.match(await row.innerText(), /Sem limite/);
});
