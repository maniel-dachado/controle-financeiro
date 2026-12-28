import test from "node:test";
import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import { openSite } from "./session.mjs";

function receipt() {
  const canvas = createCanvas(800, 280);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 800, 280);
  ctx.fillStyle = "black";
  ctx.font = "44px Arial, sans-serif";
  ctx.fillText("Mercado Ficticio", 35, 70);
  ctx.fillText("Data 25/12/2026", 35, 145);
  ctx.fillText("TOTAL PAGO R$ 125,90", 35, 220);
  return { name: "mercado.png", mimeType: "image/png", buffer: canvas.toBuffer("image/png") };
}

test("Foto e galeria usam OCR local e só salvam após revisão", async t => {
  const page = await openSite(t, 390, 844);
  const origin = new URL(page.url()).origin;
  const unexpected = [];
  page.context().on("request", request => {
    const url = new URL(request.url());
    if (url.protocol.startsWith("http") && (url.origin !== origin || request.method() !== "GET")) {
      unexpected.push(url.origin);
    }
  });
  const file = receipt();
  const apply = page.getByRole("button", { name: "Preencher com a leitura" });
  const field = name => page.locator(`#tx-form [name="${name}"]`);
  const saved = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem("controle-financeiro:state"))?.transactions ?? []);
  const initialDate = await field("date").inputValue();
  for (const camera of [true, false]) {
    const trigger = camera ? page.locator('[data-action="photo"]') :
      page.getByRole("button", { name: "Escolher imagem" });
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), trigger.click()]);
    assert.equal(await picker.element().getAttribute("capture"), camera ? "environment" : null);
    await picker.element().setInputFiles(file);
    const status = page.locator("#photo-entry [role=status]");
    await status.filter({ hasText: /Confira|Não foi possível|Nenhum dado/ }).waitFor({ timeout: 60000 });
    assert.match(await status.innerText(), /125,90/);
    assert.equal(await field("amount").inputValue(), "");
    await apply.click();
    assert.equal(await field("amount").inputValue(), "125,90");
    assert.equal(await field("date").inputValue(), "25/12/2026");
    assert.match(await field("description").inputValue(), /Mercado/i);
    assert.deepEqual(await saved(), []);
    if (camera) {
      await field("description").fill("Descrição manual");
      await page.getByRole("button", { name: "Remover foto" }).click();
      assert.equal(await field("description").inputValue(), "Descrição manual");
      assert.equal(await field("amount").inputValue(), "");
      assert.equal(await field("date").inputValue(), initialDate);
    }
  }
  await page.getByRole("button", { name: "Salvar lançamento" }).click();
  const entries = await saved();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].amountCents, 12590);
  assert.equal(entries[0].date, "2026-12-25");
  assert.equal(await page.locator("#photo-entry img").getAttribute("src"), null);
  assert.deepEqual(unexpected, []);
});
