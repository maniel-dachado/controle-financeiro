import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { JSDOM } from "jsdom";

const ios = await readFile(new URL("../mobile/ios/ControleFinanceiro.js", import.meta.url), "utf8");
const summary = {
  kind: "finance-widget", schemaVersion: 1, month: "2026-12",
  balanceCents: -125090, updatedAt: "2026-12-21T14:00:00.000Z", appUrl: "https://financeiro.test/",
};

// Executa o script do widget sobre uma cópia fictícia, sem acessar o aparelho.
async function render(data, parameter) {
  const lines = [];
  let result;
  const files = {
    joinPath: () => "resumo", documentsDirectory: () => "", fileExists: () => true,
    readString: () => JSON.stringify(data),
  };
  await runInNewContext("(async () => {\n" + ios + "\n})()", {
    config: { runsInWidget: true }, args: { widgetParameter: parameter },
    FileManager: { local: () => files },
    ListWidget: class {
      setPadding() {}
      addSpacer() {}
      addText(text) { lines.push(text); return {}; }
    },
    Script: { setWidget(widget) { result = widget; }, complete() {} },
    Font: { boldSystemFont() {}, mediumSystemFont() {}, systemFont() {} },
    Color: class {},
  });
  return { text: lines.join(" "), url: result.url };
}

test("Scriptable oculta saldo por padrão e preserva os centavos ao exibir", async () => {
  const hidden = await render(summary);
  assert.match(hidden.text, /••••/);
  assert.doesNotMatch(hidden.text, /1\.250/);
  assert.equal(hidden.url, "https://financeiro.test/?widget=1");
  const shown = await render(summary, "mostrar");
  assert.ok(shown.text.includes("−R$ 1.250,90"));
  assert.match(shown.text, /dez 2026/);
});

test("Scriptable rejeita data impossível, centavos em texto e links não HTTPS", async () => {
  for (const change of [{ updatedAt: "2026-02-31T10:00:00Z" }, { balanceCents: "125" }]) {
    assert.match((await render({ ...summary, ...change })).text, /Sem resumo/);
  }
  assert.equal((await render({ ...summary, appUrl: "http://financeiro.test/" })).url, undefined);
});

test("Android referencia layouts, textos, IDs e metadados declarados no projeto", async () => {
  const root = new URL("../mobile/android/app/src/main/", import.meta.url);
  const read = file => readFile(new URL(file, root), "utf8");
  const files = ["AndroidManifest.xml", "res/xml/widget_info.xml", "res/xml/no_transfer.xml",
    "res/layout/balance.xml", "res/layout/main.xml", "res/values/strings.xml",
    "res/drawable/card.xml", "res/drawable/icon.xml"];
  const resources = new Set();
  const refs = [];
  for (const file of files) {
    const text = await read(file);
    const xml = new JSDOM(text, { contentType: "application/xml" });
    if (file.startsWith("res/")) resources.add(file.slice(4, -4));
    for (const entry of xml.window.document.querySelectorAll("string[name]")) {
      resources.add("string/" + entry.getAttribute("name"));
    }
    for (const [, id] of text.matchAll(/@\+id\/(\w+)/g)) resources.add("id/" + id);
    for (const [, ref] of text.matchAll(/@(\w+\/\w+)/g)) refs.push(ref);
    xml.window.close();
  }
  for (const name of ["MainActivity", "BalanceWidget", "Snapshot"]) {
    const java = await read("java/br/app/saldomensal/" + name + ".java");
    for (const [, kind, id] of java.matchAll(/\bR\.(\w+)\.(\w+)/g)) refs.push(kind + "/" + id);
  }
  for (const ref of refs) assert.ok(resources.has(ref), ref);
});
