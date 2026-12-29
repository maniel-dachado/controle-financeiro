import { DEFAULT_CARDS, isId, isTimestamp, isValidIsoDate } from "./types.js";
import { isValidMonth } from "./budgets.js";
import { computeStatementMonth } from "./cards.js";

/**
 * @typedef {import("./contracts.js").MonthlyRule} MonthlyRule
 * @typedef {import("./contracts.js").Transaction} Transaction
 * @typedef {import("./contracts.js").AppState} AppState
 */

/**
 * Calcula o mês final inclusivo (YYYY-MM) dado a data inicial e o total de parcelas/meses.
 * O lançamento inicial conta como a primeira ocorrência (totalMonths = 1 => mês de startDate).
 * @param {string} startDate
 * @param {number} totalMonths
 * @returns {string}
 */
export function computeEndMonth(startDate, totalMonths) {
  if (!isValidIsoDate(startDate)) {
    throw new RangeError("Data inicial inválida para recorrência.");
  }
  if (typeof totalMonths !== "number" || !Number.isInteger(totalMonths) || totalMonths < 1) {
    throw new RangeError("Total de meses deve ser um inteiro maior ou igual a 1.");
  }
  const year = Number(startDate.slice(0, 4));
  const month = Number(startDate.slice(5, 7));
  const totalIndex = year * 12 + (month - 1) + (totalMonths - 1);
  const endYear = Math.floor(totalIndex / 12);
  const endMonth = (totalIndex % 12) + 1;
  if (endYear > 9999) {
    throw new RangeError("Mês final da recorrência fora do intervalo suportado.");
  }
  return `${String(endYear).padStart(4, "0")}-${String(endMonth).padStart(2, "0")}`;
}

/**
 * Determina o mês final inclusivo efetivo de uma regra (ou null se indeterminada).
 * @param {MonthlyRule} rule
 * @returns {string | null}
 */
function ruleEndMonth(rule) {
  /** @type {string | null} */
  let end = null;
  if (rule.endMonth !== undefined) {
    if (!isValidMonth(rule.endMonth)) {
      throw new RangeError("Mês final da recorrência inválido.");
    }
    end = rule.endMonth;
  }
  if (rule.totalMonths !== undefined) {
    const computed = computeEndMonth(rule.date, rule.totalMonths);
    end = end === null || computed < end ? computed : end;
  }
  return end;
}

/**
 * Monta um lançamento a partir da regra preservando campos opcionais de pagamento/cartão.
 * @param {MonthlyRule} rule
 * @param {Pick<Transaction, "id" | "createdAt">} metadata
 * @param {string} date
 * @param {AppState["cards"]} cards
 * @returns {Transaction}
 */
function buildEntry(rule, metadata, date, cards) {
  /** @type {Transaction} */
  const entry = {
    id: metadata.id,
    createdAt: metadata.createdAt,
    date,
    type: rule.type,
    description: rule.description,
    amountCents: rule.amountCents,
    accountId: rule.accountId,
    categoryId: rule.categoryId,
  };
  if (rule.paymentMethod === "credit_card" && rule.cardId) {
    const cardList = cards ?? DEFAULT_CARDS;
    const card = cardList.find((item) => item.id === rule.cardId);
    entry.paymentMethod = "credit_card";
    entry.cardId = rule.cardId;
    entry.statementMonth = computeStatementMonth(date, card ? card.closingDay : DEFAULT_CARDS[0].closingDay);
  } else if (rule.paymentMethod === "account") {
    entry.paymentMethod = "account";
  }
  return entry;
}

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
 * @param {Pick<Transaction, "id" | "createdAt"> | null} entryMetadata
 * @returns {AppState}
 */
export function resolveOccurrence(state, ruleId, entryMetadata) {
  const rules = state.recurring ?? [];
  const rule = rules.find((item) => item.id === ruleId);
  if (!rule) throw new Error("Recorrência não encontrada.");
  const end = ruleEndMonth(rule);
  if (end !== null && rule.through >= end) {
    throw new Error("Recorrência já encerrada.");
  }
  const date = dueDate(rule);
  const through = date.slice(0, 7);
  const finished = through === "9999-12" || (end !== null && through >= end);
  const recurring = finished
    ? rules.filter((item) => item.id !== ruleId)
    : rules.map((item) => item.id === ruleId ? { ...item, through } : item);
  if (entryMetadata === null) return { ...state, recurring };

  const { id, createdAt } = entryMetadata;
  if (!isId(id) || !isTimestamp(createdAt) || state.transactions.some((tx) => tx.id === id)) {
    throw new Error("Identificação inválida ou repetida para o novo lançamento.");
  }
  const total = state.transactions.reduce(
    (sum, tx) => tx.type === rule.type ? sum + tx.amountCents : sum, rule.amountCents
  );
  if (!Number.isSafeInteger(total)) {
    throw new RangeError("O total das recorrências ultrapassa o limite seguro em centavos.");
  }
  const entry = buildEntry(rule, entryMetadata, date, state.cards);
  return { ...state, recurring, transactions: [...state.transactions, entry] };
}

/**
 * Atualiza as recorrências até a data civil local, inclusive. Cada lançamento
 * que já existia no início da operação cobre no máximo uma ocorrência.
 * @param {AppState} state
 * @param {string} today
 * @param {() => Pick<Transaction, "id" | "createdAt">} factory
 * @returns {AppState}
 */
export function applyDue(state, today, factory) {
  if (!isValidIsoDate(today)) throw new RangeError("Data de referência inválida.");
  const rules = state.recurring ?? [];
  const hasWork = rules.some((rule) => {
    const end = ruleEndMonth(rule);
    if (end !== null && rule.through >= end) return true;
    return dueDate(rule) <= today;
  });
  if (!hasWork) return state;

  /** @param {Pick<MonthlyRule, "accountId" | "type" | "description" | "amountCents" | "paymentMethod" | "cardId">} item */
  function signature(item) {
    const text = item.description.normalize("NFD").replace(/\p{M}/gu, "")
      .toLowerCase().trim().replace(/\s+/g, " ");
    return JSON.stringify([
      item.accountId,
      item.type,
      text,
      item.amountCents,
      item.paymentMethod ?? "account",
      item.cardId ?? "",
    ]);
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
    const end = ruleEndMonth(rule);
    const { type, amountCents } = rule;
    const base = signature(rule);
    let through = rule.through;
    // O mês avança a cada passo e o dia de referência permanece o da regra.
    while (through < currentMonth && (end === null || through < end)) {
      const date = dueDate({ ...rule, through });
      if (date > today) break;
      const nextMonth = date.slice(0, 7);
      if (end !== null && nextMonth > end) break;
      through = nextMonth;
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
      const metadata = factory();
      if (!isId(metadata.id) || ids.has(metadata.id) || !isTimestamp(metadata.createdAt)) {
        throw new Error("Identificação inválida ou repetida para o novo lançamento.");
      }
      ids.add(metadata.id);
      transactions.push(buildEntry(rule, metadata, date, state.cards));
    }
    if (through !== "9999-12" && (end === null || through < end)) {
      recurring.push(through === rule.through ? rule : { ...rule, through });
    }
  }
  return { ...state, transactions, recurring };
}
