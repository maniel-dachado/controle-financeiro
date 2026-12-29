/**
 * Funções puras para gerenciamento de categorias personalizadas.
 */
import { isId } from "./types.js";

/**
 * @typedef {import("./contracts.js").Category} Category
 * @typedef {import("./contracts.js").TransactionType} TransactionType
 * @typedef {import("./contracts.js").AppState} AppState
 */

/**
 * Normaliza nome de categoria para comparação sem diferenciar caixa, acentos ou espaços extras.
 * @param {unknown} name
 * @returns {string}
 */
export function normalizeCategoryName(name) {
  if (typeof name !== "string") return "";
  return name
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

/**
 * Gera um identificador determinístico único a partir do nome normalizado.
 * @param {string} normalized
 * @param {Category[]} existing
 * @returns {string}
 */
function buildCategoryId(normalized, existing) {
  const slug = normalized.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "item";
  const base = `cat_custom_${slug}`;
  const usedIds = new Set(existing.map((item) => item.id));
  if (!usedIds.has(base) && isId(base)) return base;

  let suffix = 2;
  while (usedIds.has(`${base}_${suffix}`)) suffix += 1;
  return `${base}_${suffix}`;
}

/**
 * Valida e cria uma nova categoria personalizada evitando duplicatas no mesmo tipo.
 * @param {Category[]} existing
 * @param {{ name?: unknown, kind?: unknown, id?: unknown }} input
 * @returns {{ ok: true, category: Category } | { ok: false, errors: string[] }}
 */
export function createCustomCategory(existing, input) {
  const errors = [];
  if (!input || typeof input !== "object") {
    return { ok: false, errors: ["Dados da categoria inválidos."] };
  }

  const displayName = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  const normalized = normalizeCategoryName(displayName);
  if (!normalized) {
    errors.push("Nome da categoria é obrigatório.");
  }

  const kind = input.kind;
  if (kind !== "income" && kind !== "expense") {
    errors.push("Tipo da categoria deve ser 'income' ou 'expense'.");
  }

  if (normalized && (kind === "income" || kind === "expense")) {
    const duplicate = existing.some(
      (item) => item.kind === kind && normalizeCategoryName(item.name) === normalized
    );
    if (duplicate) {
      errors.push("Já existe uma categoria com esse nome para este tipo.");
    }
  }

  let id = "";
  if (input.id !== undefined) {
    if (!isId(input.id)) {
      errors.push("Identificador de categoria inválido.");
    } else if (existing.some((item) => item.id === input.id)) {
      errors.push("Identificador de categoria já está em uso.");
    } else {
      id = input.id;
    }
  } else if (normalized) {
    id = buildCategoryId(normalized, existing);
  }

  if (errors.length > 0 || (kind !== "income" && kind !== "expense")) {
    return { ok: false, errors };
  }
  return { ok: true, category: { id, name: displayName, kind } };
}

/**
 * Verifica se uma categoria pode ser removida sem deixar referências órfãs.
 * @param {AppState} state
 * @param {string} categoryId
 * @returns {{ ok: true } | { ok: false, reasons: string[] }}
 */
export function canDeleteCategory(state, categoryId) {
  const reasons = [];

  if (state.transactions.some((tx) => tx.categoryId === categoryId)) {
    reasons.push("Categoria possui lançamentos vinculados.");
  }
  if (state.budgets.some((budget) => budget.categoryId === categoryId)) {
    reasons.push("Categoria possui orçamentos configurados.");
  }
  if ((state.recurring ?? []).some((rule) => rule.categoryId === categoryId)) {
    reasons.push("Categoria possui recorrências vinculadas.");
  }

  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
}
