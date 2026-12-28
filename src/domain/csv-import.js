import { isId, isTimestamp, validateTransaction } from "./types.js";

/**
 * @typedef {import("./types.js").AppState} AppState
 * @typedef {import("./types.js").Transaction} Transaction
 * @typedef {Pick<Transaction, "date" | "description" | "type" | "amountCents"> & {line: number, category: string}} CsvRow
 * @typedef {{line: number, reason: string}} RejectedRow
 * @typedef {{validRows: CsvRow[], rejectedRows: RejectedRow[]}} ParsedStatement
 * @typedef {CsvRow & {categoryId: string, duplicate: boolean, fallback: boolean}} ImportRow
 * @typedef {{rows: ImportRow[], rejectedRows: RejectedRow[]}} ImportPreview
 */

/** @param {string} text */
function normalize(text) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

/** @param {Pick<Transaction, "date" | "amountCents" | "description">} row */
function duplicateKey(row) {
  return JSON.stringify([row.date, row.amountCents, normalize(row.description)]);
}

/**
 * @param {AppState} state
 * @param {string} accountId
 */
function requireAccount(state, accountId) {
  if (!state.accounts.some((account) => account.id === accountId)) {
    throw new Error("Selecione uma conta válida para importar.");
  }
}

/**
 * Uma coincidência é um aviso. A decisão de incluir a linha cabe a quem revisa.
 * @param {ParsedStatement} parsed
 * @param {AppState} state
 * @param {string} accountId
 * @returns {ImportPreview}
 */
export function prepareImport(parsed, state, accountId) {
  requireAccount(state, accountId);
  const seen = new Set(state.transactions.map(duplicateKey));

  /** @type {Map<string, string>} */
  const categories = new Map();
  for (const item of state.categories) {
    const key = `${item.kind}:${normalize(item.name)}`;
    // Nomes ambíguos também exigem escolha manual.
    categories.set(key, categories.has(key) ? "" : item.id);
  }

  const rows = parsed.validRows.map((row) => {
    const key = duplicateKey(row);
    const duplicate = seen.has(key);
    seen.add(key);

    const name = normalize(row.category ?? "");
    const categoryKey = `${row.type}:${name}`;
    let categoryId = categories.get(categoryKey) ?? "";
    let fallback = false;
    if (categoryKey === "income:outros" && !categories.has(categoryKey)) {
      categoryId = categories.get("income:renda extra") ?? "";
      fallback = Boolean(categoryId);
    }
    return { ...row, categoryId, duplicate, fallback };
  });
  return { rows, rejectedRows: parsed.rejectedRows };
}

/**
 * Converte somente as linhas confirmadas. O chamador fornece IDs e horários.
 * @param {Array<Pick<import("./types.js").Transaction, "date" | "description" | "type" | "amountCents" | "categoryId">>} rows
 * @param {import("./types.js").AppState} state
 * @param {string} accountId
 * @param {() => {id: string, createdAt: string}} factory
 * @returns {import("./types.js").Transaction[]}
 */
export function buildTransactions(rows, state, accountId, factory) {
  requireAccount(state, accountId);
  const kinds = new Map(state.categories.map((item) => [item.id, item.kind]));
  const ids = new Set(state.transactions.map((tx) => tx.id));
  return rows.map(({ date, description, type, amountCents, categoryId }) => {
    const tx = {
      accountId, categoryId, date, type, amountCents,
      description: typeof description === "string" ? description.trim() : "",
    };
    if (kinds.get(categoryId) !== type || !validateTransaction(tx).ok) {
      throw new Error("Revise os dados e as categorias dos lançamentos selecionados.");
    }
    const { id, createdAt } = factory();
    if (!isId(id) || !isTimestamp(createdAt) || ids.has(id)) {
      throw new Error("Não foi possível identificar os novos lançamentos.");
    }
    ids.add(id);
    return { ...tx, id, createdAt };
  });
}
