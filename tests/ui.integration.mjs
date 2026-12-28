import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire, registerHooks } from "node:module";
import { createEmptyState } from "../src/services/storage.js";

const { JSDOM } = createRequire(import.meta.url)("jsdom");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const key = "controle-financeiro:state";
const byId = (id) => document.getElementById(id);
const content = (id) => byId(id).textContent.replace(/\s/g, "");
const change = (field, value) => {
  field.value = value;
  field.dispatchEvent(new window.Event("change", { bubbles: true }));
};

async function openApp(t, raw) {
  const { window } = new JSDOM(html, { url: "https://financeiro.test/" });
  t.after(() => window.close());
  Object.assign(globalThis, { window, document: window.document, Option: window.Option });
  if (raw !== undefined) window.localStorage.setItem(key, raw);
  window.confirm = () => true;
  // Cada página recebe um grafo de módulos próprio, como em uma recarga real.
  const session = crypto.randomUUID();
  const root = new URL("../src/", import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      if (result.url.startsWith(root)) result.url += "?session=" + session;
      return result;
    },
  });
  try {
    await import("../src/ui/app.js");
  } finally {
    hooks.deregister();
  }
  return window.localStorage;
}

function add(type, date, description, category, amount) {
  const form = byId("tx-form");
  const fields = form.elements;
  change(fields.type, type);
  fields.date.value = date;
  fields.description.value = description;
  fields.categoryId.value = category;
  fields.amount.value = amount;
  form.requestSubmit();
}

test("Cadastro, persistência, filtros, orçamento e exclusão", async (t) => {
  const storage = await openApp(t);
  change(byId("filter-month"), "2026-12");
  add("expense", "2026-12-02", "Mercado", "cat_food", "45,90");
  assert.equal(content("total-balance"), "-R$45,90");
  add("income", "2026-12-01", "Pagamento", "cat_salary", "100");
  add("expense", "2027-01-01", "Janeiro", "cat_food", "20");
  assert.equal(content("total-balance"), "R$54,10");
  assert.match(content("tx-status"), /ocultam/);
  assert.equal(document.querySelector(".tx-description").textContent, "Mercado");
  const saved = storage.getItem(key);
  add("expense", "2026-12-02", "Zero", "cat_food", "0");
  assert.ok(content("tx-error"));
  assert.equal(storage.getItem(key), saved);
  change(byId("filter-type"), "income");
  assert.equal(content("total-balance"), "R$100,00");
  const limit = (name) => document.querySelector(`.budget-form input[aria-label$="${name}"]`);
  const edit = (name, value) => {
    const input = limit(name);
    input.value = value;
    input.dispatchEvent(new window.Event("input"));
    return input.form;
  };
  edit("Transporte", "25");
  edit("Alimentação", "50").requestSubmit();
  assert.equal(document.activeElement, limit("Alimentação"));
  assert.equal(limit("Transporte").value, "25");
  assert.match(content("budgets"), /RestamR\$4,10/);
  edit("Alimentação", "-1").requestSubmit();
  assert.ok(content("budget-error"));
  edit("Alimentação", "0").requestSubmit();
  assert.match(content("budgets"), /ExcessodeR\$45,90/);
  assert.equal(document.querySelector("progress").value, 1);
  edit("Alimentação", "").requestSubmit();
  assert.equal(document.querySelector("progress"), null);
  edit("Alimentação", "50").requestSubmit();
  const restored = await openApp(t, storage.getItem(key));
  change(byId("filter-month"), "2027-01");
  assert.equal(limit("Alimentação").value, "");
  assert.equal(content("total-balance"), "-R$20,00");
  change(byId("filter-month"), "2026-12");
  change(byId("filter-type"), "expense");
  change(byId("filter-category"), "cat_food");
  assert.equal(limit("Alimentação").value, "50,00");
  assert.equal(content("total-balance"), "-R$45,90");
  window.confirm = () => false;
  document.querySelector(".tx-delete").click();
  assert.equal(JSON.parse(restored.getItem(key)).transactions.length, 3);
  window.confirm = () => true;
  document.querySelector(".tx-delete").click();
  assert.equal(content("total-balance"), "R$0,00");
  assert.equal(JSON.parse(restored.getItem(key)).transactions.length, 2);
});

