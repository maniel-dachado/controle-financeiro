import { searchHistory } from "../domain/dashboard.js";
import { similarEntry } from "../domain/assistance.js";
import { setupFinder } from "./finder.js";
import { setupNote, renderAgenda } from "./notebook.js";
import { bindBreakdown } from "./breakdown.js";
/**
 * Camada de UI: conecta eventos do navegador ao `domain` e ao `services`.
 * Nenhuma conta financeira deve ser feita inline aqui — sempre use `src/domain/`.
 */

import { formatCents, formatCentsForInput, parsePositiveBrlToCents } from "../domain/money.js";
import { DEFAULT_CARDS, validateTransaction } from "../domain/types.js";
import {
  filterTransactions,
  summarizeMonthlyWithCards,
  updateTransaction,
} from "../domain/ledger.js";
import { computeStatementMonth } from "../domain/cards.js";
import { validateSettlements } from "../domain/settlements.js";
import { createCustomCategory } from "../domain/categories.js";
import { formatDateBr, parseDateBr } from "../domain/dates.js";
import { applyDue, computeEndMonth } from "../domain/recurring.js";
import { loadState, saveState, StorageConflictError } from "../services/storage.js";
import { renderTransactionList } from "./transaction-list.js";
import { readFilters, resetFilters, setupFilters } from "./filters.js";
import { renderBudgets } from "./budgets.js";
import { setupBackup } from "./backup.js";
import { setupCsvImport } from "./csv-import.js";
import { setupNavigation, refreshShortcuts, showTab } from "./navigation.js";
import { setupQuickEntry } from "./quick-entry.js";
import { renderCharts } from "./charts.js";
import { setupPhoto } from "./photo.js";
import { renderRecurring } from "./recurring.js";
import { setupWidget, renderWidget } from "./widget.js";
import { initThemeEarly, setupThemeToggle } from "./theme.js";
import { renderNetWorth } from "./net-worth.js";
import { setupPlan } from "./plan.js";
import { mountAuthPanel } from "./auth.js";
import { mountInvestmentsPanel } from "./investments.js";
import { mountCardsPanel } from "./cards.js";

// Aplica tema salvo o quanto antes para evitar flash visual.
initThemeEarly();

/**
 * @typedef {import("../domain/types.js").AppState} AppState
 * @typedef {import("../domain/types.js").Transaction} Transaction
 * @typedef {import("../domain/types.js").PaymentMethod} PaymentMethod
 * @typedef {import("../domain/types.js").CreditCard} CreditCard
 * @typedef {import("../domain/types.js").MonthlyRule} MonthlyRule
 * @typedef {HTMLFormControlsCollection & {
 *   type: HTMLSelectElement & { value: Transaction["type"] },
 *   date: HTMLInputElement,
 *   amount: HTMLInputElement,
 *   description: HTMLInputElement,
 *   categoryId: HTMLSelectElement,
 *   paymentMethod: HTMLSelectElement & { value: PaymentMethod },
 *   cardId: HTMLSelectElement,
 *   monthly: HTMLInputElement,
 *   totalMonths: HTMLInputElement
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
const appAlert = /** @type {HTMLElement} */ (document.getElementById("app-alert"));

const txTitle = /** @type {HTMLHeadingElement} */ (document.getElementById("tx-title"));
const txSubmitBtn = /** @type {HTMLButtonElement} */ (document.getElementById("tx-submit-btn"));
const txEditBanner = /** @type {HTMLElement} */ (document.getElementById("tx-edit-banner"));
const txCancelEditBtn = /** @type {HTMLButtonElement} */ (document.getElementById("tx-cancel-edit"));
const txCardField = /** @type {HTMLElement} */ (document.getElementById("tx-card-field"));
const txStatementPreview = /** @type {HTMLElement} */ (document.getElementById("tx-statement-preview"));
const txRepeatLabel = /** @type {HTMLElement} */ (document.getElementById("tx-repeat-label"));
const txDurationField = /** @type {HTMLElement} */ (document.getElementById("tx-duration-field"));
const txEndMonthPreview = /** @type {HTMLElement} */ (document.getElementById("tx-end-month-preview"));

