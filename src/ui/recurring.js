import { dueDate, resolveOccurrence } from "../domain/recurring.js";
import { formatDateBr } from "../domain/dates.js";
import { formatCents } from "../domain/money.js";
import { StorageConflictError } from "../services/storage.js";

/** @param {string} text @param {() => void} action */
function actionButton(text, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.addEventListener("click", action);
  return button;
}

/**
 * @typedef {import("../domain/contracts.js").AppState} AppState
 * @param {AppState} state
 * @param {(next: AppState) => void} save
 */
export function renderRecurring(state, save) {
  const list = /** @type {HTMLElement} */ (document.getElementById("recurrences"));
  const alert = /** @type {HTMLElement} */ (document.getElementById("app-alert"));
  list.replaceChildren();
  if (!state.recurring?.length) return;
  const title = document.createElement("h2");
  title.textContent = "Lançamentos mensais";
  const help = document.createElement("p");
  help.textContent = "O app registra os vencidos ao abrir. Se o dia não existir, usa o último dia do mês.";
  list.append(title, help);
  /** @param {AppState} next @param {string} feedback */
  function commit(next, feedback) {
    try {
      save(next);
      alert.textContent = feedback;
    } catch (cause) {
      alert.textContent = cause instanceof StorageConflictError ? cause.message : "Não foi possível atualizar o lançamento mensal.";
    }
  }
  for (const rule of state.recurring) {
    const date = dueDate(rule);
    const amount = formatCents(rule.amountCents);
    const label = rule.description + " · " + (rule.type === "expense" ? "− " : "+ ") + amount;
    const item = document.createElement("div");
    const info = document.createElement("span");
    info.textContent = label + " · Próxima data " + formatDateBr(date);
    item.append(info, actionButton("Pular mês", () => {
      if (window.confirm("Pular " + rule.description + " de " + formatDateBr(date) + "?")) {
        commit(resolveOccurrence(state, rule.id, null), "Mês pulado. Os próximos continuam agendados.");
      }
    }), actionButton("Encerrar", () => {
      if (window.confirm("Encerrar a repetição de " + rule.description + "? O histórico será preservado.")) {
        commit({ ...state, recurring: state.recurring?.filter(r => r.id !== rule.id) }, "Repetição encerrada.");
      }
    }));
    list.append(item);
  }
}
