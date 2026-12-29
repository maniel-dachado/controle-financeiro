import test from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

test("Sincronização manual preserva a cópia local em conflito e restaura após confirmação", async t => {
  const page = await openSite(t, 390, 844, "#more");
  const url = "https://projeto.example";
  const email = "exemplo@example.org";
  const version = "2026-12-01T10:00:00.123456+00:00";
  let remote;
  let patchVersion;
  await page.route(url + "/**", route => {
    const req = route.request();
    if (req.url().includes("/auth/v1/token")) {
      return route.fulfill({ json: { access_token: "exemplo", user: { id: "teste", email } } });
    }
    if (req.method() === "POST") {
      remote = { ...req.postDataJSON(), updated_at: version };
      return route.fulfill({ json: [{ updated_at: version }] });
    }
    if (req.method() === "PATCH") {
      patchVersion = new URL(req.url()).searchParams.get("updated_at");
      return route.fulfill({ json: [] });
    }
    return route.fulfill({ json: remote ? [remote] : [] });
  });
  const panel = page.locator("#auth-panel");
  await panel.locator(".auth-config summary").tap();
  await panel.locator("[name=supabaseUrl]").fill(url);
  await panel.locator("[name=supabaseAnonKey]").fill("sb_publishable_chave_ficticia");
  await panel.locator(".auth-config button[type=submit]").tap();
  await panel.locator("[name=email]").fill(email);
  await panel.locator("[name=password]").fill("somente-teste");
  await panel.locator(".auth-logged-out button[type=submit]").tap();
  const send = panel.getByRole("button", { name: "Enviar para a nuvem" });
  await send.tap();
  await panel.getByText(/Dados enviados/).waitFor();
  assert.equal(remote.user_id, "teste");
  const local = () => page.evaluate(() => localStorage.getItem("controle-financeiro:state"));
  const before = await local();
  await send.tap();
  await panel.getByText(/backup mudou durante o envio/).waitFor();
  assert.equal(patchVersion, "eq." + version);
  assert.equal(await local(), before);
  remote.state.cards = [{ id: "teste", name: "Exemplo", active: true, limitCents: 10000, closingDay: 5, dueDay: 12 }];
  page.once("dialog", dialog => dialog.accept());
  await panel.getByRole("button", { name: "Buscar da nuvem" }).tap();
  await panel.getByText(/Dados baixados/).waitFor();
  assert.deepEqual(JSON.parse(await local()).cards, remote.state.cards);
  await page.locator('[data-tab="home"]').tap();
  await page.locator("#cards-panel").getByText("Exemplo", { exact: true }).first().waitFor();
});