test("Falha de armazenamento preserva o histórico e o saldo", async (t) => {
  const storage = await openApp(t);
  change(byId("filter-month"), "2026-12");
  add("income", "2026-12-01", "Pagamento", "cat_salary", "100");
  const before = storage.getItem(key);
  t.mock.method(window.Storage.prototype, "setItem", () => { throw new Error("Quota"); });
  add("expense", "2026-12-02", "Mercado", "cat_food", "45,90");
  assert.ok(content("tx-error"));
  document.querySelector(".tx-delete").click();
  assert.ok(content("history-error"));
  assert.equal(storage.getItem(key), before);
  assert.equal(content("total-balance"), "R$100,00");
});

const mockCsv = await readFile(new URL("../data/mock-transacoes.csv", import.meta.url), "utf8");

async function previewCsv(csv = mockCsv) {
  const input = byId("csv-file");
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File([csv], "mock-transacoes.csv", { type: "text/csv" })],
  });
  input.dispatchEvent(new window.Event("change"));
  await new Promise((resolve) => setImmediate(resolve));
}

test("CSV exige confirmação, permite cancelar e não seleciona repetições", async (t) => {
  const storage = await openApp(t);
  change(byId("filter-month"), "2026-12");
  await previewCsv();
  assert.equal(byId("csv-preview").hidden, false);
  assert.equal(document.querySelectorAll(".csv-row").length, 6);
  assert.equal(storage.getItem(key), null);
  byId("csv-cancel").click();
  assert.equal(byId("csv-preview").hidden, true);
  assert.equal(storage.getItem(key), null);
  await previewCsv();
  byId("csv-confirm").click();
  const saved = storage.getItem(key);
  assert.equal(JSON.parse(saved).transactions.length, 6);
  assert.equal(content("total-balance"), "R$3.979,70");
  await previewCsv();
  assert.equal(document.querySelectorAll(".csv-row input:checked").length, 0);
  byId("csv-confirm").click();
  assert.equal(storage.getItem(key), saved);
});

test("CSV preserva seleção e categorias ao trocar a conta de destino", async (t) => {
  const state = createEmptyState();
  state.accounts.push({ id: "segunda", name: "Segunda conta", currency: "BRL" });
  const storage = await openApp(t, JSON.stringify(state));
  await previewCsv();
  document.querySelector(".csv-row:last-child input").click();
  change(document.querySelector(".csv-row select"), "cat_extra");
  change(byId("csv-account"), "segunda");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(document.querySelectorAll(".csv-row input:checked").length, 5);
  assert.equal(document.querySelector(".csv-row select").value, "cat_extra");
  byId("csv-confirm").click();
  const { transactions } = JSON.parse(storage.getItem(key));
  assert.equal(transactions.length, 5);
  assert.ok(transactions.every((tx) => tx.accountId === "segunda"));
  assert.equal(transactions[0].categoryId, "cat_extra");
  change(byId("filter-month"), "2026-12");
  assert.equal(content("total-balance"), "R$3.179,70");
  await previewCsv();
  assert.equal(document.querySelectorAll(".csv-row input:checked").length, 1);
});

test("CSV separa rejeições, exige categoria e grava só as linhas válidas", async (t) => {
  const storage = await openApp(t);
  const [header, salary, rent] = mockCsv.trim().split(/\r?\n/);
  await previewCsv([header, salary.replace(";Salario;", ";;"), rent.replace("-1800,00", "0")].join("\n"));
  assert.match(document.querySelector(".csv-rejected").textContent, /Linha 3/);
  assert.ok(byId("csv-confirm").disabled);
  change(document.querySelector(".csv-row select"), "cat_salary");
  byId("csv-confirm").click();
  const { transactions } = JSON.parse(storage.getItem(key));
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0].amountCents, 550000);
});

test("CSV não sobrescreve alterações de outra aba durante a revisão", async (t) => {
  const storage = await openApp(t);
  await previewCsv();
  const other = JSON.stringify(createEmptyState());
  storage.setItem(key, other);
  byId("csv-confirm").click();
  assert.match(content("csv-error"), /outraaba/i);
  assert.equal(storage.getItem(key), other);
});

