/**
 * Funções puras de cálculo financeiro (sem DOM, sem localStorage, sem rede).
 * Regra invariante: balanceCents === incomeCents - expenseCents.
 */
import { DEFAULT_CARDS, validateTransaction } from "./types.js";
import { computeStatementMonth, summarizeCardStatements } from "./cards.js";
import { validateSettlements } from "./settlements.js";

/**
 * @typedef {import("./contracts.js").Transaction} Transaction
 * @typedef {import("./contracts.js").CreditCard} CreditCard
 * @typedef {import("./contracts.js").AppState} AppState
 * @typedef {{ month?: string, type?: Transaction["type"] | "", categoryId?: string }} TransactionFilters
 */

/**
 * Filtra transações por mês ("YYYY-MM") e, opcionalmente, tipo e categoria.
 * @param {Transaction[]} transactions
 * @param {TransactionFilters} filters
 * @returns {Transaction[]}
 */
export function filterTransactions(transactions, filters = {}) {
  const { month = "", type = "", categoryId = "" } = filters;

  return transactions.filter((tx) => {
    if (month && tx.date.slice(0, 7) !== month) return false;
    if (type && tx.type !== type) return false;
    if (categoryId && tx.categoryId !== categoryId) return false;
    return true;
  });
}

/**
 * @typedef {{
 *   incomeCents: number,
 *   expenseCents: number,
 *   balanceCents: number,
 *   expenseByCategoryCents: Record<string, number>
 * }} TransactionSummary
 */

/**
 * Calcula entradas, saídas, saldo e despesas agrupadas por categoria.
 * @param {Transaction[]} transactions
 * @returns {TransactionSummary}
 */
export function summarizeTransactions(transactions) {
  let incomeCents = 0;
  let expenseCents = 0;
  /** @type {Map<string, number>} */
  const byCategory = new Map();

  for (const tx of transactions) {
    if (tx.type === "income") {
      incomeCents += tx.amountCents;
    } else if (tx.type === "expense" && !tx.settlement) {
      expenseCents += tx.amountCents;
      byCategory.set(tx.categoryId, (byCategory.get(tx.categoryId) ?? 0) + tx.amountCents);
    }
  }

  if (!Number.isSafeInteger(incomeCents) || !Number.isSafeInteger(expenseCents)) {
    throw new RangeError("Total fora do intervalo seguro de centavos.");
  }
  return {
    incomeCents,
    expenseCents,
    balanceCents: incomeCents - expenseCents,
    expenseByCategoryCents: Object.fromEntries(byCategory),
  };
}

/**
 * Atualiza um lançamento de forma imutável preservando id e createdAt e revalidando.
 * @param {AppState} state
 * @param {string} id
 * @param {Partial<Omit<Transaction, "id" | "createdAt">>} patch
 * @returns {{ ok: true, state: AppState } | { ok: false, errors: string[] }}
 */
export function updateTransaction(state, id, patch) {
  if (!patch || typeof patch !== "object") {
    return { ok: false, errors: ["Dados da atualização inválidos."] };
  }
  const index = state.transactions.findIndex((tx) => tx.id === id);
  if (index === -1) {
    return { ok: false, errors: ["Lançamento não encontrado."] };
  }

  const existing = state.transactions[index];
  if (existing.settlement || patch.settlement) {
    return { ok: false, errors: ["Desfaça a conciliação no painel de cartões antes de editar."] };
  }
  /** @type {Transaction} */
  const updated = {
    ...existing,
    ...patch,
    id: existing.id,
    createdAt: existing.createdAt,
  };

  if (updated.paymentMethod !== "credit_card") {
    if (patch.cardId === undefined) delete updated.cardId;
    if (patch.statementMonth === undefined) delete updated.statementMonth;
  }

  const validation = validateTransaction(updated);
  if (!validation.ok) return validation;

  if (updated.paymentMethod === "credit_card" && updated.cardId) {
    const shouldRecompute = patch.statementMonth === undefined && (
      updated.date !== existing.date ||
      updated.cardId !== existing.cardId ||
      updated.paymentMethod !== existing.paymentMethod ||
      !updated.statementMonth
    );
    if (shouldRecompute) {
      const cardList = state.cards ?? DEFAULT_CARDS;
      const card = cardList.find((item) => item.id === updated.cardId);
      if (!card || (!card.active && existing.cardId !== card.id)) {
        return { ok: false, errors: ["Selecione um cartão de crédito ativo."] };
      }
      try {
        updated.statementMonth = computeStatementMonth(updated.date, card.closingDay);
      } catch {
        return { ok: false, errors: ["Mês da fatura fora do intervalo suportado."] };
      }
    }
  }

  const transactions = state.transactions.slice();
  transactions[index] = updated;
  try {
    validateSettlements(transactions, state.cards);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { ok: false, errors: [error.message] };
  }

  const totals = { income: 0, expense: 0 };
  for (const tx of transactions) {
    totals[tx.type] += tx.amountCents;
  }
  if (!Number.isSafeInteger(totals.income) || !Number.isSafeInteger(totals.expense)) {
    return { ok: false, errors: ["Total fora do intervalo seguro de centavos."] };
  }

  return { ok: true, state: { ...state, transactions } };
}

/**
 * @typedef {{
 *   incomeCents: number,
 *   accountExpenseCents: number,
 *   cardStatementCents: number,
 *   totalExpenseCents: number,
 *   netBalanceCents: number
 * }} MonthlyCardSummary
 */

/**
 * Resume um mês (YYYY-MM) evitando dupla contagem no cartão:
 * - accountExpenseCents: saídas fora do cartão cuja data pertence ao mês
 * - cardStatementCents: compras no cartão cuja fatura (statementMonth) vence no mês
 * - netBalanceCents: incomeCents - accountExpenseCents - cardStatementCents
 * @param {Transaction[]} transactions
 * @param {string} month
 * @param {CreditCard[]} [cards]
 * @returns {MonthlyCardSummary}
 */
export function summarizeMonthlyWithCards(transactions, month, cards = DEFAULT_CARDS) {
  let incomeCents = 0;
  let accountExpenseCents = 0;

  for (const tx of transactions) {
    if (tx.date.slice(0, 7) !== month) continue;
    if (tx.type === "income") {
      incomeCents += tx.amountCents;
    } else if (tx.type === "expense" && tx.paymentMethod !== "credit_card" && !tx.settlement) {
      accountExpenseCents += tx.amountCents;
    }
  }

  const { totalCents: cardStatementCents } = summarizeCardStatements(transactions, month, cards);
  const totalExpenseCents = accountExpenseCents + cardStatementCents;
  const netBalanceCents = incomeCents - totalExpenseCents;

  if (!Number.isSafeInteger(incomeCents) || !Number.isSafeInteger(accountExpenseCents) ||
      !Number.isSafeInteger(cardStatementCents) || !Number.isSafeInteger(totalExpenseCents) ||
      !Number.isSafeInteger(netBalanceCents)) {
    throw new RangeError("Total mensal fora do intervalo seguro de centavos.");
  }

  return {
    incomeCents,
    accountExpenseCents,
    cardStatementCents,
    totalExpenseCents,
    netBalanceCents,
  };
}
