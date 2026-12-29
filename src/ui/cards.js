/**
 * Painel compacto de Cartões de Crédito e Faturas do mês.
 * Exibe faturas via `summarizeCardStatements` e permite cadastrar, editar,
 * inativar ou excluir cartões respeitando referências em lançamentos/recorrências.
 */

import { summarizeCardStatements, validateCard } from "../domain/cards.js";
import { formatCents, formatCentsForInput, parsePositiveBrlToCents } from "../domain/money.js";
import { DEFAULT_CARDS } from "../domain/types.js";
import { formatDateBr } from "../domain/dates.js";
import { canReconcile, reconcileDebit } from "../domain/settlements.js";

/** @typedef {import("../domain/contracts.js").AppState} AppState */
/** @typedef {import("../domain/contracts.js").CreditCard} CreditCard */

const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const pctFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/**
 * @template {keyof HTMLElementTagNameMap} Tag
 * @param {Tag} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[Tag]}
 */
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** @returns {string} */
function createCardId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `card_${globalThis.crypto.randomUUID()}`;
  }
  return `card_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * @param {string} month
 * @returns {string}
 */
function formatMonthLabel(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return month;
  const year = month.slice(0, 4);
  const idx = Number(month.slice(5, 7)) - 1;
  return `${MONTH_NAMES[idx]} de ${year}`;
}

/**
 * Aceita valores em reais >= 0 (0,00 representa "Sem limite definido").
 * @param {string} raw
 * @returns {number | null}
 */
function parseNonNegativeBrlToCents(raw) {
  const trimmed = raw.trim().replace(/^R\$\s*/i, "");
  if (!trimmed) return null;
  if (/^0+(?:[.,]0{1,2})?$/.test(trimmed)) return 0;
  return parsePositiveBrlToCents(trimmed);
}

/**
 * Converte string de dia (1..31) em inteiro estrito.
 * @param {string} raw
 * @returns {number | null}
 */
function parseDay(raw) {
  const trimmed = raw.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return null;
  const day = Number(trimmed);
  return Number.isInteger(day) && day >= 1 && day <= 31 ? day : null;
}

/**
 * @param {string} id
 * @param {string} labelText
 * @param {HTMLElement} control
 * @returns {HTMLLabelElement}
 */
function fieldLabel(id, labelText, control) {
  const label = el("label");
  label.htmlFor = id;
  label.textContent = labelText;
  control.id = id;
  label.append(control);
  return label;
}

/**
 * @param {AppState} state
 * @returns {CreditCard[]}
 */
function getEditableCards(state) {
  // As alterações usam map, filter ou spread. Preserve a referência durante a edição.
  return state.cards ?? DEFAULT_CARDS;
}

/**
 * Monta o painel de faturas e gestão de cartões de crédito.
 *
 * @param {{
 *   container: HTMLElement,
 *   todayIso: () => string,
 *   getState: () => AppState,
 *   getSelectedMonth: () => string,
 *   onStateChange: (nextState: AppState, statusMessage?: string) => boolean
 * }} options
 * @returns {{ render: () => void }}
 */
export function mountCardsPanel({ container, getState, getSelectedMonth, onStateChange, todayIso }) {
  /** @type {CreditCard | null} */
  let editingCard = null;
  /** @type {CreditCard | null} */
  let deactivateSuggestion = null;
  /** @type {string} */
  let feedbackStatus = "";
  /** @type {string} */
  let feedbackError = "";

  const root = el("section", "card cards-panel");

  // --- Cabeçalho e total das faturas ---
  const header = el("div", "cards-header");
  const titleWrap = el("div", "cards-title-wrap");
  const heading = el("h2", "", "Cartões de crédito");
  const monthSubtitle = el("p", "cards-subtitle");
  titleWrap.append(heading, monthSubtitle);

  const totalBox = el("div", "cards-total");
  totalBox.append(el("span", "cards-total-label", "Total das faturas no mês"));
  const totalValue = el("strong", "cards-total-value", formatCents(0));
  totalBox.append(totalValue);
  header.append(titleWrap, totalBox);

  const v1Note = el(
    "p",
    "cards-note",
    "O saldo mensal desconta a fatura inteira. Pagamentos conciliados reduzem o caixa e a dívida, sem entrar de novo nas despesas do mês. Compras após o fechamento entram na fatura seguinte.",
  );

  // --- Avisos / feedback ---
  const feedbackBox = el("div", "cards-feedback");
  feedbackBox.hidden = true;
  const feedbackMsg = el("p", "cards-feedback-msg");
  feedbackMsg.setAttribute("role", "status");
  const feedbackActionBtn = el("button", "cards-btn-secondary cards-btn-sm", "Marcar como inativo");
  feedbackActionBtn.type = "button";
  feedbackActionBtn.hidden = true;
  feedbackBox.append(feedbackMsg, feedbackActionBtn);

  // --- Lista de cardlets por cartão ---
  const grid = el("div", "cards-grid");

  // --- Formulário expansível de adicionar/editar cartão ---
  const formDetails = el("details", "cards-form-details");
  const formSummary = el("summary", "cards-form-summary", "Gerenciar / adicionar cartão");
  const form = el("form", "cards-form");
  form.noValidate = true;

  const nameInput = el("input");
  nameInput.type = "text";
  nameInput.placeholder = "Ex.: Nubank, Itaú Black";

  const limitInput = el("input");
  limitInput.type = "text";
  limitInput.inputMode = "decimal";
  limitInput.placeholder = "0,00 (sem limite)";
  limitInput.value = "0,00";

  const closingInput = el("input");
  closingInput.type = "number";
  closingInput.min = "1";
  closingInput.max = "31";
  closingInput.step = "1";
  closingInput.value = "25";

  const dueInput = el("input");
  dueInput.type = "number";
  dueInput.min = "1";
  dueInput.max = "31";
  dueInput.step = "1";
  dueInput.value = "5";

  const activeCheckbox = el("input");
  activeCheckbox.type = "checkbox";
  activeCheckbox.checked = true;
  const activeLabel = el("label", "cards-active-toggle");
  activeLabel.append(activeCheckbox, el("span", "", "Cartão ativo"));

  const fieldset = el("fieldset", "cards-form-grid");
  fieldset.append(
    fieldLabel("card-name", "Nome do cartão", nameInput),
    fieldLabel("card-limit", "Limite (R$, 0 = sem limite)", limitInput),
    fieldLabel("card-closing-day", "Dia de fechamento (1–31)", closingInput),
    fieldLabel("card-due-day", "Dia de vencimento (1–31)", dueInput),
    activeLabel,
  );

  const formError = el("div", "cards-form-error");
  formError.setAttribute("role", "alert");

  const formActions = el("div", "cards-form-actions");
  const saveBtn = el("button", "cards-btn-primary", "Salvar cartão");
  saveBtn.type = "submit";
  const cancelBtn = el("button", "cards-btn-secondary", "Cancelar");
  cancelBtn.type = "button";
  cancelBtn.hidden = true;
  formActions.append(saveBtn, cancelBtn);

  form.append(fieldset, formError, formActions);
  formDetails.append(formSummary, form);

  root.append(header, v1Note, feedbackBox, grid, formDetails);
  container.replaceChildren(root);

  function clearFormError() {
    formError.replaceChildren();
  }

  /** @param {string[]} messages */
  function showFormErrors(messages) {
    formError.replaceChildren(...messages.map((msg) => el("p", "", msg)));
  }

  function renderFeedback() {
    const text = feedbackError || feedbackStatus;
    feedbackBox.hidden = !text;
    feedbackBox.className = feedbackError ? "cards-feedback cards-feedback-error" : "cards-feedback";
    feedbackMsg.setAttribute("role", feedbackError ? "alert" : "status");
    feedbackMsg.textContent = text;
    feedbackActionBtn.hidden = deactivateSuggestion === null;
  }

  function resetForm() {
    editingCard = null;
    formSummary.textContent = "Gerenciar / adicionar cartão";
    saveBtn.textContent = "Salvar cartão";
    cancelBtn.hidden = true;
    nameInput.value = "";
    limitInput.value = "0,00";
    closingInput.value = "25";
    dueInput.value = "5";
    activeCheckbox.checked = true;
    clearFormError();
  }

  /** @param {CreditCard} card */
  function startEdit(card) {
    editingCard = card;
    deactivateSuggestion = null;
    feedbackError = "";
    feedbackStatus = "";
    renderFeedback();
    formSummary.textContent = `Editando: ${card.name}`;
    saveBtn.textContent = "Atualizar cartão";
    cancelBtn.hidden = false;
    nameInput.value = card.name;
    limitInput.value = formatCentsForInput(card.limitCents);
    closingInput.value = String(card.closingDay);
    dueInput.value = String(card.dueDay);
    activeCheckbox.checked = card.active;
    clearFormError();
    formDetails.open = true;
    nameInput.focus();
  }

  /** @param {CreditCard} card */
  function markCardInactive(card) {
    const state = getState();
    const cards = getEditableCards(state);
    const nextCards = cards.map((item) =>
      item.id === card.id ? { ...item, active: false } : item,
    );
    const msg = `Cartão "${card.name}" marcado como inativo.`;
    const saved = onStateChange({ ...state, cards: nextCards }, msg);
    if (saved) {
      deactivateSuggestion = null;
      feedbackError = "";
      feedbackStatus = msg;
      if (editingCard === card) {
        editingCard = nextCards.find((item) => item.id === card.id) ?? null;
        activeCheckbox.checked = false;
      }
      render();
    } else {
      feedbackError = "Não foi possível atualizar o cartão.";
      renderFeedback();
    }
  }

  /** @param {CreditCard} card */
  function tryDeleteCard(card) {
    const state = getState();
    const txCount = state.transactions.filter((tx) => tx.cardId === card.id).length;
    const ruleCount = (state.recurring ?? []).filter((rule) => rule.cardId === card.id).length;

    if (txCount > 0 || ruleCount > 0) {
      /** @type {string[]} */
      const reasons = [];
      if (txCount > 0) reasons.push(`${txCount} ${txCount === 1 ? "lançamento" : "lançamentos"}`);
      if (ruleCount > 0) reasons.push(`${ruleCount} ${ruleCount === 1 ? "recorrência" : "recorrências"}`);

      feedbackStatus = "";
      feedbackError = `Não é possível excluir "${card.name}" porque ele está vinculado a ${reasons.join(" e ")}.`;
      if (card.active) feedbackError += " Marque-o como inativo se não quiser mais usá-lo.";
      deactivateSuggestion = card.active ? card : null;
      renderFeedback();
      return;
    }

    if (!window.confirm(`Excluir o cartão "${card.name}"?`)) return;

    const cards = getEditableCards(state);
    const nextCards = cards.filter((item) => item.id !== card.id);
    const msg = `Cartão "${card.name}" excluído.`;
    const saved = onStateChange({ ...state, cards: nextCards }, msg);
    if (saved) {
      if (editingCard === card) resetForm();
      deactivateSuggestion = null;
      feedbackError = "";
      feedbackStatus = msg;
      render();
    } else {
      feedbackError = "Não foi possível salvar a exclusão do cartão.";
      renderFeedback();
    }
  }

  feedbackActionBtn.addEventListener("click", () => {
    if (deactivateSuggestion && getEditableCards(getState()).includes(deactivateSuggestion)) {
      markCardInactive(deactivateSuggestion);
    }
  });

  cancelBtn.addEventListener("click", () => {
    resetForm();
    formDetails.open = false;
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    clearFormError();

    /** @type {string[]} */
    const parseErrors = [];
    const name = nameInput.value.trim();
    const limitCents = parseNonNegativeBrlToCents(limitInput.value);
    const closingDay = parseDay(closingInput.value);
    const dueDay = parseDay(dueInput.value);
    const active = activeCheckbox.checked;

    if (limitCents === null) {
      parseErrors.push("Informe um limite válido em R$ (use 0,00 para sem limite).");
    }
    if (closingDay === null) {
      parseErrors.push("Dia de fechamento deve ser um número inteiro entre 1 e 31.");
    }
    if (dueDay === null) {
      parseErrors.push("Dia de vencimento deve ser um número inteiro entre 1 e 31.");
    }
    if (parseErrors.length > 0) {
      showFormErrors(parseErrors);
      return;
    }

    const state = getState();
    const cards = getEditableCards(state);
    const existing = editingCard;
    // Uma restauração pode substituir até um cartão que tenha o mesmo ID.
    if (existing && !cards.includes(existing)) {
      showFormErrors(["A lista de cartões mudou. Cancele esta edição e abra o cartão novamente."]);
      return;
    }

    /** @type {CreditCard} */
    const candidate = {
      id: existing ? existing.id : createCardId(),
      name,
      limitCents: /** @type {number} */ (limitCents),
      closingDay: /** @type {number} */ (closingDay),
      dueDay: /** @type {number} */ (dueDay),
      active,
    };

    const validation = validateCard(candidate);
    if (!validation.ok) {
      showFormErrors(validation.errors);
      return;
    }

    const nextCards = existing
      ? cards.map((item) => (item.id === existing.id ? candidate : item))
      : [...cards, candidate];

    const msg = existing
      ? `Cartão "${candidate.name}" atualizado.`
      : `Cartão "${candidate.name}" adicionado.`;

    const saved = onStateChange({ ...state, cards: nextCards }, msg);
    if (!saved) {
      showFormErrors(["Não foi possível salvar o cartão. Verifique o alerta do aplicativo."]);
      return;
    }

    resetForm();
    formDetails.open = false;
    deactivateSuggestion = null;
    feedbackError = "";
    feedbackStatus = msg;
    render();
  });

  /**
   * @param {AppState} state
   * @param {string} month
   * @param {import("../domain/cards.js").CardStatementItem} item
   */
  function settlementPanel(state, month, item) {
    const panel = el("details", "settlement");
    panel.append(el("summary", "", item.remainingCents ? "Conciliar pagamento" : "Ver pagamentos"));
    const notice = el("p", "cards-over-limit");
    notice.setAttribute("role", "alert");
    const accounts = new Map(state.accounts.map(account => [account.id, account.name]));
    /** @param {AppState["transactions"][number]} tx */
    const label = tx => [formatDateBr(tx.date), accounts.get(tx.accountId), tx.description, formatCents(tx.amountCents)].join(" · ");

    /** @param {string} id @param {boolean} undo */
    function change(id, undo) {
      try {
        if (getState() !== state) throw new RangeError("Os dados mudaram. Reabra o painel.");
        const next = reconcileDebit(state, id, undo ? null : { cardId: item.cardId, month }, todayIso());
        const debit = state.transactions.find(tx => tx.id === id);
        if (!debit) return;
        const effect = undo
          ? "A saída volta a contar como despesa. O lançamento será mantido."
          : "O débito já existe em conta. A baixa reduz a dívida sem contar outra despesa.";
        if (!window.confirm(`${undo ? "Desfazer" : "Confirmar"} conciliação de ${item.name} — ${formatMonthLabel(month)}?\n${label(debit)}\n${effect}`)) return;
        const message = undo ? "Conciliação desfeita." : "Pagamento conciliado.";
        if (!onStateChange(next, message)) {
          notice.textContent = "Não foi possível salvar. Confira o aviso no início da página.";
        }
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        notice.textContent = error.message;
      }
    }

    panel.addEventListener("toggle", () => {
      if (!panel.open) return;
      const content = el("div", "settlement-content");
      const linked = state.transactions.filter(tx =>
        tx.settlement?.cardId === item.cardId && tx.settlement.month === month);
      for (const tx of linked) {
        const undo = el("button", "unsettle cards-btn-secondary cards-btn-sm", "Desfazer conciliação");
        undo.type = "button";
        undo.setAttribute("aria-label", `Desfazer conciliação: ${label(tx)}`);
        undo.addEventListener("click", () => change(tx.id, true));
        content.append(el("span", "", label(tx)), undo);
      }
      if (item.remainingCents) {
        content.append(el("p", "cards-note", "Selecione uma saída já registrada em conta. Se faltar, use Lançar → Saída e volte aqui. Cada débito vale por inteiro."));
        const select = el("select");
        select.setAttribute("aria-label", "Saída para conciliar com " + item.name);
        select.add(new Option("Escolha o débito", ""));
        const today = todayIso();
        const options = state.transactions.filter(tx => canReconcile(tx, today) && tx.amountCents <= item.remainingCents);
        options.sort((a, b) => b.date.localeCompare(a.date));
        for (const tx of options) select.add(new Option(label(tx), tx.id));
        const confirm = el("button", "settle", "Conciliar débito");
        confirm.type = "button";
        confirm.disabled = true;
        select.addEventListener("change", () => { confirm.disabled = !select.value; });
        confirm.addEventListener("click", () => change(select.value, false));
        if (options.length) content.append(select, confirm);
        else content.append(el("span", "", "Nenhuma saída livre até hoje com valor dentro do saldo da fatura."));
      }
      notice.textContent = "";
      content.append(notice);
      panel.querySelector(".settlement-content")?.remove();
      panel.append(content);
    });
    return panel;
  }

  function render() {
    const state = getState();
    const month = getSelectedMonth();
    /** @type {Set<string>} */
    const openStatements = new Set();
    let focusedStatement;
    for (const panel of grid.querySelectorAll("details")) {
      const statement = panel.dataset.statement;
      if (statement === undefined) continue;
      if (panel.hasAttribute("open")) openStatements.add(statement);
      if (panel.contains(document.activeElement)) focusedStatement = statement;
    }
    const effectiveCards = getEditableCards(state);
    if (deactivateSuggestion && !effectiveCards.includes(deactivateSuggestion)) {
      deactivateSuggestion = null;
      feedbackError = "";
    }
    const realCardsById = new Map(effectiveCards.map((card) => [card.id, card]));

    monthSubtitle.textContent = `Faturas de ${formatMonthLabel(month)}`;
    renderFeedback();

    /** @type {ReturnType<typeof summarizeCardStatements>} */
    let summary;
    try {
      summary = summarizeCardStatements(state.transactions, month, effectiveCards);
    } catch {
      totalValue.textContent = "—";
      grid.replaceChildren(
        el("p", "cards-over-limit", "Não foi possível calcular o total das faturas (valor fora do limite seguro)."),
      );
      return;
    }

    totalValue.textContent = formatCents(summary.totalCents);

    if (summary.byCard.length === 0) {
      grid.replaceChildren(
        el("p", "cards-empty", "Nenhum cartão cadastrado. Abra \"Gerenciar / adicionar cartão\" abaixo."),
      );
      return;
    }

    const frag = document.createDocumentFragment();
    /** @type {HTMLElement | null} */
    let focusTarget = null;
    for (const item of summary.byCard) {
      const realCard = realCardsById.get(item.cardId);
      const cardlet = el("article", `cardlet${item.active ? "" : " cardlet-inactive"}`);

      const top = el("div", "cardlet-top");
      const info = el("div", "cardlet-info");
      info.append(
        el("strong", "cardlet-name", item.name),
        el("span", "cardlet-dates", `Fecha dia ${item.closingDay} · Vence dia ${item.dueDay}`),
      );
      const statusBadge = el(
        "span",
        `cardlet-badge ${item.active ? "cardlet-badge-active" : "cardlet-badge-inactive"}`,
        realCard ? (item.active ? "Ativo" : "Inativo") : "Removido",
      );
      top.append(info, statusBadge);

      const spentRow = el("div", "cardlet-row");
      spentRow.append(
        el("span", "cardlet-label", "Valor da fatura"),
        el("strong", "cardlet-amount", formatCents(item.spentCents)),
      );
      cardlet.append(top, spentRow);
      if (realCard && item.spentCents > 0) {
        const status = item.remainingCents === 0 ? "Quitada" : item.paidCents ? "Parcial" : "Em aberto";
        const panel = settlementPanel(state, month, item);
        const statement = `${month}/${item.cardId}`;
        panel.dataset.statement = statement;
        panel.open = openStatements.has(statement);
        if (focusedStatement === statement) focusTarget = panel.querySelector("summary");
        cardlet.append(
          el("span", "cardlet-label", "Pago " + formatCents(item.paidCents)),
          el("strong", item.remainingCents === 0 ? "settlement-balance settlement-paid" : "settlement-balance", status + " · Restante " + formatCents(item.remainingCents)),
          panel,
        );
      }

      if (item.limitCents === 0) {
        const noLimit = el("p", "cardlet-no-limit", "Sem limite definido");
        cardlet.append(noLimit);
      } else {
        const limitRow = el("div", "cardlet-row cardlet-row-compact");
        limitRow.append(
          el("span", "cardlet-label", "Limite"),
          el("span", "cardlet-val", formatCents(item.limitCents)),
        );

        const clampedPct = Math.max(0, Math.min(100, item.utilizationPct));
        const isOver = item.availableCents < 0;
        const track = el("div", "cardlet-track");
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-label", `Uso do limite de ${item.name}: ${pctFormatter.format(item.utilizationPct)}%`);
        track.setAttribute("aria-valuenow", String(clampedPct));
        track.setAttribute("aria-valuemin", "0");
        track.setAttribute("aria-valuemax", "100");
        const fill = el("div", `cardlet-fill${isOver ? " cardlet-fill-over" : ""}`);
        fill.style.width = `${clampedPct}%`;
        track.append(fill);

        const availRow = el("div", "cardlet-row cardlet-row-compact");
        availRow.append(
          el("span", "cardlet-label", `${pctFormatter.format(item.utilizationPct)}% usado`),
          el(
            "span",
            `cardlet-val${isOver ? " cards-over-limit" : ""}`,
            `Disponível considerando só esta fatura: ${formatCents(item.availableCents)}`,
          ),
        );

        cardlet.append(limitRow, track, availRow);
      }

      if (realCard) {
        const actions = el("div", "cardlet-actions");
        const editBtn = el("button", "cards-btn-secondary cards-btn-sm", "Editar");
        editBtn.type = "button";
        editBtn.addEventListener("click", () => startEdit(realCard));

        const deleteBtn = el("button", "cards-btn-danger cards-btn-sm", "Excluir");
        deleteBtn.type = "button";
        deleteBtn.addEventListener("click", () => tryDeleteCard(realCard));

        actions.append(editBtn, deleteBtn);
        cardlet.append(actions);
      } else {
        cardlet.append(
          el("p", "cardlet-removed-note", "Compras vinculadas a um cartão removido continuam somadas na fatura."),
        );
      }

      frag.append(cardlet);
    }

    grid.replaceChildren(frag);
    focusTarget?.focus({ preventScroll: true });
  }

  render();

  return { render };
}
