import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createCanvas } from "@napi-rs/canvas";
import { createWorker } from "tesseract.js";
import { receiptSuggestion } from "../src/domain/receipt.js";

test("OCR local em português lê valor e data de comprovante sintético", async t => {
  const canvas = createCanvas(800, 280);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 800, 280);
  ctx.fillStyle = "black";
  ctx.font = "44px Arial, sans-serif";
  ctx.fillText("Mercado Ficticio", 35, 70);
  ctx.fillText("Data 25/12/2026", 35, 145);
  ctx.fillText("TOTAL PAGO R$ 125,90", 35, 220);
  const worker = await createWorker("por", 1, {
    langPath: fileURLToPath(new URL("../node_modules/@tesseract.js-data/por/4.0.0_best_int", import.meta.url)),
    cacheMethod: "none",
  });
  t.after(() => worker.terminate());
  const result = await worker.recognize(canvas.toBuffer("image/png"));
  const fields = receiptSuggestion(result.data.text);
  assert.equal(fields.amount, "125,90");
  assert.equal(fields.date, "25/12/2026");
});
