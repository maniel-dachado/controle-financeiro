// Execução explícita apenas com uma conta descartável e navegador isolado.
import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

test("Supabase real: sessão, gravação condicional, restauração e cotações B3", async t => {
  const email = process.env.CF_SMOKE_EMAIL;
  assert.match(email, /^cf-smoke-[a-f0-9-]{36}@example\.com$/);
  const page = await openSite(t, 390, 844, "#more");
  page.setDefaultTimeout(15000);
  const panel = page.locator("#auth-panel");
  await panel.locator("[name=email]").fill(email);
  await panel.locator("[name=password]").fill(process.env.CF_SMOKE_PASSWORD);
  await panel.locator(".auth-logged-out button[type=submit]").tap();
  await panel.locator(".auth-connected").waitFor();
  const send = panel.getByRole("button", { name: "Enviar para a nuvem" });
  const save = async method => {
    const response = page.waitForResponse(r => r.url().includes("/rest/v1/finance_snapshots") &&
      r.request().method() === method);
    await send.tap();
    assert.ok((await response).ok());
    await panel.getByText(/Dados enviados/).waitFor();
  };
  const existing = await page.evaluate(async () => {
    const api = await import("./src/services/supabase-client.js");
    return Boolean(await api.pullRemoteState());
  });
  if (!existing) await save("POST");
  await page.locator('[data-tab="entry"]').tap();
  await page.fill("[name=amount]", "12,34");
  await page.fill("[name=description]", "Exemplo de sincronização");
  await page.tap("#tx-submit-btn");
  await page.locator('[data-tab="more"]').tap();
  await save("PATCH");
  await page.evaluate(() => localStorage.removeItem("controle-financeiro:state"));
  await page.reload();
  page.once("dialog", dialog => dialog.accept());
  await panel.getByRole("button", { name: "Buscar da nuvem" }).tap();
  await panel.getByText(/Dados baixados/).waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("controle-financeiro:state"))
    .transactions[0].amountCents), 1234);
  console.log("Login, gravação e restauração confirmados.");
  const result = await page.evaluate(async () => {
    const { refreshQuotes } = await import("./src/services/market-data.js");
    const api = await import("./src/services/supabase-client.js");
    return refreshQuotes(["PETR4", "VALE3"].map(symbol => ({ symbol, quoteSource: "edge_b3" })),
      { force: true, supabaseConfig: api.getSupabaseConfig(), session: api.getSession() });
  });
  assert.deepEqual(result.errors, []);
  for (const symbol of ["PETR4", "VALE3"]) {
    const quote = result.updates["edge_b3:" + symbol];
    assert.ok(quote.priceCents > 0);
    console.log(symbol, quote.priceCents, "centavos", quote.lastQuotedAt);
  }
  await panel.getByRole("button", { name: "Sair" }).tap();
  await panel.locator("[name=email]").waitFor();
});
