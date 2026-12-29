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
  /** @type {import("../domain/contracts.js").Transaction[] | undefined} */
  let previousTransactions;
  let previousDate = "";
  let needsReview = false;
  bill.addEventListener("input", () => { needsReview = false; });

  function refresh() {
    const state = getState();
    // Mudanças no histórico usam novos objetos para os lançamentos alterados.
    // Não tente adivinhar qual parte de um débito já estava na fatura manual.
    if (state && bill.value && previousTransactions) {
      let changed = previousDate !== date.value;
      if (!changed && previousTransactions !== state.transactions) {
        const before = previousTransactions.filter(tx => tx.type === "expense");
        const after = state.transactions.filter(tx => tx.type === "expense");
        changed = before.length !== after.length || before.some((tx, i) => tx !== after[i]);
      }
      if (changed) {
        bill.value = "";
        needsReview = true;
      }
    }
    previousDate = date.value;
    previousTransactions = state?.transactions;
    if (!previousDate) needsReview = false;
    if (!panel?.open) return;
    const today = todayIso();
    date.min = today;
    date.max = planLimit(today);
    const billCents = readAmount(bill.value);
    const reserveCents = readAmount(reserve.value.trim() || "0");
    const invalidDate = Boolean(date.value) && !date.validity.valid;
    date.setAttribute("aria-invalid", String(invalidDate));
    bill.setAttribute("aria-invalid", String(Boolean(bill.value.trim()) && billCents === null));
    reserve.setAttribute("aria-invalid", String(reserveCents === null));
    list.replaceChildren();
    result.replaceChildren();
    if (!state) {
      result.textContent = "Aguardando os lançamentos.";
      return;
    }
    if (!date.value) {
      result.textContent = "Escolha a data até a qual deseja planejar.";
      return;
    }
    if (invalidDate) {
      result.textContent = `Escolha uma data de ${formatDateBr(date.min)} a ${formatDateBr(date.max)}.`;
      return;
    }
    if (billCents === null) {
      result.textContent = needsReview
        ? "As despesas ou a data mudaram. Informe novamente o que falta pagar das faturas. Se já pagou tudo, digite 0."
        : "Informe o valor das faturas em reais. Digite 0 se não houver faturas a pagar.";
      return;
    }
    if (reserveCents === null) {
      result.textContent = "Informe um valor válido em reais para a reserva.";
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
        line.append(label + " ", value);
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
