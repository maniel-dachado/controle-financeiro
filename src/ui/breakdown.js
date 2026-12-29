import { monthlyEntries } from "../domain/dashboard.js";
import { formatCents } from "../domain/money.js";
import { formatDateBr } from "../domain/dates.js";
import { DEFAULT_CARDS } from "../domain/types.js";

/**
 * @param {import("../domain/contracts.js").AppState} state
 * @param {import("../domain/contracts.js").Transaction[]} matching
 * @param {string} month
 * @param {import("../domain/ledger.js").MonthlyCardSummary} monthly
 */
export function bindBreakdown(state, matching, month, monthly) {
  const dialog = /** @type {HTMLDialogElement} */ (document.getElementById("breakdown"));
  if (!dialog) return;
  if (dialog.open) dialog.close();
  // Ativar os atalhos apenas depois que o histórico estiver disponível.
  for (const [id, key, label] of [
    ["total-income", "income", "Entradas"],
    ["total-expense", "account", "Em conta"],
    ["total-card-bill", "card", "Faturas"],
  ]) {
    const value = document.getElementById(id);
    const tile = value?.parentElement;
    if (!value || !tile || tile.tagName !== "DIV") continue;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.breakdown = key;
    const caption = document.createElement("span");
    caption.textContent = label + " ↗";
    button.append(caption, value);
    tile.replaceWith(button);
  }
  const groups = new Map([
    ["all", { name: "Saldo do mês", cents: monthly.netBalanceCents }],
    ["income", { name: "Entradas", cents: monthly.incomeCents }],
    ["account", { name: "Despesas em conta", cents: monthly.accountExpenseCents }],
    ["card", { name: "Faturas", cents: monthly.cardStatementCents }],
  ]);
  for (const button of document.querySelectorAll("button[data-breakdown]")) {
    if (!(button instanceof window.HTMLButtonElement)) continue;
    button.setAttribute("aria-haspopup", "dialog");
    button.onclick = () => {
      const key = button.dataset.breakdown ?? "";
      const group = groups.get(key);
      if (!group) return;
      const cards = state.cards ?? DEFAULT_CARDS;
      const entries = monthlyEntries(matching, month, cards, key);
      const [year, mm] = month.split("-");
      const title = dialog.querySelector("h2");
      const amount = dialog.querySelector("strong");
      const note = dialog.querySelector("p");
      const list = dialog.querySelector("ul");
      if (!title || !amount || !note || !list) return;
      title.textContent = group.name + " · " + mm + "/" + year;
      amount.textContent = formatCents(group.cents);
      note.textContent = entries.length
        ? "Filtros atuais. Compras no cartão entram no mês da fatura."
        : "Nenhum lançamento para este mês e estes filtros.";
      list.replaceChildren();
      const accounts = new Map(state.accounts.map(a => [a.id, a.name]));
      const names = new Map(cards.map(c => [c.id, c.name]));
      for (const tx of entries) {
        const row = document.createElement("li");
        const title = document.createElement("span");
        title.textContent = tx.description;
        const meta = document.createElement("small");
        const source = tx.cardId ? names.get(tx.cardId) : accounts.get(tx.accountId);
        meta.textContent = [formatDateBr(tx.date), source].join(" · ");
        title.append(meta);
        const value = document.createElement("b");
        value.className = tx.type;
        value.textContent = (tx.type === "income" ? "+ " : "− ") + formatCents(tx.amountCents);
        row.append(title, value);
        list.append(row);
      }
      dialog.showModal();
    };
  }
}