const categoryCreator = /** @type {HTMLDetailsElement} */ (document.getElementById("category-creator"));
const newCategoryName = /** @type {HTMLInputElement} */ (document.getElementById("new-category-name"));
const createCategoryBtn = /** @type {HTMLButtonElement} */ (document.getElementById("create-category-btn"));
const newCategoryError = /** @type {HTMLParagraphElement} */ (document.getElementById("new-category-error"));

const netWorthPanel = document.getElementById("net-worth-panel");
const cardsContainer = document.getElementById("cards-panel");
const investmentsContainer = document.getElementById("investments-panel");
const authContainer = document.getElementById("auth-panel");
const authHeaderStatus = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("auth-header-status")
);
const themeToggleBtn = /** @type {HTMLButtonElement | null} */ (
  document.getElementById("theme-toggle")
);

/** @type {AppState} */
let state;
/** @type {string | null} */
let editingId = null;
let stateReady = false;
const refreshPlan = setupPlan(() => state, todayIso);
let clearPhoto = () => {};
let refreshQuickEntry = () => {};
let resetCsv = () => {};
/** @type {{ render: () => void }} */
let investmentsPanel = { render: () => {} };
/** @type {{ render: () => void }} */
let cardsPanel = { render: () => {} };
/** @type {{ getContext: () => { supabaseConfig: import("../services/storage.js").SupabasePublicConfig | null, session: import("../services/supabase-client.js").SupabaseSession | null }, render: () => void }} */
let authPanel = {
  getContext: () => ({ supabaseConfig: null, session: null }),
  render: () => {},
};

function todayIso() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n) => String(n).padStart(2, "0"))
    .join("-");
}

/**
 * @param {string} month "YYYY-MM"
 * @returns {string} "MM/AAAA"
 */
function formatMonthBr(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return month;
  const [y, m] = month.split("-");
  return `${m}/${y}`;
}

function occurrenceMetadata() {
  return { id: crypto.randomUUID(), createdAt: new Date().toISOString() };
}

/** @returns {CreditCard[]} */
function getCards() {
  return state.cards ?? DEFAULT_CARDS;
}

/** @param {string} [preferredAccountId] */
function resolveAccountId(preferredAccountId) {
  if (preferredAccountId && state.accounts.some((acc) => acc.id === preferredAccountId)) {
    return preferredAccountId;
  }
  if (state.accounts.some((acc) => acc.id === "acc_main")) return "acc_main";
  return state.accounts[0]?.id ?? "acc_main";
}

function postMonthly() {
  if (!state.recurring?.length) return false;
  try {
    const before = state.transactions.length;
    const next = applyDue(state, todayIso(), occurrenceMetadata);
    if (state === next) return false;
    // Os lançamentos e o último mês processado precisam ser salvos juntos.
    persist(next);
    const count = next.transactions.length - before;
    appAlert.textContent = count
      ? `Lançamentos mensais registrados automaticamente: ${count}. Confira no histórico.`
      : "Os lançamentos mensais vencidos já estavam no histórico.";
    return true;
  } catch (cause) {
    appAlert.textContent = cause instanceof StorageConflictError
      ? cause.message
      : "Não foi possível registrar os vencimentos. Confira o armazenamento e recarregue a página.";
    return false;
  }
}

const undoBar = /** @type {HTMLElement} */ (document.getElementById("undo-bar"));
const undoButton = /** @type {HTMLButtonElement} */ (document.getElementById("undo-action"));
const undoMessage = /** @type {HTMLElement} */ (document.getElementById("undo-message"));
function dismissUndo() {
  undoBar.hidden = true;
  undoButton.onclick = null;
}
document.getElementById("undo-close")?.addEventListener("click", dismissUndo);

/** @param {AppState} next @param {string} [undoLabel] */
function persist(next, undoLabel) {
  const previous = state;
  saveState(next);
  state = next;
  // Toda gravação invalida o desfazer anterior, inclusive importações e sync.
  dismissUndo();
  if (undoLabel) offerUndo(previous, next, undoLabel);
}

