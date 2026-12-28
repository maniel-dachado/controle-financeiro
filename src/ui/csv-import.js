import { prepareImport, buildTransactions } from "../domain/csv-import.js";
import { formatCents } from "../domain/money.js";
import { parseStatementCsv } from "../services/csv-parser.js";
import { StorageConflictError } from "../services/storage.js";

/**
 * @typedef {import("../domain/types.js").AppState} AppState
 * @typedef {{state: AppState, controls?: ReturnType<typeof renderRow>[], counts?: string}} Preview
 */

/** @param {string} tag @param {string} className */
function element(tag, className, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/**
 * @param {import("../domain/csv-import.js").ImportRow} row
 * @param {AppState["categories"]} categories
 * @param {DocumentFragment} container
 */
function renderRow(row, categories, container) {
  const item = element("div", "csv-row");
  const choice = element("label", "csv-choice");
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = !row.duplicate;
  choice.append(checkbox, `Linha ${row.line} · ${row.description}`);
  const date = row.date.split("-").reverse().join("/");
  const kind = row.type === "expense" ? "Saída" : "Entrada";
  const details = element("span", "csv-details", `${date} · ${kind} ${formatCents(row.amountCents)}`);
  details.id = `csv-details-${row.line}`;
  checkbox.setAttribute("aria-describedby", details.id);
  const label = element("label", "csv-category", "Categoria");
  const select = document.createElement("select");
  select.setAttribute("aria-label", `Categoria da linha ${row.line}`);
  select.add(new Option("Selecione", ""));
  for (const category of categories) {
    if (category.kind === row.type) select.add(new Option(category.name, category.id));
  }
  select.value = row.categoryId;
  label.append(select);
  item.append(choice, details, label);
  const notes = [];
  if (row.duplicate) notes.push("Possível duplicata. Marque apenas se for outro lançamento.");
  if (row.fallback) notes.push("Sugerimos Renda Extra para entradas classificadas como Outros.");
  if (select.length === 1) notes.push("Não há categoria compatível. Desmarque esta linha para continuar.");
  else if (!row.categoryId && row.category) notes.push(`Confira a categoria “${row.category}”.`);
  if (notes.length) {
    const note = element("span", "csv-note", notes.join(" "));
    note.id = `csv-note-${row.line}`;
    checkbox.setAttribute("aria-describedby", `${details.id} ${note.id}`);
    select.setAttribute("aria-describedby", note.id);
    item.append(note);
  }
  container.append(item);
  return { row, checkbox, select };
}

/**
 * @param {() => AppState} getState
 * @param {(entries: AppState["transactions"]) => number} onImport
 */
export function setupCsvImport(getState, onImport) {
  const account = /** @type {HTMLSelectElement} */ (document.getElementById("csv-account"));
  const fileInput = /** @type {HTMLInputElement} */ (document.getElementById("csv-file"));
  const preview = /** @type {HTMLElement} */ (document.getElementById("csv-preview"));
  const summary = /** @type {HTMLElement} */ (document.getElementById("csv-summary"));
  const rows = /** @type {HTMLElement} */ (document.getElementById("csv-rows"));
  const confirm = /** @type {HTMLButtonElement} */ (document.getElementById("csv-confirm"));
  const error = /** @type {HTMLElement} */ (document.getElementById("csv-error"));
  const status = /** @type {HTMLElement} */ (document.getElementById("csv-status"));
  /** @type {Preview | undefined} */
  let pending;

  function clearPreview() {
    pending = undefined;
    preview.hidden = true;
    confirm.disabled = true;
    rows.replaceChildren();
    error.textContent = status.textContent = summary.textContent = "";
  }

  function resetCsv() {
    clearPreview();
    fileInput.value = "";
    account.replaceChildren(...getState().accounts.map((item) => new Option(item.name, item.id)));
  }

  function updateSelection() {
    if (!pending?.controls) return [];
    if (pending.state !== getState()) {
      fileInput.value = "";
      confirm.disabled = true;
      status.textContent = "";
      error.textContent = "Os dados mudaram. Selecione o arquivo novamente para revisar as duplicatas.";
      return [];
    }
    const selected = pending.controls.filter(({ checkbox }) => checkbox.checked);
    const missing = selected.filter(({ select }) => !select.value);
    summary.textContent = `${pending.counts} Selecionadas: ${selected.length}. Sem categoria: ${missing.length}.`;
    if (missing.length) summary.textContent += " Escolha uma categoria para cada linha marcada.";
    confirm.disabled = !selected.length || missing.length > 0;
    return selected;
  }

  async function readFile() {
    clearPreview();
    const file = fileInput.files?.[0];
    if (!file) return;
    /** @type {Preview} */
    const request = { state: getState() };
    pending = request;
    status.textContent = "Lendo arquivo…";
    let text;
    try {
      text = await file.text();
    } catch {
      if (pending !== request) return;
      clearPreview();
      fileInput.value = "";
      error.textContent = "Não foi possível ler o arquivo.";
      return;
    }
    // Um novo arquivo ou uma restauração invalida a leitura anterior.
    if (pending !== request) return;
    status.textContent = "";
    if (request.state !== getState()) {
      clearPreview();
      fileInput.value = "";
      error.textContent = "Os dados mudaram durante a leitura. Selecione o arquivo novamente.";
      return;
    }
    try {
      const parsed = parseStatementCsv(text);
      if (!parsed.validRows.length && !parsed.rejectedRows.length) {
        throw new Error("O arquivo contém apenas o cabeçalho. Escolha um CSV com lançamentos.");
      }
      const result = prepareImport(parsed, request.state, account.value);
      const fragment = document.createDocumentFragment();
      request.controls = result.rows.map((row) => renderRow(row, request.state.categories, fragment));
      for (const { line, reason } of result.rejectedRows) {
        fragment.append(element("p", "csv-rejected", `Linha ${line} rejeitada. ${reason}`));
      }
      const duplicates = result.rows.filter((row) => row.duplicate).length;
      request.counts = `Válidas: ${result.rows.length}. Possíveis duplicatas: ${duplicates}. Rejeitadas: ${result.rejectedRows.length}.`;
      rows.replaceChildren(fragment);
      updateSelection();
      preview.hidden = false;
      status.textContent = "Prévia pronta. Revise a seleção antes de importar.";
    } catch (cause) {
      clearPreview();
      fileInput.value = "";
      error.textContent = cause instanceof Error ? cause.message : "Não foi possível preparar a prévia.";
    }
  }

  fileInput.addEventListener("change", readFile);
  // A detecção de duplicatas abrange todas as contas. A troca de destino
  // preserva as escolhas e a confirmação usa a conta selecionada naquele instante.
  account.addEventListener("change", () => {
    if (pending?.controls) updateSelection();
  });
  rows.addEventListener("change", updateSelection);
  document.getElementById("csv-cancel")?.addEventListener("click", () => {
    clearPreview();
    fileInput.value = "";
    status.textContent = "Importação cancelada.";
    fileInput.focus();
  });
  confirm.addEventListener("click", () => {
    if (!pending?.controls) return;
    error.textContent = status.textContent = "";
    const selected = updateSelection();
    if (confirm.disabled) return;
    try {
      const entries = buildTransactions(
        selected.map(({ row, select }) => ({ ...row, categoryId: select.value })),
        pending.state, account.value,
        () => ({ id: crypto.randomUUID(), createdAt: new Date().toISOString() })
      );
      const visible = onImport(entries);
      clearPreview();
      fileInput.value = "";
      status.textContent = `Lançamentos importados: ${entries.length}. Visíveis com os filtros atuais: ${visible}.`;
      fileInput.focus();
    } catch (cause) {
      error.textContent = cause instanceof StorageConflictError
        ? cause.message
        : "Não foi possível importar. Confira os valores e o armazenamento do navegador.";
    }
  });
  resetCsv();
  return resetCsv;
}
