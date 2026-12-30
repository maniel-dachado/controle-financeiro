import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

const snapshot = page => page.evaluate(() => JSON.parse(localStorage.getItem("controle-financeiro:state")));

test("primeira anotação, busca, repetir com revisão, alerta de duplicidade e desfazer", async t => {
  const p = await openSite(t, 390);
  assert.ok(await p.isVisible("#first-steps"));
  await p.click("#first-income");
  assert.equal(await p.inputValue("[name=type]"), "income");
  await p.click('[data-tab="home"]');
  await p.fill("#jot-line", "Café 18,50");
  await p.click("#jot-save");
  await p.click("#jot-save");
  const saved = await snapshot(p);
  assert.equal(saved.transactions.length, 1);
  assert.ok(!await p.isVisible("#first-steps"));
  await p.click("#previous-month");
  await p.click("#find-open");
  await p.fill("#finder-query", "cafe 18,50");
  await p.click(".finder-item");
  await p.getByText("Repetir hoje", { exact: true }).click();
  assert.equal(await p.inputValue("#jot-category"), "cat_food");
  assert.deepEqual(await snapshot(p), saved);
  p.once("dialog", dialog => dialog.dismiss());
  await p.click("#jot-save");
  assert.deepEqual(await snapshot(p), saved);
  p.once("dialog", dialog => dialog.accept());
  await p.click("#jot-save");
  assert.equal((await snapshot(p)).transactions.length, 2);
  await p.click("#undo-action");
  assert.deepEqual(await snapshot(p), saved);
  await p.keyboard.press("Control+k");
  await p.click(".finder-item");
  await p.getByText("Abrir mês no histórico").click();
  assert.equal(await p.locator(".tx-description").innerText(), "Café");
  p.once("dialog", dialog => dialog.accept());
  await p.click(".tx-delete");
  await p.click("#undo-action");
  assert.deepEqual(await snapshot(p), saved);
});

test("copia limites selecionados e desfaz sem remover o orçamento do mês anterior", async t => {
  const p = await openSite(t, 390);
  await p.click('[data-tab="budgets"]');
  await p.fill("#filter-month", "2025-12");
  const row = p.locator(".budget-row").filter({hasText:"Alimentação"});
  await row.locator("input").fill("100,00");
  await row.locator("button").click();
  const before = await snapshot(p);
  await p.click("#next-month");
  await p.click("#budget-overview summary");
  await p.click("#budget-overview button");
  assert.equal(await row.locator("input").inputValue(), "100,00");
  assert.equal((await snapshot(p)).budgets.length, 2);
  await p.click("#undo-action");
  assert.deepEqual(await snapshot(p), before);
  assert.equal(await row.locator("input").inputValue(), "");
});

test("desfazer não sobrescreve mudanças salvas em outra aba", async t => {
  const p = await openSite(t);
  await p.fill("#jot-line", "Padaria 15");
  await p.click("#jot-save");
  await p.click("#jot-save");
  const other = await snapshot(p);
  other.transactions[0].description = "Compra alterada";
  await p.evaluate(value => localStorage.setItem("controle-financeiro:state", JSON.stringify(value)), other);
  await p.click("#undo-action");
  assert.match(await p.innerText("#undo-message"), /outra aba/);
  assert.deepEqual(await snapshot(p), other);
});
