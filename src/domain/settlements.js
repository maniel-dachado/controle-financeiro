import { DEFAULT_CARDS, SCHEMA_VERSION, isValidIsoDate } from "./types.js";
import { resolveStatementMonth } from "./cards.js";

/** @typedef {import("./contracts.js").AppState} AppState */
/** @typedef {import("./contracts.js").Transaction} Transaction */

// Clientes v1 descartariam o vínculo ao salvar. Só promover snapshots com baixas.
export const SETTLEMENT_VERSION = 2;

/** @param {Transaction} tx @param {string} today */
export function canReconcile(tx, today) {
  return tx.type === "expense" && tx.paymentMethod !== "credit_card" &&
    !tx.settlement && tx.date <= today;
}

/**
 * Validar sempre sobre o histórico completo, inclusive ao editar ou excluir
 * uma compra. Filtros do painel podem ocultar um dos lados do pagamento.
 * @param {Transaction[]} transactions
 * @param {AppState["cards"]} cards
 */
export function validateSettlements(transactions, cards = DEFAULT_CARDS) {
  if (!transactions.some(tx => tx.settlement !== undefined)) return;
  const index = new Map(cards.map(card => [card.id, card]));
  /** @type {Map<string, bigint>} */
  const balances = new Map();
  for (const tx of transactions) {
    const link = tx.settlement;
    if (link !== undefined) {
      if (!link || !index.has(link.cardId) || typeof link.month !== "string" ||
          !/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(link.month) ||
          tx.type !== "expense" || tx.paymentMethod === "credit_card" ||
          !Number.isSafeInteger(tx.amountCents) || tx.amountCents <= 0) {
        throw new RangeError("Pagamento de fatura inválido.");
      }
      const key = JSON.stringify([link.cardId, link.month]);
      balances.set(key, (balances.get(key) ?? 0n) - BigInt(tx.amountCents));
    } else if (tx.paymentMethod === "credit_card" && tx.type === "expense") {
      const key = JSON.stringify([tx.cardId, resolveStatementMonth(tx, index)]);
      balances.set(key, (balances.get(key) ?? 0n) + BigInt(tx.amountCents));
    }
  }
  for (const balance of balances.values()) {
    if (balance < 0n) {
      throw new RangeError("Pagamentos excedem a fatura. Confira o valor ou desfaça a conciliação antes de alterar a compra.");
    }
  }
}

/**
 * Uma saída pode quitar apenas uma fatura. null desfaz sem apagar o débito.
 * @param {AppState} state
 * @param {string} id
 * @param {NonNullable<Transaction["settlement"]> | null} target
 * @param {string} today
 */
export function reconcileDebit(state, id, target, today) {
  const matches = state.transactions.filter(tx => tx.id === id);
  if (matches.length !== 1 || !isValidIsoDate(today)) throw new RangeError("Débito ou data inválida.");
  const [debit] = matches;
  if (target === null ? !debit.settlement : !canReconcile(debit, today)) {
    throw new RangeError("Débito indisponível para esta operação.");
  }
  const replacement = { ...debit };
  if (target !== null) replacement.settlement = { ...target };
  else delete replacement.settlement;
  const transactions = state.transactions.map(tx => tx === debit ? replacement : tx);
  validateSettlements(transactions, state.cards);
  const schemaVersion = transactions.some(tx => tx.settlement) ? SETTLEMENT_VERSION : SCHEMA_VERSION;
  return { ...state, schemaVersion, transactions };
}
