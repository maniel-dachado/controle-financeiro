/**
 * Camada de UI: conecta eventos do navegador ao `domain` e ao `services`.
 * Nenhuma conta financeira deve ser feita inline aqui — sempre use `src/domain/`.
 */

import { formatCents, parsePositiveBrlToCents } from "../domain/money.js";
import { validateTransaction } from "../domain/types.js";
import { filterTransactions, summarizeTransactions } from "../domain/ledger.js";
import { loadState, saveState, StorageConflictError } from "../services/storage.js";
import { renderTransactionList } from "./transaction-list.js";
import { readFilters, resetFilters, setupFilters } from "./filters.js";
import { renderBudgets } from "./budgets.js";
import { setupBackup } from "./backup.js";
import { setupCsvImport } from "./csv-import.js";
import { setupNavigation, refreshShortcuts } from "./navigation.js";
import { setupQuickEntry } from "./quick-entry.js";
import { formatDateBr, parseDateBr } from "../domain/dates.js";
import { renderCharts } from "./charts.js";
import { setupPhoto } from "./photo.js";
import { renderRecurring } from "./recurring.js";
import { applyDue } from "../domain/recurring.js";
import { setupWidget, renderWidget } from "./widget.js";

/**
 * @typedef {import("../domain/types.js").AppState} AppState
 * @typedef {import("../domain/types.js").Transaction} Transaction
 * @typedef {HTMLFormControlsCollection & {
 *   type: HTMLSelectElement & {value: Transaction["type"]},
 *   date: HTMLInputElement, amount: HTMLInputElement, description: HTMLInputElement,
 *   accountId: HTMLSelectElement, categoryId: HTMLSelectElement, monthly: HTMLInputElement
 * }} TransactionFields
 */
const form = /** @type {HTMLFormElement} */ (document.getElementById("tx-form"));
const fields = /** @type {TransactionFields} */ (form.elements);
const errorEl = /** @type {HTMLParagraphElement} */ (document.getElementById("tx-error"));
const statusEl = /** @type {HTMLParagraphElement} */ (document.getElementById("tx-status"));
const historyStatus = /** @type {HTMLParagraphElement} */ (document.getElementById("history-status"));
const historyError = /** @type {HTMLParagraphElement} */ (document.getElementById("history-error"));
const budgetStatus = /** @type {HTMLParagraphElement} */ (document.getElementById("budget-status"));
const budgetError = /** @type {HTMLParagraphElement} */ (document.getElementById("budget-error"));
/** @type {AppState} */
let state;
let clearPhoto = () => {};

function todayIso() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(n => String(n).padStart(2, "0")).join("-");
}

function occurrenceMetadata() {
  return { id: crypto.randomUUID(), createdAt: new Date().toISOString() };
}

function postMonthly() {
  if (!state.recurring?.length) return false;
  const alert = /** @type {HTMLElement} */ (document.getElementById("app-alert"));
  try {
    const before = state.transactions.length;
    const next = applyDue(state, todayIso(), occurrenceMetadata);
    if (state === next) return false;
    // Os lançamentos e o último mês processado precisam ser salvos juntos.
    persist(next);
    const count = next.transactions.length - before;
    alert.textContent = count
      ? `Lançamentos mensais registrados automaticamente: ${count}. Confira no histórico.`
      : "Os lançamentos mensais vencidos já estavam no histórico.";
    return true;
  } catch (cause) {
    alert.textContent = cause instanceof StorageConflictError ? cause.message
      : "Não foi possível registrar os vencimentos. Confira o armazenamento e recarregue a página.";
    return false;
  }
}

