/**
 * Funções puras para cartões de crédito e cálculo de faturas (sem DOM, rede ou storage).
 */
import { DEFAULT_CARDS, isValidIsoDate } from "./types.js";

/**
 * @typedef {import("./contracts.js").CreditCard} CreditCard
 * @typedef {import("./contracts.js").Transaction} Transaction
 */

const MONTH_RE = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Valida os dados de um cartão de crédito.
 * @param {Partial<CreditCard>} card
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateCard(card) {
  const errors = [];

  if (!card || typeof card !== "object") {
    return { ok: false, errors: ["Dados do cartão inválidos."] };
  }
  if (typeof card.name !== "string" || !card.name.trim()) {
    errors.push("Nome do cartão é obrigatório.");
  }
  if (typeof card.limitCents !== "number" || !Number.isSafeInteger(card.limitCents) || card.limitCents < 0) {
    errors.push("Limite deve ser um inteiro seguro maior ou igual a zero.");
  }
  if (typeof card.closingDay !== "number" || !Number.isInteger(card.closingDay) ||
      card.closingDay < 1 || card.closingDay > 31) {
    errors.push("Dia de fechamento deve ser um inteiro entre 1 e 31.");
  }
  if (typeof card.dueDay !== "number" || !Number.isInteger(card.dueDay) ||
      card.dueDay < 1 || card.dueDay > 31) {
    errors.push("Dia de vencimento deve ser um inteiro entre 1 e 31.");
  }
  if (typeof card.active !== "boolean") {
    errors.push("Status ativo do cartão deve ser booleano.");
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/**
 * Calcula o mês da fatura (YYYY-MM) para uma compra na data informada.
 * Compras no dia de fechamento ou antes entram no mesmo mês;
 * compras após o dia de fechamento entram no mês seguinte.
 * @param {string} dateStr
 * @param {number} closingDay
 * @returns {string}
 */
export function computeStatementMonth(dateStr, closingDay) {
  if (!isValidIsoDate(dateStr)) {
    throw new RangeError("Data inválida para cálculo de fatura (use YYYY-MM-DD).");
  }
  if (typeof closingDay !== "number" || !Number.isInteger(closingDay) || closingDay < 1 || closingDay > 31) {
    throw new RangeError("Dia de fechamento deve ser um inteiro entre 1 e 31.");
  }

  let year = Number(dateStr.slice(0, 4));
  let month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));

  if (day > closingDay) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  if (year > 9999) {
    throw new RangeError("Mês da fatura fora do intervalo suportado.");
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

/**
 * Resolve o mês de fatura efetivo de uma transação no cartão.
 * @param {Transaction} tx
 * @param {Map<string, CreditCard>} cardMap
 * @returns {string}
 */
export function resolveStatementMonth(tx, cardMap) {
  if (typeof tx.statementMonth === "string" && MONTH_RE.test(tx.statementMonth)) {
    return tx.statementMonth;
  }
  const fallbackDay = DEFAULT_CARDS[0].closingDay;
  const card = tx.cardId ? cardMap.get(tx.cardId) : undefined;
  return computeStatementMonth(tx.date, card ? card.closingDay : fallbackDay);
}

/**
 * @typedef {{
 *   cardId: string,
 *   name: string,
 *   limitCents: number,
 *   closingDay: number,
 *   dueDay: number,
 *   active: boolean,
 *   spentCents: number,
 *   paidCents: number,
 *   remainingCents: number,
 *   availableCents: number,
 *   utilizationPct: number
 * }} CardStatementItem
 */

/**
 * @typedef {{
 *   month: string,
 *   totalCents: number,
 *   byCardId: Record<string, number>,
 *   byCard: CardStatementItem[]
 * }} CardStatementsSummary
 */

/**
 * Resume as faturas de cartão de crédito para um determinado mês (YYYY-MM).
 * @param {Transaction[]} transactions
 * @param {string} month
 * @param {CreditCard[]} [cards]
 * @returns {CardStatementsSummary}
 */
export function summarizeCardStatements(transactions, month, cards = DEFAULT_CARDS) {
  /** @type {Map<string, CreditCard>} */
  const cardMap = new Map(cards.map((card) => [card.id, card]));
  /** @type {Map<string, number>} */
  const spentMap = new Map();
  /** @type {Map<string, number>} */
  const paidMap = new Map();
  let totalCents = 0;

  for (const tx of transactions) {
    if (tx.settlement?.month === month) {
      const id = tx.settlement.cardId;
      const paid = (paidMap.get(id) ?? 0) + tx.amountCents;
      if (!Number.isSafeInteger(paid)) throw new RangeError("Pagamentos fora do intervalo seguro.");
      paidMap.set(id, paid);
    }
    if (tx.type !== "expense" || tx.paymentMethod !== "credit_card") continue;
    if (resolveStatementMonth(tx, cardMap) !== month) continue;

    const cardId = tx.cardId ?? DEFAULT_CARDS[0].id;
    const nextCardTotal = (spentMap.get(cardId) ?? 0) + tx.amountCents;
    totalCents += tx.amountCents;
    if (!Number.isSafeInteger(nextCardTotal) || !Number.isSafeInteger(totalCents)) {
      throw new RangeError("Total da fatura fora do intervalo seguro de centavos.");
    }
    spentMap.set(cardId, nextCardTotal);
  }

  /** @type {CardStatementItem[]} */
  const byCard = [];
  /** @type {Set<string>} */
  const seen = new Set();

  for (const card of cards) {
    seen.add(card.id);
    const spentCents = spentMap.get(card.id) ?? 0;
    const paidCents = paidMap.get(card.id) ?? 0;
    // Um filtro de categoria pode trazer a baixa sem todas as compras.
    const remainingCents = Math.max(0, spentCents - paidCents);
    const availableCents = card.limitCents > 0 ? card.limitCents - remainingCents : 0;
    const utilizationPct = card.limitCents > 0
      ? Math.round((remainingCents / card.limitCents) * 10000) / 100
      : 0;
    byCard.push({
      cardId: card.id,
      name: card.name,
      limitCents: card.limitCents,
      closingDay: card.closingDay,
      dueDay: card.dueDay,
      active: card.active,
      spentCents,
      paidCents,
      remainingCents,
      availableCents,
      utilizationPct,
    });
  }

  // Garante que compras vinculadas a cartões removidos continuem visíveis no total.
  for (const [cardId, spentCents] of spentMap) {
    if (seen.has(cardId)) continue;
    const paidCents = paidMap.get(cardId) ?? 0;
    byCard.push({
      cardId,
      name: "Cartão removido",
      limitCents: 0,
      closingDay: DEFAULT_CARDS[0].closingDay,
      dueDay: DEFAULT_CARDS[0].dueDay,
      active: false,
      spentCents,
      paidCents,
      remainingCents: Math.max(0, spentCents - paidCents),
      availableCents: 0,
      utilizationPct: 0,
    });
  }

  return {
    month,
    totalCents,
    byCardId: Object.fromEntries(spentMap),
    byCard,
  };
}