test("CSV não grava uma prévia anterior a um lançamento manual", async (t) => {
  const storage = await openApp(t);
  await previewCsv();
  add("income", "2026-12-01", "Salario Empresa Exemplo", "cat_salary", "5500,00");
  const before = storage.getItem(key);
  assert.equal(JSON.parse(before).transactions.length, 1);
  byId("csv-confirm").click();
  assert.ok(byId("csv-confirm").disabled);
  assert.equal(storage.getItem(key), before);
});

test("CSV ignora o resultado de uma leitura substituída por outro arquivo", async (t) => {
  const storage = await openApp(t);
  const slow = Promise.withResolvers();
  const input = byId("csv-file");
  Object.defineProperty(input, "files", {
    configurable: true, value: [{ text: () => slow.promise }],
  });
  input.dispatchEvent(new window.Event("change"));
  await previewCsv(mockCsv.split(/\r?\n/).slice(0, 2).join("\n"));
  slow.resolve(mockCsv);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(document.querySelectorAll(".csv-row").length, 1);
  assert.equal(storage.getItem(key), null);
  byId("csv-confirm").click();
  assert.equal(JSON.parse(storage.getItem(key)).transactions.length, 1);
});

test("CSV mantém a prévia e o saldo se a gravação falhar", async (t) => {
  const storage = await openApp(t);
  await previewCsv();
  t.mock.method(window.Storage.prototype, "setItem", () => { throw new Error("Quota"); });
  byId("csv-confirm").click();
  assert.ok(content("csv-error"));
  assert.equal(storage.getItem(key), null);
  assert.equal(byId("csv-preview").hidden, false);
  assert.equal(content("total-balance"), "R$0,00");
});

test("Ao reabrir, o app registra o mês vencido apenas uma vez e exporta só o resumo", async (t) => {
  const today = new Date();
  const month = (offset) => {
    const d = new Date(today.getFullYear(), today.getMonth() + offset, 1);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  };
  const state = createEmptyState();
  state.recurring = [{
    id: "mensal", accountId: "acc_main", categoryId: "cat_housing", type: "expense",
    description: "Aluguel", date: month(-1) + "-01", through: month(-1), amountCents: 180000,
  }];
  const storage = await openApp(t, JSON.stringify(state));
  const saved = storage.getItem(key);
  assert.equal(JSON.parse(saved).transactions.length, 1);
  assert.equal(JSON.parse(saved).recurring[0].through, month(0));
  const reopened = await openApp(t, saved);
  assert.equal(reopened.getItem(key), saved);
  let summary;
  t.mock.method(URL, "createObjectURL", (blob) => {
    summary = blob;
    return "blob:resumo";
  });
  t.mock.method(window.HTMLAnchorElement.prototype, "click", () => {});
  byId("widget-export").click();
  const payload = JSON.parse(await summary.text());
  assert.deepEqual(Object.keys(payload).sort(),
    ["appUrl", "balanceCents", "kind", "month", "schemaVersion", "updatedAt"]);
  assert.equal(payload.kind, "finance-widget");
  assert.equal(payload.balanceCents, -180000);
  assert.equal(payload.month, month(0));
});

test("Trocar foto descarta o valor anterior e mantém descrição editada", async t => {
  const storage = await openApp(t);
  const picker = byId("photo-file");
  const fields = byId("tx-form").elements;
  const texts = ["Mercado\nTOTAL R$ 45,90", "Data 25/12/2026"];
  window.Tesseract = {
    createWorker: async () => ({
      recognize: async () => ({ data: { text: texts.shift() } }),
      terminate: async () => {},
    }),
  };
  const choose = async () => {
    Object.defineProperty(picker, "files", {
      configurable: true, value: [new File(["mock"], "foto.jpg", { type: "image/jpeg" })],
    });
    picker.dispatchEvent(new window.Event("change"));
    document.querySelector('script[src*="tesseract.min.js"]')?.dispatchEvent(new window.Event("load"));
    await new Promise(resolve => setImmediate(resolve));
    const apply = document.querySelector("#photo-entry div button");
    assert.equal(apply.hidden, false);
    apply.click();
  };
  await choose();
  assert.equal(fields.amount.value, "45,90");
  fields.description.value = "Descrição editada";
  fields.description.dispatchEvent(new window.Event("input", { bubbles: true }));
  await choose();
  assert.equal(fields.amount.value, "");
  assert.equal(fields.description.value, "Descrição editada");
  assert.equal(fields.date.value, "25/12/2026");
  assert.equal(storage.getItem(key), null);
});