/** @param {AppState} previous @param {AppState} next @param {string} undoLabel */
function offerUndo(previous, next, undoLabel) {
  undoBar.hidden = false;
  undoMessage.textContent = undoLabel;
  undoButton.onclick = () => {
    if (state !== next) return;
    if (editingId !== null) {
      undoMessage.textContent = "Finalize a edição antes de desfazer.";
      return;
    }
    try {
      persist(previous);
    } catch (error) {
      undoMessage.textContent = error instanceof StorageConflictError
        ? error.message : "Não foi possível desfazer. Os dados foram preservados.";
      return;
    }
    renderTransactions();
    statusEl.textContent = "";
    const note = document.getElementById("jot-notice");
    if (note) note.textContent = "";
    undoMessage.textContent = "Alteração desfeita.";
    undoBar.hidden = false;
    undoButton.hidden = true;
  };
  undoButton.hidden = false;
}

/** @param {Omit<Transaction, "id" | "createdAt">} tx */
function acceptPossibleDuplicate(tx) {
  return !similarEntry(state.transactions, tx) || window.confirm(
    `Já existe “${tx.description}” de ${formatCents(tx.amountCents)} em ${formatDateBr(tx.date)} nesta conta. Registrar outra vez?`
  );
}

/** @param {string} [selectedCardId] */
function renderCardOptions(selectedCardId) {
  const cards = getCards();
  const previous = selectedCardId ?? fields.cardId.value;
  const original = editingId ? state.transactions.find((tx) => tx.id === editingId) : undefined;
  const effectiveChoices = cards.filter((card) => card.active || card.id === original?.cardId);
  fields.cardId.replaceChildren(
    ...effectiveChoices.map((card) =>
      new Option(card.active ? card.name : `${card.name} (inativo)`, card.id)
    )
  );
  if (previous && effectiveChoices.some((card) => card.id === previous)) {
    fields.cardId.value = previous;
  } else if (effectiveChoices[0]) {
    fields.cardId.value = effectiveChoices[0].id;
  }
}

function updateStatementPreview() {
  if (fields.type.value !== "expense" || fields.paymentMethod.value !== "credit_card") {
    txStatementPreview.textContent = "";
    return;
  }
  const date = parseDateBr(fields.date.value);
  const card = getCards().find((item) => item.id === fields.cardId.value);
  if (!date || !card) {
    txStatementPreview.textContent = "";
    return;
  }
  try {
    const original = editingId ? state.transactions.find((tx) => tx.id === editingId) : undefined;
    if (original?.statementMonth && original.date === date && original.cardId === card.id) {
      txStatementPreview.textContent = `Fatura de ${formatMonthBr(original.statementMonth)}.`;
      return;
    }
    const stmt = computeStatementMonth(date, card.closingDay);
    txStatementPreview.textContent =
      `Entra na fatura de ${formatMonthBr(stmt)} (fecha dia ${card.closingDay}).`;
  } catch {
    txStatementPreview.textContent = "";
  }
}

function syncPaymentMethodUI() {
  const creditOption = Array.from(fields.paymentMethod.options).find(
    (opt) => opt.value === "credit_card"
  );
  const isIncome = fields.type.value === "income";
  const unavailable = isIncome || !fields.cardId.options.length;
  if (creditOption) creditOption.disabled = unavailable;
  if (unavailable) {
    fields.paymentMethod.value = "account";
  }
  const useCard = !isIncome && fields.paymentMethod.value === "credit_card";
  txCardField.hidden = !useCard;
  fields.cardId.disabled = !useCard || !stateReady;
  if (useCard) {
    updateStatementPreview();
  } else {
    txStatementPreview.textContent = "";
  }
}

function syncRecurringUI() {
  const editing = editingId !== null;
  txRepeatLabel.hidden = editing;
  fields.monthly.disabled = editing || !stateReady;
  if (editing) {
    fields.monthly.checked = false;
    txDurationField.hidden = true;
    fields.totalMonths.disabled = true;
    txEndMonthPreview.textContent = "";
    return;
  }
  const showDuration = fields.monthly.checked;
  txDurationField.hidden = !showDuration;
  fields.totalMonths.disabled = !showDuration || !stateReady;
  if (!showDuration) {
    txEndMonthPreview.textContent = "";
    return;
  }
  const raw = fields.totalMonths.value.trim();
  if (!raw) {
    txEndMonthPreview.textContent = "Repete todo mês até você encerrar.";
    return;
  }
  if (!/^[1-9]\d*$/.test(raw)) {
    txEndMonthPreview.textContent = "Informe um número inteiro maior ou igual a 1.";
    return;
  }
  const date = parseDateBr(fields.date.value);
  if (!date) {
    txEndMonthPreview.textContent = "";
    return;
  }
  try {
    const endMonth = computeEndMonth(date, Number(raw));
    txEndMonthPreview.textContent = `Último mês previsto: ${formatMonthBr(endMonth)}.`;
  } catch {
    txEndMonthPreview.textContent = "Duração fora do intervalo suportado.";
  }
}

