import { parseNote, calendarDays, budgetAfter } from "../domain/notebook.js";
import { formatCents, formatCentsForInput } from "../domain/money.js";
import { formatDateBr } from "../domain/dates.js";
import { showTab } from "./navigation.js";

/** @typedef {import("../domain/contracts.js").AppState} AppState */
/** @typedef {import("../domain/contracts.js").Transaction} Transaction */

/** @param {string} id */
function node(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error("Elemento ausente " + id);
  return element;
}

/**
 * @param {() => AppState} getState
 * @param {() => string} today
 * @param {(tx: Omit<Transaction,"id"|"createdAt">) => string} save
 */
export function setupNote(getState, today, save) {
  const line = /** @type {HTMLInputElement} */ (node("jot-line"));
  const date = /** @type {HTMLInputElement} */ (node("jot-date"));
  const category = /** @type {HTMLSelectElement} */ (node("jot-category"));
  const account = /** @type {HTMLSelectElement} */ (node("jot-account"));
  const preview = node("jot-preview");
  const notice = node("jot-notice");
  const submit = node("jot-save");
  const impact = node("jot-budget");
  /** @type {AppState | null} */
  let reviewed = null;
  function showImpact() {
    const note = parseNote(line.value, getState());
    const left = note?.type === "expense"
      ? budgetAfter(getState(), date.value, category.value, note.amountCents) : null;
    impact.textContent = left === null ? "" : left < 0
      ? "Este gasto ultrapassa o limite mensal em " + formatCents(Math.abs(left)) + "."
      : "Depois deste gasto, restam " + formatCents(left) + " no limite mensal da categoria.";
    impact.classList.toggle("expense", left !== null && left < 0);
  }
  date.addEventListener("change", showImpact);
  category.addEventListener("change", showImpact);
  function reset() {
    reviewed = null;
    preview.hidden = true;
    date.disabled = true;
    notice.textContent = "";
    submit.textContent = "Conferir";
  }
  line.addEventListener("input", reset);
  node("first-income").onclick = () => {
    const income = /** @type {HTMLButtonElement | null} */ (document.querySelector('button[data-action="income"]'));
    income?.click();
  };
  for (const [id, target] of [["first-import", "csv-title"], ["first-backup", "backup-title"]]) {
    node(id).onclick = () => {
      showTab("more");
      const jump = /** @type {HTMLButtonElement | null} */ (document.querySelector(`[data-section="${target}"]`));
      jump?.click();
    };
  }
  node("jot-form").addEventListener("submit", event => {
    event.preventDefault();
    const state = getState();
    const note = parseNote(line.value, state);
    if (!note) {
      notice.textContent = "Escreva o nome seguido do valor, como Padaria 18,50 ou + Salário 3200.";
      return;
    }
    const categories = state.categories.filter(c => c.kind === note.type);
    if (!categories.length || !state.accounts.length) {
      notice.textContent = "Cadastre uma conta e uma categoria para esse tipo de lançamento.";
      return;
    }
    if (preview.hidden || reviewed !== state) {
      if (reviewed && reviewed !== state) notice.textContent = "Os dados mudaram. Confira novamente.";
      reviewed = state;
      category.replaceChildren(...categories.map(c => new Option(c.name, c.id)));
      if (categories.some(c => c.id === note.categoryId)) category.value = note.categoryId;
      account.replaceChildren(...state.accounts.map(c => new Option(c.name, c.id)));
      date.disabled = false;
      date.value = today();
      preview.hidden = false;
      node("jot-amount").textContent = (note.type === "income" ? "Entrada de " : "Saída de ") + formatCents(note.amountCents);
      submit.textContent = "Salvar em conta";
      showImpact();
      category.focus();
      return;
    }
    if (!categories.some(c => c.id === category.value) || !state.accounts.some(c => c.id === account.value)) {
      reset();
      notice.textContent = "Os dados mudaram. Confira novamente.";
      return;
    }
    const message = save({ ...note, paymentMethod: "account", accountId: account.value, categoryId: category.value, date: date.value });
    if (message) {
      line.value = "";
      reset();
      line.focus();
      notice.textContent = message;
    }
  });
  const calendar = node("calendar");
  const toggle = node("calendar-toggle");
  toggle.addEventListener("click", () => {
    calendar.hidden = !calendar.hidden;
    toggle.setAttribute("aria-expanded", String(!calendar.hidden));
  });
  const discreet = node("discreet");
  discreet.addEventListener("click", () => {
    const hidden = discreet.getAttribute("aria-pressed") !== "true";
    discreet.setAttribute("aria-pressed", String(hidden));
    discreet.setAttribute("aria-label", hidden ? "Mostrar valores no início" : "Ocultar valores no início");
    document.querySelector('[data-panel="home"]')?.classList.toggle("discreet", hidden);
  });
  node("agenda-history").addEventListener("click", () => showTab("history"));
  /** @param {Transaction} tx */
  return function repeat(tx) {
    if (line.value.trim() && !window.confirm("Substituir a anotação em andamento por este lançamento?")) return;
    reset();
    showTab("home");
    const draft = (tx.type === "income" ? "+ " : "") + tx.description + " " + formatCentsForInput(tx.amountCents);
    line.value = draft;
    const parsed = parseNote(draft, getState());
    if (!parsed || parsed.type !== tx.type || parsed.description !== tx.description || parsed.amountCents !== tx.amountCents) {
      notice.textContent = "Ajuste a descrição para conferir o valor.";
      line.focus();
      return;
    }
    const form = /** @type {HTMLFormElement} */ (node("jot-form"));
    form.requestSubmit();
    if (preview.hidden) return;
    category.value = tx.categoryId;
    account.value = tx.accountId;
    showImpact();
    notice.textContent = "Confira os dados antes de repetir. O registro original será mantido.";
    line.focus();
  };
}

