import { isValidMonth, monthlyExpenses, updateBudget } from "../domain/budgets.js";
import { formatCents } from "../domain/money.js";

// A restauração de backup substitui o catálogo, mesmo se o mês for o mesmo.
/**
 * @type {{
 *   month: string,
 *   categories: import("../domain/types.js").Category[],
 *   drafts: Map<string, string>,
 *   focusId?: string
 * } | undefined}
 */
let currentEditor;

/** @param {import("../domain/budgets.js").MonthlyExpense} item */
function renderInfo(item) {
  const info = document.createElement("div");
  info.className = "budget-info";
  const name = document.createElement("strong");
  name.textContent = item.name;
  const status = document.createElement("span");
  status.className = "budget-status";
  status.textContent = `Gasto de ${formatCents(item.spent)} · `;
  info.append(name, status);
  if (item.limit === undefined) {
    status.textContent += "Sem limite";
    return info;
  }
  status.textContent += item.exceeded
    ? `Excesso de ${formatCents(item.difference)}`
    : `Restam ${formatCents(item.difference)}`;
  if (item.exceeded) status.classList.add("expense");
  const progress = document.createElement("progress");
  progress.value = item.progress;
  progress.setAttribute("aria-label", `Limite utilizado em ${item.name}`);
  info.append(progress);
  return info;
}

/**
 * @param {import("../domain/types.js").AppState} state
 * @param {string} month
 * @param {(budgets: import("../domain/types.js").Budget[]) => boolean} onSave
 */
export function renderBudgets(state, month, onSave) {
  const container = /** @type {HTMLDivElement} */ (document.getElementById("budgets"));
  if (!isValidMonth(month)) {
    currentEditor = undefined;
    container.textContent = "Selecione um mês para consultar e editar os limites.";
    return;
  }

  if (currentEditor?.month !== month || currentEditor.categories !== state.categories) {
    currentEditor = { month, categories: state.categories, drafts: new Map() };
  }
  const editor = currentEditor;
  /** @type {HTMLInputElement | undefined} */
  let focusTarget;
  const rows = document.createDocumentFragment();
  const error = /** @type {HTMLParagraphElement} */ (document.getElementById("budget-error"));
  const status = /** @type {HTMLParagraphElement} */ (document.getElementById("budget-status"));
  for (const item of monthlyExpenses(state, month)) {
    const row = document.createElement("div");
    row.className = "budget-row";
    const form = document.createElement("form");
    form.className = "budget-form";
    const label = document.createElement("label");
    label.textContent = "Limite (R$)";
    const input = document.createElement("input");
    input.inputMode = "decimal";
    input.placeholder = "Sem limite";
    input.setAttribute("aria-label", `Limite (R$) para ${item.name}`);
    if (item.limit !== undefined) {
      const digits = String(item.limit).padStart(3, "0");
      input.defaultValue = `${digits.slice(0, -2)},${digits.slice(-2)}`;
    }
    const draft = editor.drafts.get(item.id);
    if (draft !== undefined) input.value = draft;
    input.addEventListener("input", () => {
      if (input.value === input.defaultValue) editor.drafts.delete(item.id);
      else editor.drafts.set(item.id, input.value);
    });
    if (editor.focusId === item.id) focusTarget = input;
    label.append(input);
    const button = document.createElement("button");
    button.type = "submit";
    button.textContent = "Salvar";
    button.setAttribute("aria-label", `Salvar limite de ${item.name}`);
    form.append(label, button);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      error.textContent = "";
      status.textContent = "";
      const budgets = updateBudget(state, month, item.id, input.value);
      if (budgets === null) {
        error.textContent = `Limite inválido em ${item.name}. Use 0 ou um valor como 150,90.`;
        input.focus();
        return;
      }
      // onSave reconstrói as linhas de forma síncrona após a gravação.
      editor.drafts.delete(item.id);
      editor.focusId = item.id;
      if (!onSave(budgets)) {
        editor.drafts.set(item.id, input.value);
        input.focus();
      }
      delete editor.focusId;
    });
    row.append(renderInfo(item), form);
    rows.append(row);
  }
  if (rows.childElementCount) container.replaceChildren(rows);
  else container.textContent = "Não há categorias de saída para definir limites.";
  focusTarget?.focus({ preventScroll: true });
}