test("Virada do dia com aba aberta processa recorrências no cadastro avulso", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 1, 27, 12).getTime() });
  const state = createEmptyState();
  state.recurring = [{
    id: "mensal", accountId: "acc_main", categoryId: "cat_housing", type: "expense",
    description: "Aluguel", date: "2026-01-31", through: "2026-01", amountCents: 180000,
  }];
  const storage = await openApp(t, JSON.stringify(state));
  t.mock.timers.tick(86400000);
  add("income", "28/02/2026", "Pagamento", "cat_salary", "100");
  const saved = JSON.parse(storage.getItem(key));
  assert.equal(saved.transactions.length, 2);
  assert.equal(saved.recurring[0].through, "2026-02");
});

test("Painel compacto mascara o saldo e detecta alteração em outra aba", async t => {
  const storage = await openApp(t);
  document.querySelector("#widget-setup a").click();
  const balance = document.querySelector("#widget-panel strong");
  assert.match(balance.textContent, /••••/);
  byId("widget-toggle").click();
  assert.match(balance.textContent, /0,00/);
  storage.setItem(key, JSON.stringify(createEmptyState()));
  window.dispatchEvent(new window.StorageEvent("storage", { key }));
  assert.match(balance.textContent, /Recarregue/);
});

test("Leitura inválida bloqueia a edição", async (t) => {
  const storage = await openApp(t, "{");
  assert.equal(document.querySelector("#tx-form fieldset").disabled, true);
  assert.ok(content("tx-error"));
  assert.equal(storage.getItem(key), "{");
});

test("Backup completo, cancelamento, rejeição e restauração de um catálogo só de entradas", async (t) => {
  const storage = await openApp(t);
  add("income", "2026-12-01", "Pagamento", "cat_salary", "100");
  change(byId("filter-month"), "2027-01");
  let backup;
  t.mock.method(URL, "createObjectURL", (blob) => {
    backup = blob;
    return "blob:teste";
  });
  t.mock.method(window.HTMLAnchorElement.prototype, "click", () => {});
  byId("export-json").click();
  const data = JSON.parse(await backup.text());
  assert.equal(data.transactions.length, 1);
  const file = byId("import-json");
  async function restore(payload) {
    Object.defineProperty(file, "files", {
      configurable: true, value: [{ text: async () => JSON.stringify(payload) }],
    });
    file.dispatchEvent(new window.Event("change"));
    await new Promise((resolve) => setImmediate(resolve));
  }
  const before = storage.getItem(key);
  await restore({ ...data, transactions: [...data.transactions, ...data.transactions] });
  assert.ok(content("backup-error"));
  assert.equal(storage.getItem(key), before);
  data.categories = data.categories.filter((item) => item.kind === "income");
  window.confirm = () => false;
  await restore(data);
  assert.equal(storage.getItem(key), before);
  window.confirm = () => true;
  await restore(data);
  assert.deepEqual(JSON.parse(storage.getItem(key)), data);
  assert.equal(byId("tx-form").elements.type.value, "income");
  assert.equal(document.querySelector(".budget-form"), null);
  change(byId("filter-month"), "2026-12");
  assert.equal(content("total-balance"), "R$100,00");
});

function buttonNamed(selector, label) {
  const button = [...document.querySelectorAll(selector)].find(node => node.textContent.trim() === label);
  assert.ok(button, `Botão ausente: ${label}`);
  return button;
}