/** @returns {Transaction[]} */
function renderTransactions(refreshBudget = true) {
  const filters = readFilters();
  const transactions = filterTransactions(state.transactions, filters);
  const summary = summarizeTransactions(transactions);

  const incomeEl = document.getElementById("total-income");
  const expenseEl = document.getElementById("total-expense");
  const balanceEl = document.getElementById("total-balance");

  if (incomeEl) incomeEl.textContent = formatCents(summary.incomeCents);
  if (expenseEl) expenseEl.textContent = formatCents(summary.expenseCents);
  if (balanceEl) balanceEl.textContent = formatCents(summary.balanceCents);
  const count = /** @type {HTMLSpanElement} */ (document.getElementById("filter-count"));
  count.textContent = `(${transactions.length} de ${state.transactions.length})`;
  renderTransactionList({ ...state, transactions }, deleteTransaction);
  renderCharts(state, filters);
  renderWidget(state);
  renderRecurring(state, saveSchedule);
  historyError.textContent = "";
  historyStatus.textContent = "";
  if (refreshBudget) {
    budgetStatus.textContent = "";
    budgetError.textContent = "";
    renderBudgets(state, filters.month, saveBudgets);
  }
  return transactions;
}

/** @param {AppState} next */
function persist(next) {
  saveState(next);
  state = next;
}

/** @param {AppState} next */
function saveSchedule(next) {
  persist(next);
  renderTransactions();
}

/** @param {Transaction[]} entries */
function importTransactions(entries) {
  persist({ ...state, transactions: [...state.transactions, ...entries] });
  statusEl.textContent = "";
  const visible = new Set(renderTransactions());
  return entries.filter((entry) => visible.has(entry)).length;
}

/** @param {AppState["budgets"]} budgets */
function saveBudgets(budgets) {
  try {
    persist({ ...state, budgets });
  } catch (error) {
    budgetError.textContent = error instanceof StorageConflictError
      ? error.message
      : "Não foi possível salvar o limite. O orçamento anterior foi mantido.";
    return false;
  }
  renderBudgets(state, readFilters().month, saveBudgets);
  renderRecurring(state, saveSchedule);
  budgetStatus.textContent = "Orçamento atualizado.";
  return true;
}

/** @param {string} id */
function deleteTransaction(id) {
  historyError.textContent = "";
  historyStatus.textContent = "";
  const matches = state.transactions.filter((tx) => tx.id === id);
  if (typeof id !== "string" || !id.trim() || matches.length !== 1) {
    historyError.textContent = "Não foi possível identificar um único lançamento para excluir.";
    return;
  }
  const [entry] = matches;
  const amount = formatCents(entry.amountCents);
  if (!window.confirm(`Excluir “${entry.description}” no valor de ${amount}?`)) return;

  try {
    persist({ ...state, transactions: state.transactions.filter((tx) => tx.id !== id) });
  } catch (error) {
    historyError.textContent = error instanceof StorageConflictError
      ? error.message
      : "Falha ao salvar a exclusão. O lançamento foi mantido.";
    return;
  }

  statusEl.textContent = "";
  renderTransactions();
  historyStatus.textContent = "Lançamento excluído.";
  historyStatus.tabIndex = -1;
  historyStatus.focus({ preventScroll: true });
}

function renderCategories() {
  const categories = state.categories.filter((item) => item.kind === fields.type.value);
  fields.categoryId.replaceChildren(...categories.map((item) => new Option(item.name, item.id)));
}