function renderCategories() {
  const previous = fields.categoryId.value;
  const categories = state.categories.filter((item) => item.kind === fields.type.value);
  fields.categoryId.replaceChildren(...categories.map((item) => new Option(item.name, item.id)));
  if (previous && categories.some((item) => item.id === previous)) {
    fields.categoryId.value = previous;
  }
}

/** @param {Transaction[]} transactions */
function refreshHistory(transactions) {
  const search = /** @type {HTMLInputElement} */ (document.getElementById("history-search"));
  const results = searchHistory(transactions, state.categories, search.value);
  const count = /** @type {HTMLSpanElement} */ (document.getElementById("filter-count"));
  count.textContent = `(${results.length} de ${state.transactions.length})`;
  renderTransactionList({ ...state, transactions: results }, deleteTransaction, startEditTransaction);
  return results;
}

/** @returns {Transaction[]} */
function renderTransactions(refreshBudget = true) {
  const filters = readFilters();
  const toggle = document.getElementById("toggle-filters");
  const active = Number(Boolean(filters.type)) + Number(Boolean(filters.categoryId));
  if (toggle) toggle.textContent = active ? `Filtros (${active})` : "Filtros";
  const transactions = filterTransactions(state.transactions, filters);
  // O mês do cartão é o da fatura, mesmo quando a compra ocorreu em outro mês.
  const matching = filterTransactions(state.transactions, {
    type: filters.type, categoryId: filters.categoryId,
  });
  const monthly = summarizeMonthlyWithCards(matching, filters.month, getCards());

  bindBreakdown(state, matching, filters.month, monthly);
  renderAgenda(transactions, filters.month, todayIso(), startEditTransaction);
  const incomeEl = document.getElementById("total-income");
  const expenseEl = document.getElementById("total-expense");
  const cardBillEl = document.getElementById("total-card-bill");
  const balanceEl = document.getElementById("total-balance");

  if (incomeEl) incomeEl.textContent = formatCents(monthly.incomeCents);
  if (expenseEl) expenseEl.textContent = formatCents(monthly.accountExpenseCents);
  if (cardBillEl) cardBillEl.textContent = formatCents(monthly.cardStatementCents);
  if (balanceEl) balanceEl.textContent = formatCents(monthly.netBalanceCents);

  const empty = !state.transactions.length && !state.investments?.length && !state.budgets.length;
  document.getElementById("first-steps")?.toggleAttribute("hidden", !empty);
  document.querySelector('[data-panel="home"]')?.classList.toggle("first-use", empty);
  netWorthPanel?.toggleAttribute("hidden", empty);

  renderNetWorth(netWorthPanel, state, filters.month, todayIso());
  refreshPlan();

  const results = refreshHistory(transactions);
  renderCharts(state, filters);
  renderWidget(state);
  renderRecurring(state, saveSchedule);
  cardsPanel.render();
  investmentsPanel.render();
  authPanel.render();

  historyError.textContent = "";
  historyStatus.textContent = "";
  if (refreshBudget) {
    budgetStatus.textContent = "";
    budgetError.textContent = "";
    renderBudgets(state, filters.month, saveBudgets);
  }
  return results;
}

/** @param {AppState} next */
function saveSchedule(next) {
  persist(next);
  renderTransactions();
}

/**
 * @param {AppState} nextState
 * @param {string} [statusMessage]
 * @returns {boolean}
 */
