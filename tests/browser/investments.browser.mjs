import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

test("Carteira no celular preserva edição durante consulta e reflete a cotação no patrimônio", async t => {
  const page = await openSite(t, 390, 844);
  const assets = () => page.evaluate(() => JSON.parse(localStorage.getItem("controle-financeiro:state")).investments ?? []);
  const origin = new URL(page.url()).origin;
  await page.route("https://**", route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const resume = Promise.withResolvers();
  await page.route("https://api.coingecko.com/**", async route => {
    await resume.promise;
    await route.fulfill({ json: { bitcoin: { brl: 50, last_updated_at: 1735689600 } } });
  });
  await page.locator('[data-tab="investments"]').tap();
  await page.fill("#inv-symbol", "BTC");
  await page.fill("#inv-name", "Ativo fictício");
  await page.selectOption("#inv-class", "crypto");
  await page.fill("#inv-qty", "2,5");
  await page.fill("#inv-avg-cost", "12,00");
  await page.fill("#inv-current-price", "20,00");
  await page.selectOption("#inv-quote-source", "crypto_public");
  await page.fill("#inv-purchase-date", "31/02/2025");
  await page.tap(".inv-form button[type=submit]");
  assert.match(await page.innerText(".inv-form-error"), /DD\/MM\/AAAA/);
  await page.fill("#inv-purchase-date", "28/02/2025");
  await page.tap(".inv-form button[type=submit]");
  assert.equal((await assets())[0].purchaseDate, "2025-02-28");
  const refresh = page.getByRole("button", { name: "Atualizar cotações agora" });
  await Promise.all([page.waitForRequest("https://api.coingecko.com/**"), refresh.tap()]);
  await page.locator(".inv-asset").getByText("Editar").tap();
  await page.fill("#inv-current-price", "30,00");
  await page.tap(".inv-form button[type=submit]");
  resume.resolve();
  await refresh.waitFor();
  assert.equal((await assets())[0].currentPriceCents, 3000);
  await refresh.tap();
  await page.getByText(/1 cotação atualizada/).first().waitFor({ state: "attached" });
  assert.equal((await assets())[0].currentPriceCents, 5000);
  assert.match(await page.textContent("#net-worth-panel"), /125,00/);
  await page.reload();
  await page.locator(".inv-asset").waitFor();
  assert.match(await page.innerText(".inv-asset"), /28\/02\/2025/);
  page.once("dialog", dialog => dialog.accept());
  await page.locator(".inv-asset").getByText("Excluir").tap();
  assert.deepEqual(await assets(), []);
  assert.doesNotMatch(await page.textContent("#net-worth-panel"), /125,00/);
});