/**
 * @param {Transaction[]} rows
 * @param {string} month
 * @param {string} today
 * @param {(id:string)=>void} edit
 */
export function renderAgenda(rows, month, today, edit) {
  const sorted = rows.slice().sort((a,b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const grid = node("agenda-grid");
  const list = node("agenda-items");
  const clear = node("agenda-clear");
  const title = node("agenda-title");
  const buttons = new Map();
  /** @param {string} date */
  function select(date) {
    for (const [key, button] of buttons) button.setAttribute("aria-pressed", String(key === date));
    clear.hidden = !date;
    title.textContent = date ? formatDateBr(date) : "Movimentações";
    const visible = date ? sorted.filter(tx => tx.date === date) : sorted.slice(0, 5);
    list.replaceChildren();
    if (!visible.length) {
      const empty = document.createElement("li");
      empty.textContent = date ? "Nenhum movimento neste dia com os filtros atuais." : "Anote uma entrada ou saída para começar seu calendário.";
      list.append(empty);
    }
    for (const tx of visible) {
      const item = document.createElement("li");
      const row = document.createElement("button");
      row.type = "button";
      const name = document.createElement("span");
      name.textContent = tx.description;
      const value = document.createElement("b");
      value.className = tx.type;
      value.textContent = (tx.type === "income" ? "+ " : "− ") + formatCents(tx.amountCents);
      const stamp = document.createElement("small");
      stamp.textContent = formatDateBr(tx.date).slice(0,5);
      row.append(stamp, name, value);
      if ("settlement" in tx && tx.settlement) {
        row.disabled = true;
        name.append(" · Conciliado");
      } else {
        row.title = "Editar lançamento";
        row.onclick = () => edit(tx.id);
      }
      item.append(row);
      list.append(item);
    }
  }
  grid.replaceChildren();
  for (const label of ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"]) {
    const head = document.createElement("small");
    head.textContent = label;
    grid.append(head);
  }
  for (const day of calendarDays(month, rows)) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = String(Number(day.date.slice(-2)));
    button.style.gridColumn = String(day.weekday + 1);
    button.setAttribute("aria-label", formatDateBr(day.date) + " · " + day.count + " movimentos");
    if (day.date === today) button.setAttribute("aria-current", "date");
    if (day.income) button.classList.add("has-income");
    if (day.expense) button.classList.add("has-expense");
    button.onclick = () => select(button.getAttribute("aria-pressed") === "true" ? "" : day.date);
    grid.append(button);
    buttons.set(day.date, button);
  }
  clear.onclick = () => select("");
  select("");
}