function handleExternalStateChange(nextState, statusMessage, undoLabel = "") {
  if (editingId && nextState.transactions.some(tx => tx.id === editingId && tx.settlement)) {
    appAlert.textContent = "Salve ou cancele a edição deste débito em Lançar antes de conciliá-lo.";
    return false;
  }
  try {
    persist(nextState, undoLabel);
  } catch (error) {
    appAlert.textContent = error instanceof StorageConflictError
      ? error.message
      : "Não foi possível salvar as alterações. Os dados anteriores foram mantidos.";
    return false;
  }
  renderCardOptions();
  syncPaymentMethodUI();
  renderCategories();
  renderTransactions();
  if (statusMessage) {
    appAlert.textContent = statusMessage;
  }
  return true;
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
    persist({ ...state, budgets }, "Orçamento atualizado.");
  } catch (error) {
    budgetError.textContent = error instanceof StorageConflictError
      ? error.message
      : "Não foi possível salvar o limite. O orçamento anterior foi mantido.";
    return false;
  }
  renderTransactions();
  budgetStatus.textContent = "Orçamento atualizado.";
  return true;
}

/** @param {string} id */
function startEditTransaction(id) {
  const entry = state.transactions.find((tx) => tx.id === id);
  if (!entry) {
    historyError.textContent = "Não foi possível localizar este lançamento para edição.";
    return;
  }

  editingId = entry.id;
  errorEl.textContent = "";
  statusEl.textContent = "";
  newCategoryError.textContent = "";
  clearPhoto();
  showTab("entry");

  const targetOption = Array.from(fields.type.options).find((o) => o.value === entry.type);
  if (targetOption && !targetOption.disabled) {
    fields.type.value = entry.type;
  }
  renderCategories();
  fields.categoryId.value = entry.categoryId;
  fields.amount.value = formatCentsForInput(entry.amountCents);
  fields.date.value = formatDateBr(entry.date);
  fields.description.value = entry.description;

  const isCard = entry.type === "expense" && entry.paymentMethod === "credit_card";
  fields.paymentMethod.value = isCard ? "credit_card" : "account";
  renderCardOptions(entry.cardId);
  syncPaymentMethodUI();

  txEditBanner.hidden = false;
  txTitle.textContent = "Editar lançamento";
  txSubmitBtn.textContent = "Salvar alterações";
  syncRecurringUI();
  refreshQuickEntry();
  fields.amount.focus();
}

/** @param {boolean} [resetInputs] */
function exitEditMode(resetInputs = true) {
  editingId = null;
  renderCardOptions();
  txEditBanner.hidden = true;
  txTitle.textContent = "Novo lançamento";
  txSubmitBtn.textContent = "Salvar lançamento";
  if (resetInputs) {
    fields.amount.value = "";
    fields.description.value = "";
    fields.date.value = formatDateBr(todayIso());
    fields.paymentMethod.value = "account";
    fields.monthly.checked = false;
    fields.totalMonths.value = "";
    clearPhoto();
    refreshQuickEntry();
  }
  syncPaymentMethodUI();
  syncRecurringUI();
}

/** @param {string} id */
function deleteTransaction(id) {
  const previous = state;
  historyError.textContent = "";
  historyStatus.textContent = "";
  const matches = state.transactions.filter((tx) => tx.id === id);
  if (typeof id !== "string" || !id.trim() || matches.length !== 1) {
    historyError.textContent = "Não foi possível identificar um único lançamento para excluir.";
    return;
  }
  const [entry] = matches;
  if (entry.settlement) {
    historyError.textContent = "Desfaça a conciliação no painel de cartões antes de excluir.";
    return;
  }
  const amount = formatCents(entry.amountCents);
  if (!window.confirm(`Excluir “${entry.description}” no valor de ${amount}?`)) return;

  try {
    const transactions = state.transactions.filter((tx) => tx.id !== id);
    validateSettlements(transactions, state.cards);
    persist({ ...state, transactions });
  } catch (error) {
    historyError.textContent = error instanceof StorageConflictError || error instanceof RangeError
      ? error.message
      : "Falha ao salvar a exclusão. O lançamento foi mantido.";
    return;
  }

  if (editingId === id) {
    exitEditMode(true);
  }
  statusEl.textContent = "";
  renderTransactions();
  historyStatus.textContent = "Lançamento excluído.";
  offerUndo(previous, state, "Lançamento excluído.");
  historyStatus.tabIndex = -1;
  historyStatus.focus({ preventScroll: true });
}

