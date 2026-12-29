import { formatDateBr } from "../domain/dates.js";
import { formatCents, parsePositiveBrlToCents } from "../domain/money.js";
import { planLimit, projectCash } from "../domain/plan.js";

/** @param {string} text */
function readAmount(text) {
  return /^0+([,.]0{1,2})?$/.test(text.trim()) ? 0 : parsePositiveBrlToCents(text);
}

/**
 * @param {() => import("../domain/contracts.js").AppState} getState
 * @param {() => string} todayIso
 */
export function setupPlan(getState, todayIso) {
  const panel = /** @type {HTMLDetailsElement | null} */ (document.querySelector("#plan"));
  if (!panel) return () => {};
  const date = /** @type {HTMLInputElement} */ (panel.querySelector("#plan-date"));
  const bill = /** @type {HTMLInputElement} */ (panel.querySelector("#plan-bill"));
  const reserve = /** @type {HTMLInputElement} */ (panel.querySelector("#plan-reserve"));
  const result = /** @type {HTMLElement} */ (panel.querySelector("#plan-result"));
  const list = /** @type {HTMLElement} */ (panel.querySelector("#plan-items"));

  function refresh() {
    if (!panel?.open) return;
    const today = todayIso();
    date.min = today;
    date.max = planLimit(today);
    const billCents = readAmount(bill.value);
    const reserveCents = readAmount(reserve.value.trim() || "0");
    list.replaceChildren();
    result.replaceChildren();
    const state = getState();
    if (!state) {
      result.textContent = "Aguardando os lançamentos.";
      return;
    }
    if (!date.value || billCents === null || reserveCents === null) {
      result.textContent = "Escolha a data e informe valores válidos em reais. Use 0 para faturas já pagas.";
      return;
    }
    try {
      const plan = projectCash(state, today, date.value, billCents, reserveCents);
      /** @type {[string, number][]} */
      const rows = [
        ["Saldo em conta até hoje", plan.cashCents],
        ["Despesas previstas", -plan.scheduledCents],
        ["Faturas informadas", -billCents],
        ["Reserva", -reserveCents],
      ];
      for (const [label, cents] of rows) {
        const line = document.createElement("div");
        const value = document.createElement("b");
        value.textContent = formatCents(cents);
        line.append(label, value);
        result.append(line);
      }
      const total = document.createElement("strong");
      const deficit = plan.availableCents < 0;
      total.textContent = (deficit ? "Déficit estimado " : "Sobra estimada ") + formatCents(plan.availableCents);
      if (deficit) total.className = "expense";
      result.append(total);
      for (const tx of plan.items) {
        const item = document.createElement("li");
        item.textContent = [formatDateBr(tx.date), tx.description, formatCents(tx.amountCents)].join(" · ");
        list.append(item);
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      result.textContent = error.message;
    }
  }

  panel.addEventListener("toggle", refresh);
  panel.addEventListener("input", refresh);
  return refresh;
}
