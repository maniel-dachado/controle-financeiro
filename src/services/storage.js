/**
 * Camada isolada de persistência local (localStorage).
 * Se um dia você migrar para SQLite ou API, só troca este arquivo.
 */

import {
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
  SCHEMA_VERSION,
} from "../domain/types.js";
import { exportStateJson, parseBackupJson } from "./backup.js";

export { parseBackupJson };

const STORAGE_KEY = "controle-financeiro:state";
/** @type {string | null | undefined} */
let lastRead;

export class StorageConflictError extends Error {}

/**
 * @returns {import("../domain/types.js").AppState}
 */
export function createEmptyState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    accounts: [...DEFAULT_ACCOUNTS],
    categories: [...DEFAULT_CATEGORIES],
    transactions: [],
    budgets: [],
  };
}

/**
 * Só inicia uma conta vazia quando não há dados. Em caso de erro,
 * a interface deve bloquear a gravação para preservar o conteúdo original.
 * @returns {import("../domain/types.js").AppState}
 */
export function loadState() {
  // Uma leitura com erro nunca autoriza substituir os dados em disco.
  lastRead = undefined;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw === null) {
    lastRead = null;
    return createEmptyState();
  }

  const { state, rejectedCount } = parseBackupJson(raw);
  if (rejectedCount) {
    throw new Error("Dados locais inválidos ou incompatíveis.");
  }
  lastRead = raw;
  return state;
}

/**
 * Evita gravar ou exportar uma versão que outra aba já alterou.
 * @param {import("../domain/types.js").AppState} state
 * @returns {string}
 */
export function serializeCurrentState(state) {
  const next = exportStateJson(state);
  if (window.localStorage.getItem(STORAGE_KEY) !== lastRead) {
    throw new StorageConflictError("Os dados mudaram em outra aba. Recarregue a página antes de tentar novamente.");
  }
  return next;
}

/** @param {import("../domain/types.js").AppState} state */
export function saveState(state) {
  const next = serializeCurrentState(state);
  window.localStorage.setItem(STORAGE_KEY, next);
  lastRead = next;
}

