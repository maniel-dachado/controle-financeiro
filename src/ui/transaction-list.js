import { formatCents } from "../domain/money.js";
import { DEFAULT_CARDS } from "../domain/types.js";

/**
 * @param {string} month "YYYY-MM"
 * @returns {string} "MM/AAAA"
 */
function formatMonthShort(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return month;
  const [y, m] = month.split("-");
  return `${m}/${y}`;
}

/**
 * @param {import("../domain/types.js").AppState} state
 * @param {(id: string) => void} onDelete
 * @param {(id: string) => void} [onEdit]
 */
export function renderTransactionList(state, onDelete, onEdit) {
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
  const cards = new Map((state.cards ?? DEFAULT_CARDS).map((item) => [item.id, item.name]));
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

    let originLabel = accounts.get(tx.accountId) ?? "Conta desconhecida";
    if (tx.settlement) {
      const { cardId, month } = tx.settlement;
      originLabel += ` · Pagamento de ${cards.get(cardId)} · fatura ${formatMonthShort(month)}`;
    } else if (tx.paymentMethod === "credit_card") {
      const cardName = (tx.cardId && cards.get(tx.cardId)) || "Cartão de crédito";
      originLabel = tx.statementMonth
        ? `${cardName} (fatura ${formatMonthShort(tx.statementMonth)})`
        : `${cardName} (crédito)`;
    }

    const meta = document.createElement("span");
    meta.className = "tx-meta";
    meta.textContent = [date, category, originLabel].join(" · ");
    details.append(description, meta);

    const amount = document.createElement("span");
    amount.className = `tx-amount ${tx.type}`;
    const sign = tx.type === "income" ? "+" : "−";
    amount.textContent = `${sign} ${formatCents(tx.amountCents)}`;

    const actions = document.createElement("div");
    actions.className = "tx-actions";
    if (tx.settlement) {
      actions.textContent = "Conciliado · Desfaça em Cartões";
      row.append(details, amount, actions);
      rows.append(row);
      continue;
    }

    if (onEdit) {
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "tx-edit";
      editBtn.textContent = "Editar";
      editBtn.setAttribute("aria-label", `Editar ${tx.description} de ${date}, ${amount.textContent}`);
      editBtn.addEventListener("click", () => onEdit(tx.id));
      actions.append(editBtn);
    }

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "tx-delete";
    deleteBtn.textContent = "Excluir";
    deleteBtn.setAttribute("aria-label", `Excluir ${tx.description} de ${date}, ${amount.textContent}`);
    deleteBtn.addEventListener("click", () => onDelete(tx.id));
    actions.append(deleteBtn);

    row.append(details, amount, actions);
    rows.append(row);
  }
  list.replaceChildren(rows);
}