function handleCreateCategory() {
  newCategoryError.textContent = "";
  const result = createCustomCategory(state.categories, {
    name: newCategoryName.value,
    kind: fields.type.value,
  });
  if (!result.ok) {
    newCategoryError.textContent = result.errors.join(" ");
    newCategoryName.focus();
    return;
  }
  try {
    persist({ ...state, categories: [...state.categories, result.category] });
  } catch (error) {
    newCategoryError.textContent = error instanceof StorageConflictError
      ? error.message
      : "Não foi possível salvar a nova categoria.";
    return;
  }

  // Atualiza opções de tipo/atalhos e seleciona automaticamente a nova categoria.
  /** @type {ReadonlySet<string>} */
  const kinds = new Set(state.categories.map((item) => item.kind));
  for (const option of fields.type.options) {
    option.disabled = !kinds.has(option.value);
  }
  refreshShortcuts();
  renderCategories();
  fields.categoryId.value = result.category.id;
  document.getElementById("filter-type")?.dispatchEvent(new window.Event("change"));
  renderTransactions(true);
  refreshQuickEntry();

  newCategoryName.value = "";
  categoryCreator.open = false;
  statusEl.textContent = `Categoria “${result.category.name}” criada e selecionada.`;
}

/** @param {SubmitEvent} event */
function handleFormSubmit(event) {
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

  const type = fields.type.value;
  /** @type {PaymentMethod} */
  const paymentMethod = type === "expense" && fields.paymentMethod.value === "credit_card"
    ? "credit_card"
    : "account";
  const selectedCardId = paymentMethod === "credit_card" ? fields.cardId.value : undefined;
  const selectedCard = getCards().find((card) => card.id === selectedCardId);
  if (paymentMethod === "credit_card" && (!selectedCard ||
      (!selectedCard.active && !state.transactions.some(tx => tx.id === editingId && tx.cardId === selectedCardId)))) {
    errorEl.textContent = "Selecione um cartão de crédito ativo.";
    fields.cardId.focus();
    return;
  }

  if (editingId !== null) {
    const existing = state.transactions.find((tx) => tx.id === editingId);
    if (!existing) {
      errorEl.textContent = "O lançamento em edição não existe mais.";
      exitEditMode(true);
      return;
    }
    /** @type {Partial<Omit<Transaction, "id" | "createdAt">>} */
    const patch = {
      type,
      date,
      description: fields.description.value.trim(),
      amountCents,
      accountId: resolveAccountId(existing.accountId),
      categoryId: fields.categoryId.value,
      paymentMethod,
    };
    if (paymentMethod === "credit_card" && selectedCardId) {
      patch.cardId = selectedCardId;
    }
    const updated = updateTransaction(state, editingId, patch);
    if (!updated.ok) {
      errorEl.textContent = updated.errors.join(" ");
      return;
    }
    try {
      persist(updated.state, "Lançamento atualizado.");
    } catch (error) {
      errorEl.textContent = error instanceof StorageConflictError
        ? error.message
        : "Falha ao atualizar. Verifique o armazenamento do navegador.";
      return;
    }
    const updatedId = editingId;
    exitEditMode(true);
    const visible = renderTransactions();
    statusEl.textContent = visible.some((tx) => tx.id === updatedId)
      ? "Lançamento atualizado."
      : "Lançamento atualizado. Os filtros atuais ocultam este lançamento.";
    fields.amount.focus();
    return;
  }

  if (fields.monthly.checked && date.startsWith("9999-12")) {
    errorEl.textContent = "Não há mês seguinte para repetir essa data.";
    return;
  }

  /** @type {number | undefined} */
  let totalMonths;
  /** @type {string | undefined} */
  let endMonth;
  if (fields.monthly.checked && fields.totalMonths.value.trim() !== "") {
    const rawMonths = fields.totalMonths.value.trim();
    if (!/^[1-9]\d*$/.test(rawMonths)) {
      errorEl.textContent = "Informe uma duração inteira maior ou igual a 1 mês (ou deixe vazio para contínuo).";
      fields.totalMonths.focus();
      return;
    }
    totalMonths = Number(rawMonths);
    try {
      endMonth = computeEndMonth(date, totalMonths);
    } catch (err) {
      errorEl.textContent = err instanceof Error ? err.message : "Duração de recorrência inválida.";
      fields.totalMonths.focus();
      return;
    }
  }

  /** @type {Omit<Transaction, "id" | "createdAt">} */
  const transaction = {
    type,
    date,
    description: fields.description.value.trim(),
    amountCents,
    accountId: resolveAccountId(),
    categoryId: fields.categoryId.value,
    paymentMethod,
  };
  if (paymentMethod === "credit_card" && selectedCard) {
    transaction.cardId = selectedCard.id;
    try {
      transaction.statementMonth = computeStatementMonth(date, selectedCard.closingDay);
    } catch {
      errorEl.textContent = "Mês da fatura fora do intervalo suportado.";
      return;
    }
  }

  const validation = validateTransaction(transaction);
  if (!validation.ok) {
    errorEl.textContent = validation.errors.join(" ");
    return;
  }

  /** @type {Transaction} */
  let entry;
  const previousCount = state.transactions.length;
  if (!acceptPossibleDuplicate(transaction)) return;
  try {
    entry = { ...transaction, ...occurrenceMetadata() };
    /** @type {AppState} */
    const next = { ...state, transactions: [...state.transactions, entry] };
    if (fields.monthly.checked) {
      /** @type {MonthlyRule} */
      const rule = {
        id: crypto.randomUUID(),
        date: transaction.date,
        type: transaction.type,
        description: transaction.description,
        amountCents: transaction.amountCents,
        accountId: transaction.accountId,
        categoryId: transaction.categoryId,
        through: date.slice(0, 7),
        paymentMethod,
      };
      if (paymentMethod === "credit_card" && selectedCardId) {
        rule.cardId = selectedCardId;
      }
      if (totalMonths !== undefined && endMonth !== undefined) {
        rule.totalMonths = totalMonths;
        rule.endMonth = endMonth;
      }
      next.recurring = [...(state.recurring ?? []), rule];
    }
    const complete = applyDue(next, todayIso(), occurrenceMetadata);
    persist(complete, !fields.monthly.checked && complete === next ? "Lançamento salvo." : "");
  } catch (error) {
    errorEl.textContent = error instanceof StorageConflictError
      ? error.message
      : "Falha ao salvar. Verifique o armazenamento do navegador e use localhost ou HTTPS.";
    return;
  }

  fields.amount.value = "";
  fields.description.value = "";
  fields.monthly.checked = false;
  fields.totalMonths.value = "";
  clearPhoto();
  syncRecurringUI();
  updateStatementPreview();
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
  // Valores digitados para a carteira anterior não pertencem ao backup restaurado.
  for (const field of document.querySelectorAll("#plan input")) {
    if (field instanceof window.HTMLInputElement) field.value = "";
  }
  appAlert.textContent = "";
  form.reset();
  errorEl.textContent = "";
  statusEl.textContent = "";
  newCategoryError.textContent = "";
  fields.date.value = formatDateBr(todayIso());
  // Um backup válido pode ter categorias de apenas um tipo.
  /** @type {ReadonlySet<string>} */
  const kinds = new Set(state.categories.map((item) => item.kind));
  for (const option of fields.type.options) {
    option.disabled = !kinds.has(option.value);
  }
  if (!kinds.has(fields.type.value)) fields.type.value = state.categories[0].kind;
  exitEditMode(false);
  syncPaymentMethodUI();
  syncRecurringUI();
  refreshShortcuts();
  renderCategories();
  resetFilters(state.categories);
  postMonthly();
  renderTransactions();
}

