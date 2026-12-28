import { formatCents } from "../domain/money.js";

/**
 * @param {import("../domain/types.js").AppState} state
 * @param {(id: string) => void} onDelete
 */
export function renderTransactionList(state, onDelete) {
  const list = /** @type {HTMLUListElement} */ (document.getElementById("tx-list"));
  if (!state.transactions.length) {
    const empty = document.createElement("li");
    empty.className = "tx-empty";
    empty.textContent = "Nenhum lançamento para os filtros atuais.";
    list.replaceChildren(empty);
    return;
  }

  const categories = new Map(state.categories.map((item) => [item.id, item.name]));
  const accounts = new Map(state.accounts.map((item) => [item.id, item.name]));
  const sorted = [...state.transactions].sort((a, b) =>
    b.date.localeCompare(a.date) || Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
  const rows = document.createDocumentFragment();

  for (const tx of sorted) {
    const row = document.createElement("li");
    row.className = "tx-row";
    const details = document.createElement("div");
    details.className = "tx-details";
    const description = document.createElement("span");
    description.className = "tx-description";
    description.textContent = tx.description;

    // A data do lançamento é civil. Evite deslocá-la ao converter para o fuso local.
    const date = tx.date.split("-").reverse().join("/");
    const category = categories.get(tx.categoryId) ?? "Categoria desconhecida";
    const account = accounts.get(tx.accountId) ?? "Conta desconhecida";
    const meta = document.createElement("span");
    meta.className = "tx-meta";
    meta.textContent = [date, category, account].join(" · ");
    details.append(description, meta);

    const amount = document.createElement("span");
    amount.className = `tx-amount ${tx.type}`;
    const sign = tx.type === "income" ? "+" : "−";
    amount.textContent = `${sign} ${formatCents(tx.amountCents)}`;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "tx-delete";
    button.textContent = "Excluir";
    button.setAttribute("aria-label", `Excluir ${tx.description} de ${date}, ${amount.textContent}`);
    button.addEventListener("click", () => onDelete(tx.id));

    row.append(details, amount, button);
    rows.append(row);
  }
  list.replaceChildren(rows);
}