test("Atalhos abrem a aba de cadastro e mantêm a categoria ao retomar o mesmo tipo", async (t) => {
  await openApp(t);
  const fields = byId("tx-form").elements;
  const activate = action => document.querySelector(`[data-action="${action}"]`).click();
  activate("expense");
  assert.equal(window.location.hash, "#entry");
  assert.equal(document.querySelector('[data-panel="home"]').hidden, true);
  assert.equal(document.querySelector('[data-panel="entry"]').hidden, false);
  assert.equal(document.querySelector('[aria-current="page"]').dataset.tab, "entry");
  buttonNamed("#quick-entry button", "Mercado").click();
  assert.equal(fields.description.value, "Mercado");
  assert.equal(fields.categoryId.value, "cat_food");
  assert.equal(document.activeElement, fields.amount);
  document.querySelector('[data-tab="home"]').click();
  activate("expense");
  assert.equal(fields.categoryId.value, "cat_food");
  document.querySelector('[data-tab="home"]').click();
  activate("income");
  buttonNamed("#quick-entry button", "Salário").click();
  assert.equal(fields.type.value, "income");
  assert.equal(fields.description.value, "Salário");
  assert.equal(fields.categoryId.value, "cat_salary");
  assert.doesNotMatch(byId("quick-entry").textContent, /Mercado/);
});

test("Data digitada, calendário e atalhos usam a mesma data civil", async (t) => {
  const storage = await openApp(t);
  document.querySelector('[data-action="expense"]').click();
  const form = byId("tx-form");
  const { date, amount } = form.elements;
  const calendar = document.querySelector(".date-picker input");
  const today = date.value;
  buttonNamed(".date-actions button", "Ontem").click();
  assert.notEqual(date.value, today);
  buttonNamed(".date-actions button", "Hoje").click();
  assert.equal(date.value, today);
  buttonNamed("#quick-entry button", "Mercado").click();
  amount.value = "25,50";
  date.value = "31042026";
  date.dispatchEvent(new window.Event("input", { bubbles: true }));
  assert.equal(date.value, "31/04/2026");
  assert.equal(calendar.value, "");
  form.requestSubmit();
  assert.ok(content("tx-error"));
  assert.equal(storage.getItem(key), null);
  change(calendar, "2024-02-29");
  assert.equal(date.value, "29/02/2024");
  form.requestSubmit();
  assert.equal(JSON.parse(storage.getItem(key)).transactions[0].date, "2024-02-29");
});

test("Gráficos detalham meses e categorias sem modificar o filtro ativo", async (t) => {
  await openApp(t);
  change(byId("filter-month"), "2027-01");
  add("income", "2026-12-01", "Salário", "cat_salary", "200");
  add("expense", "2027-01-05", "Mercado", "cat_food", "75");
  add("expense", "2027-01-06", "Ônibus", "cat_transport", "25");
  const months = document.querySelectorAll(".chart-month");
  assert.equal(months.length, 6);
  months[4].click();
  assert.equal(months[4].getAttribute("aria-pressed"), "true");
  assert.match(document.querySelector(".chart-detail").textContent, /Dez 2026.*200,00/);
  assert.equal(byId("filter-month").value, "2027-01");
  const food = document.querySelector('.chart-key[aria-label^="Alimentação"]');
  food.click();
  assert.equal(document.querySelector(".chart-ring strong").textContent, "75%");
  food.click();
  assert.equal(document.querySelector(".chart-ring strong").textContent, "100%");
  change(byId("filter-type"), "income");
  assert.ok(document.querySelector(".chart-categories .chart-empty"));
  assert.equal(document.querySelectorAll(".chart-key").length, 0);
});

test("Pular e encerrar a recorrência respeitam a confirmação e preservam o histórico", async (t) => {
  const storage = await openApp(t);
  document.querySelector('[data-action="expense"]').click();
  byId("tx-form").elements.monthly.checked = true;
  add("expense", "31/01/2099", "Aluguel", "cat_housing", "900");
  const stored = () => JSON.parse(storage.getItem(key));
  const initial = stored();
  const action = name => buttonNamed("#recurrences button", name).click();
  assert.match(byId("recurrences").textContent, /28\/02\/2099/);
  window.confirm = () => false;
  action("Pular mês");
  action("Encerrar");
  assert.deepEqual(stored(), initial);
  window.confirm = () => true;
  action("Pular mês");
  assert.equal(stored().recurring[0].through, "2099-02");
  assert.match(byId("recurrences").textContent, /31\/03\/2099/);
  action("Encerrar");
  assert.deepEqual(stored().recurring, []);
  assert.deepEqual(stored().transactions, initial.transactions);
  assert.equal(byId("recurrences").childElementCount, 0);
});