/** @param {SubmitEvent} event */
function addTransaction(event) {
  event.preventDefault();
  errorEl.textContent = "";
  statusEl.textContent = "";
  const amountCents = parsePositiveBrlToCents(fields.amount.value);
  if (amountCents === null) {
    errorEl.textContent = "Informe um valor positivo válido em reais, como 45,90.";
    fields.amount.focus();
    return;
  }
  const date = parseDateBr(fields.date.value);
  if (!date) {
    errorEl.textContent = "Informe uma data válida no formato DD/MM/AAAA.";
    fields.date.focus();
    return;
  }
  if (fields.monthly.checked && date.startsWith("9999-12")) {
    errorEl.textContent = "Não há mês seguinte para repetir essa data.";
    return;
  }
  const transaction = {
    type: fields.type.value,
    date,
    description: fields.description.value.trim(),
    amountCents,
    accountId: fields.accountId.value,
    categoryId: fields.categoryId.value,
  };
  const validation = validateTransaction(transaction);
  if (!validation.ok) {
    errorEl.textContent = validation.errors.join(" ");
    return;
  }

  /** @type {Transaction} */
  let entry;
  const previousCount = state.transactions.length;
  try {
    entry = { ...transaction, ...occurrenceMetadata() };
    const next = { ...state, transactions: [...state.transactions, entry] };
    if (fields.monthly.checked) {
      const rule = { ...transaction, id: crypto.randomUUID(), through: date.slice(0, 7) };
      next.recurring = [...(state.recurring ?? []), rule];
    }
    persist(applyDue(next, todayIso(), occurrenceMetadata));
  } catch (error) {
    errorEl.textContent = error instanceof StorageConflictError
      ? error.message
      : "Falha ao salvar. Verifique o armazenamento do navegador e use localhost ou HTTPS.";
    return;
  }
  fields.amount.value = "";
  fields.description.value = "";
  fields.monthly.checked = false;
  clearPhoto();
  fields.amount.focus();
  const visible = renderTransactions();
  statusEl.textContent = visible.includes(entry)
    ? "Lançamento salvo."
    : "Lançamento salvo. Os filtros atuais ocultam este lançamento.";
  const catchUp = state.transactions.length - previousCount - 1;
  if (catchUp > 0) statusEl.textContent += ` Repetições vencidas registradas: ${catchUp}.`;
}

/** @param {AppState} next */
function initializeState(next) {
  state = next;
  const alert = document.getElementById("app-alert");
  if (alert) alert.textContent = "";
  form.reset();
  errorEl.textContent = "";
  statusEl.textContent = "";
  fields.date.value = formatDateBr(todayIso());
  fields.accountId.replaceChildren(...state.accounts.map((item) => new Option(item.name, item.id)));
  // Um backup válido pode ter categorias de apenas um tipo.
  /** @type {ReadonlySet<string>} */
  const kinds = new Set(state.categories.map((item) => item.kind));
  for (const option of fields.type.options) {
    option.disabled = !kinds.has(option.value);
  }
  if (!kinds.has(fields.type.value)) fields.type.value = state.categories[0].kind;
  refreshShortcuts();
  renderCategories();
  resetFilters(state.categories);
  postMonthly();
  renderTransactions();
}

try {
  setupNavigation();
  initializeState(loadState());
  setupFilters(() => state.categories, (monthChanged) => {
    statusEl.textContent = "";
    renderTransactions(monthChanged);
  });
  const resetCsv = setupCsvImport(() => state, importTransactions);
  fields.type.addEventListener("change", renderCategories);
  const refreshQuickEntry = setupQuickEntry();
  clearPhoto = setupPhoto();
  setupBackup(() => state, (restored) => {
    initializeState(restored);
    refreshQuickEntry();
    clearPhoto();
    resetCsv();
  });
  function resume() {
    if (!document.hidden && postMonthly()) renderTransactions();
  }
  window.addEventListener("focus", resume);
  window.addEventListener("pageshow", resume);
  document.addEventListener("visibilitychange", resume);
  form.addEventListener("submit", addTransaction);
  form.addEventListener("input", () => {
    errorEl.textContent = "";
    statusEl.textContent = "";
  });
  const fieldsets = /** @type {NodeListOf<HTMLFieldSetElement>} */ (
    document.querySelectorAll("[data-requires-state], #tx-form fieldset")
  );
  fieldsets.forEach((el) => {
    el.disabled = false;
  });
  setupWidget();
} catch {
  document.querySelectorAll(".card-value").forEach((el) => { el.textContent = "—"; });
  const list = /** @type {HTMLUListElement} */ (document.getElementById("tx-list"));
  list.replaceChildren();
  historyError.textContent = "Histórico indisponível.";
  statusEl.textContent = "";
  errorEl.textContent = "Não foi possível carregar os dados locais. O cadastro foi bloqueado para evitar sobrescrita.";
  const alert = document.getElementById("app-alert");
  if (alert) alert.textContent = errorEl.textContent;
}
