import { isId, isTimestamp, isValidIsoDate } from "./types.js";
import { isValidMonth } from "./budgets.js";

/**
 * @typedef {import("./contracts.js").MonthlyRule} MonthlyRule
 * @typedef {import("./contracts.js").AppState} AppState
 */

/**
 * Mantém o dia original mesmo depois de um mês mais curto.
 * @param {MonthlyRule} rule
 * @returns {string}
 */
export function dueDate(rule) {
  if (!isValidIsoDate(rule.date) || !isValidMonth(rule.through) ||
      rule.through < rule.date.slice(0, 7) || rule.through === "9999-12") {
    throw new RangeError("Período de recorrência inválido.");
  }
  const [year, month] = rule.through.split("-").map(Number);
  const next = new Date(0);
  // Dia zero do mês seguinte ao vencimento identifica o último dia disponível.
  next.setUTCFullYear(year, month + 1, 0);
  next.setUTCDate(Math.min(Number(rule.date.slice(-2)), next.getUTCDate()));
  return next.toISOString().slice(0, 10);
}

/**
 * Resolve apenas o próximo mês. Sem metadados, pula a ocorrência sem lançamento.
 * @param {AppState} state
 * @param {string} ruleId
 * @param {Pick<import("./contracts.js").Transaction, "id" | "createdAt"> | null} entryMetadata
 * @returns {AppState}
 */
export function resolveOccurrence(state, ruleId, entryMetadata) {
  const rules = state.recurring ?? [];
  const rule = rules.find((item) => item.id === ruleId);
  if (!rule) throw new Error("Recorrência não encontrada.");
  const date = dueDate(rule);
  const through = date.slice(0, 7);
  const recurring = through === "9999-12"
    ? rules.filter((item) => item.id !== ruleId)
    : rules.map((item) => item.id === ruleId ? { ...item, through } : item);
  if (entryMetadata === null) return { ...state, recurring };

  const { id, createdAt } = entryMetadata;
  if (!isId(id) || !isTimestamp(createdAt) || state.transactions.some((tx) => tx.id === id)) {
    throw new Error("Identificação inválida ou repetida para o novo lançamento.");
  }
  const { type, description, amountCents, accountId, categoryId } = rule;
  const total = state.transactions.reduce(
    (sum, tx) => tx.type === type ? sum + tx.amountCents : sum, amountCents
  );
  if (!Number.isSafeInteger(total)) {
    throw new RangeError("O total das recorrências ultrapassa o limite seguro em centavos.");
  }
  const entry = { id, createdAt, date, type, description, amountCents, accountId, categoryId };
  return { ...state, recurring, transactions: [...state.transactions, entry] };
}

/**
 * Atualiza as recorrências até a data civil local, inclusive. Cada lançamento
 * que já existia no início da operação cobre no máximo uma ocorrência.
 * @param {AppState} state
 * @param {string} today
 * @param {() => Pick<import("./contracts.js").Transaction, "id" | "createdAt">} factory
 * @returns {AppState}
 */
export function applyDue(state, today, factory) {
  if (!isValidIsoDate(today)) throw new RangeError("Data de referência inválida.");
  const rules = state.recurring ?? [];
  if (!rules.some((rule) => dueDate(rule) <= today)) return state;

  /** @param {Pick<MonthlyRule, "accountId" | "type" | "description" | "amountCents">} item */
  function signature(item) {
    const text = item.description.normalize("NFD").replace(/\p{M}/gu, "")
      .toLowerCase().trim().replace(/\s+/g, " ");
    return JSON.stringify([item.accountId, item.type, text, item.amountCents]);
  }

  /** @type {Map<string, number>} */
  const matches = new Map();
  /** @type {Set<string>} */
  const ids = new Set();
  const totals = { income: 0, expense: 0 };
  for (const tx of state.transactions) {
    ids.add(tx.id);
    totals[tx.type] += tx.amountCents;
    const key = tx.date + signature(tx);
    matches.set(key, (matches.get(key) ?? 0) + 1);
  }

  const transactions = state.transactions.slice();
  /** @type {MonthlyRule[]} */
  const recurring = [];
  const currentMonth = today.slice(0, 7);
  for (const rule of rules) {
    const { accountId, type, description, amountCents, categoryId } = rule;
    const base = signature(rule);
    let through = rule.through;
    // O mês avança a cada passo e o dia de referência permanece o da regra.
    while (through < currentMonth) {
      const date = dueDate({ ...rule, through });
      if (date > today) break;
      through = date.slice(0, 7);
      const key = date + base;
      const count = matches.get(key) ?? 0;
      if (count) {
        matches.set(key, count - 1);
        continue;
      }

      totals[type] += amountCents;
      if (!Number.isSafeInteger(totals[type])) {
        throw new RangeError("O total das recorrências ultrapassa o limite seguro em centavos.");
      }
      const { id, createdAt } = factory();
      if (!isId(id) || ids.has(id) || !isTimestamp(createdAt)) {
        throw new Error("Identificação inválida ou repetida para o novo lançamento.");
      }
      ids.add(id);
      transactions.push({ id, createdAt, accountId, type, description, amountCents, categoryId, date });
    }
    if (through !== "9999-12") {
      recurring.push(through === rule.through ? rule : { ...rule, through });
    }
  }
  return { ...state, transactions, recurring };
}
