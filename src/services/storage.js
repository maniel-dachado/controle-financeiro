/**
 * Camada isolada de persistência local (localStorage).
 * Se um dia você migrar para SQLite ou API, só troca este arquivo.
 */

import {
  DEFAULT_ACCOUNTS,
  DEFAULT_CATEGORIES,
  SCHEMA_VERSION,
} from "../domain/types.js";
import { exportStateJson, isValidTheme, parseBackupJson } from "./backup.js";
import { siteSupabase } from "./supabase-public.js";

export { parseBackupJson };

const STORAGE_KEY = "controle-financeiro:state";
export const THEME_STORAGE_KEY = "controle-financeiro:theme";
export const SUPABASE_CONFIG_KEY = "controle-financeiro:supabase-config";
/** @type {string | null | undefined} */
let lastRead;

/**
 * @typedef {import("./backup.js").ThemePreference} ThemePreference
 * @typedef {import("./backup.js").BackupState} BackupState
 * @typedef {{ url: string, anonKey: string }} SupabasePublicConfig
 */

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
 * @returns {BackupState}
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
 * @param {BackupState} state
 * @returns {string}
 */
export function serializeCurrentState(state) {
  const next = exportStateJson(state);
  if (window.localStorage.getItem(STORAGE_KEY) !== lastRead) {
    throw new StorageConflictError("Os dados mudaram em outra aba. Recarregue a página antes de tentar novamente.");
  }
  return next;
}

/** @param {BackupState} state */
export function saveState(state) {
  const next = serializeCurrentState(state);
  window.localStorage.setItem(STORAGE_KEY, next);
  lastRead = next;
}

/**
 * Carrega a preferência de tema diretamente do localStorage (mesmo antes do estado).
 * @returns {ThemePreference}
 */
export function loadTheme() {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidTheme(raw) ? raw : "system";
  } catch {
    return "system";
  }
}

/**
 * @param {ThemePreference} theme
 */
export function saveTheme(theme) {
  if (!isValidTheme(theme)) {
    throw new Error("Preferência de tema inválida. Use 'light', 'dark' ou 'system'.");
  }
  window.localStorage.setItem(THEME_STORAGE_KEY, theme);
}

/**
 * Extrai o claim `role` de um JWT caso a chave seja um JWT de 3 partes.
 * Retorna null se não for JWT (ex.: chave publishable `sb_publishable_...`).
 * @param {string} token
 * @returns {string | null}
 */
function readJwtRole(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded = JSON.parse(globalThis.atob(padded));
    return decoded && typeof decoded === "object" && typeof decoded.role === "string"
      ? decoded.role
      : null;
  } catch {
    return null;
  }
}

/**
 * Valida estritamente a configuração pública do Supabase.
 * Aceita apenas URL HTTPS e chave pública (anon/publishable).
 * Rejeita explicitamente tokens `service_role` e chaves secretas (`sb_secret_`).
 * @param {unknown} input
 * @returns {SupabasePublicConfig}
 */
export function validateSupabaseConfig(input) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Configuração do Supabase inválida.");
  }
  const record = /** @type {Record<string, unknown>} */ (input);
  if (typeof record.url !== "string" || typeof record.anonKey !== "string") {
    throw new Error("Informe a URL do projeto e a anon key pública do Supabase.");
  }

  const trimmedUrl = record.url.trim().replace(/\/+$/, "");
  /** @type {URL} */
  let parsedUrl;
  try {
    parsedUrl = new URL(trimmedUrl);
  } catch {
    throw new Error("URL do projeto Supabase inválida.");
  }
  if (parsedUrl.protocol !== "https:") {
    throw new Error("A URL do Supabase deve usar HTTPS.");
  }
  if (parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash) {
    throw new Error("Informe apenas a URL base HTTPS do projeto Supabase.");
  }

  const anonKey = record.anonKey.trim();
  if (anonKey.length < 20 || /\s/.test(anonKey)) {
    throw new Error("A anon key pública do Supabase é inválida.");
  }
  if (/^sb_secret_/i.test(anonKey)) {
    throw new Error("Chave secreta (sb_secret_) não pode ser usada no navegador. Use apenas a chave pública (anon/publishable).");
  }
  const jwtRole = readJwtRole(anonKey);
  if (jwtRole !== null && jwtRole !== "anon") {
    throw new Error("Apenas a anon key pública (role 'anon') é permitida no navegador.");
  }

  return {
    url: parsedUrl.origin + parsedUrl.pathname.replace(/\/+$/, ""),
    anonKey,
  };
}

/**
 * @returns {SupabasePublicConfig | null}
 */
export function loadSupabaseConfig() {
  try {
    const raw = window.localStorage.getItem(SUPABASE_CONFIG_KEY);
    if (raw === null) return validateSupabaseConfig(siteSupabase);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return validateSupabaseConfig(parsed);
  } catch {
    return null;
  }
}

/**
 * @param {SupabasePublicConfig} config
 * @returns {SupabasePublicConfig}
 */
export function saveSupabaseConfig(config) {
  const clean = validateSupabaseConfig(config);
  window.localStorage.setItem(SUPABASE_CONFIG_KEY, JSON.stringify(clean));
  return clean;
}

export function clearSupabaseConfig() {
  // A escolha pelo modo local deve continuar valendo depois de recarregar a página.
  window.localStorage.setItem(SUPABASE_CONFIG_KEY, "");
}

export function restoreSiteSupabase() {
  return saveSupabaseConfig(siteSupabase);
}

