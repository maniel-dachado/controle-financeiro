import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

test("o planejamento pede outra confirmação da fatura se houver novo débito", async t => {
  const page = await openSite(t, 390, 844);
  await page.clock.setFixedTime(new Date("2026-02-12T15:00:00Z"));
  await page.reload();
  await page.click("#plan summary");
  await page.fill("#plan-date", "2026-02-28");
  await page.fill("#plan-reserve", "10,00");
  await page.fill("#plan-bill", "100,00");
  await page.click("#plan summary");
  await page.tap('[data-action="expense"]');
  await page.fill('[name="amount"]', "100,00");
  await page.fill('[name="description"]', "Pagamento de fatura");
  await page.tap("#tx-submit-btn");
  await page.tap('[data-tab="home"]');
  await page.click("#plan summary");
  await page.waitForSelector("#plan-result:not(:empty)");
  assert.equal(await page.inputValue("#plan-bill"), "");
  assert.equal(await page.inputValue("#plan-reserve"), "10,00");
  await page.fill("#plan-bill", "0");
  assert.match(await page.innerText("#plan-result"), /Déficit estimado.*110,00/);
});

for (const width of [390, 1280]) {
  test(`planejamento em ${width}px preserva o histórico e sinaliza déficit`, async t => {
    const page = await openSite(t, width);
    await page.clock.setFixedTime(new Date("2026-02-12T15:00:00Z"));
    await page.reload();
    const snapshot = () => page.evaluate(() => localStorage.getItem("controle-financeiro:state"));
    const before = await snapshot();
    await page.click("#plan summary");
    await page.fill("#plan-date", "2026-02-28");
    await page.fill("#plan-bill", "0");
    await page.fill("#plan-reserve", "50,25");
    assert.match(await page.innerText("#plan-result"), /Déficit estimado.*50,25/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.fill("#plan-reserve", "-1");
    assert.equal(await page.getAttribute("#plan-reserve", "aria-invalid"), "true");
    assert.doesNotMatch(await page.innerText("#plan-result"), /Déficit/);
    await page.fill("#plan-reserve", "0");
    assert.equal(await page.getAttribute("#plan-reserve", "aria-invalid"), "false");
    assert.match(await page.innerText("#plan-result"), /Sobra estimada.*0,00/);
    await page.clock.setFixedTime(new Date("2026-03-01T15:00:00Z"));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    assert.equal(await page.getAttribute("#plan-date", "aria-invalid"), "true");
    assert.doesNotMatch(await page.innerText("#plan-result"), /Sobra estimada/);
    assert.equal(await snapshot(), before);
  });
}