try {
  setupThemeToggle(themeToggleBtn);
  document.getElementById("history-search")?.addEventListener("input", () => {
    if (stateReady) refreshHistory(filterTransactions(state.transactions, readFilters()));
  });
  setupNavigation(() => {
    if (editingId !== null) exitEditMode();
  });
  initializeState(loadState());
  setupFilters(() => state.categories, (monthChanged) => {
    statusEl.textContent = "";
    renderTransactions(monthChanged);
  });

  authPanel = mountAuthPanel({
    container: authContainer,
    headerStatusEl: authHeaderStatus,
    getState: () => state,
    onRemoteStateLoaded: (restored) => {
      try {
        persist(restored);
      } catch (err) {
        appAlert.textContent = err instanceof StorageConflictError
          ? err.message
          : "Não foi possível salvar os dados baixados da nuvem.";
        return false;
      }
      initializeState(restored);
      refreshQuickEntry();
      clearPhoto();
      resetCsv();
      return true;
    },
    onSessionChange: () => {
      investmentsPanel.render();
    },
  });

  if (cardsContainer) {
    cardsPanel = mountCardsPanel({
      todayIso,
      container: cardsContainer,
      getState: () => state,
      getSelectedMonth: () => readFilters().month,
      onStateChange: handleExternalStateChange,
    });
  }

  if (investmentsContainer) {
    investmentsPanel = mountInvestmentsPanel({
      container: investmentsContainer,
      getState: () => state,
      onStateChange: handleExternalStateChange,
      getSupabaseContext: () => authPanel.getContext(),
    });
  }

  resetCsv = setupCsvImport(() => state, importTransactions);
  clearPhoto = setupPhoto();

  setupBackup(() => state, (restored) => {
    initializeState(restored);
    refreshQuickEntry();
    clearPhoto();
    resetCsv();
  });

  fields.type.addEventListener("change", () => {
    renderCategories();
    syncPaymentMethodUI();
  });
  refreshQuickEntry = setupQuickEntry();
  fields.paymentMethod.addEventListener("change", syncPaymentMethodUI);
  fields.cardId.addEventListener("change", updateStatementPreview);
  fields.date.addEventListener("input", () => {
    updateStatementPreview();
    syncRecurringUI();
  });
  fields.monthly.addEventListener("change", syncRecurringUI);
  fields.totalMonths.addEventListener("input", syncRecurringUI);
  txCancelEditBtn.addEventListener("click", () => {
    exitEditMode(true);
    statusEl.textContent = "Edição cancelada.";
  });
  createCategoryBtn.addEventListener("click", handleCreateCategory);
  newCategoryName.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      handleCreateCategory();
    }
  });

  function resume() {
    if (document.hidden) return;
    if (postMonthly()) renderTransactions();
    else refreshPlan();
  }
  window.addEventListener("focus", resume);
  window.addEventListener("pageshow", resume);
  document.addEventListener("visibilitychange", resume);
  form.addEventListener("submit", handleFormSubmit);
  form.addEventListener("input", () => {
    errorEl.textContent = "";
    statusEl.textContent = "";
  });

  stateReady = true;
  const repeat = setupNote(() => state, todayIso, input => {
    const validation = validateTransaction(input);
    if (!validation.ok) {
      appAlert.textContent = validation.errors.join(" ");
      return "";
    }
    if (!acceptPossibleDuplicate(input)) return "";
    const entry = { ...input, ...occurrenceMetadata() };
    const next = { ...state, transactions: [...state.transactions, entry] };
    if (!handleExternalStateChange(next, "", "Lançamento salvo.")) return "";
    appAlert.textContent = "";
    const visible = filterTransactions([entry], readFilters()).length;
    return `${entry.description} · ${formatCents(entry.amountCents)} em ${formatDateBr(entry.date)}. Salvo.` +
      (visible ? "" : " Fora dos filtros atuais.");
  });
  setupFinder(() => state, startEditTransaction, repeat);
  const fieldsets = /** @type {NodeListOf<HTMLFieldSetElement>} */ (
    document.querySelectorAll("[data-requires-state], #tx-form fieldset")
  );
  fieldsets.forEach((el) => {
    el.disabled = false;
  });
  syncPaymentMethodUI();
  syncRecurringUI();
  renderTransactions();
  setupWidget();
} catch {
  document.querySelectorAll(".card-value").forEach((el) => { el.textContent = "—"; });
  const list = /** @type {HTMLUListElement} */ (document.getElementById("tx-list"));
  list.replaceChildren();
  historyError.textContent = "Histórico indisponível.";
  statusEl.textContent = "";
  errorEl.textContent = "Não foi possível carregar os dados locais. O cadastro foi bloqueado para evitar sobrescrita.";
  appAlert.textContent = errorEl.textContent;
}
