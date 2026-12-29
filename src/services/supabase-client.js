/**
 * Cliente Supabase leve (zero dependências npm, apenas `fetch`).
 * Funciona diretamente em sites estáticos como GitHub Pages.
 *
 * NOTA DE SEGURANÇA:
 * A `anon key` / `publishable key` é intencionalmente pública no frontend e
 * protegida por Row Level Security (RLS) no banco de dados.
 * NUNCA coloque a chave `service_role` ou qualquer segredo privado no navegador.
 */

import { isTimestamp } from "../domain/types.js";
import { exportStateJson, parseBackupJson } from "./backup.js";
import { loadSupabaseConfig } from "./storage.js";

const SESSION_KEY = "controle-financeiro:supabase-session";
const REQUEST_TIMEOUT_MS = 12_000;
const REFRESH_MARGIN_SECONDS = 60;
const UNSAFE_KEYS = ["__proto__", "constructor", "prototype"];

/** @type {{ url: string, token: string, task: Promise<SupabaseSession> } | null} */
let refreshInFlight = null;

/**
 * @typedef {import("./backup.js").BackupState} BackupState
 * @typedef {import("./storage.js").SupabasePublicConfig} SupabasePublicConfig
 * @typedef {{ id: string, email: string }} SupabaseUser
 * @typedef {{
 *   access_token: string,
 *   refresh_token: string,
 *   token_type: string,
 *   expires_at: number,
 *   user: SupabaseUser,
 * }} SupabaseSession
 * @typedef {{ state: BackupState, schemaVersion: number, updatedAt: string }} RemoteSnapshot
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    !UNSAFE_KEYS.some((key) => Object.hasOwn(/** @type {object} */ (value), key));
}

/**
 * @returns {SupabasePublicConfig | null}
 */
export function getSupabaseConfig() {
  return loadSupabaseConfig();
}

/**
 * @returns {boolean}
 */
export function isConfigured() {
  return getSupabaseConfig() !== null;
}

/**
 * @returns {SupabasePublicConfig}
 */
function requireConfig() {
  const config = getSupabaseConfig();
  if (!config) {
    throw new Error("Supabase não está configurado. Informe a URL e a anon key nas configurações.");
  }
  return config;
}

/**
 * @param {string} url
 * @param {RequestInit} init
 * @param {number} [timeoutMs]
 * @returns {Promise<Response>}
 */
async function fetchWithTimeout(url, init, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (error && typeof error === "object" && "name" in error && error.name === "AbortError") {
      throw new Error("Tempo limite esgotado ao conectar com o Supabase. Tente novamente.");
    }
    throw new Error("Não foi possível conectar ao Supabase. Verifique sua conexão e a URL do projeto.");
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/**
 * Extrai uma mensagem de erro legível sem expor tokens ou segredos.
 * @param {Response} response
 * @param {string} fallback
 * @returns {Promise<string>}
 */
async function extractHttpError(response, fallback) {
  if (response.status === 401) {
    return "Sessão expirada ou credenciais inválidas. Faça login novamente.";
  }
  if (response.status === 403) {
    return "Acesso negado pelas regras de segurança (RLS). Verifique sua sessão.";
  }
  try {
    const body = await response.json();
    if (body && typeof body === "object") {
      const record = /** @type {Record<string, unknown>} */ (body);
      const detail = record.error_description ?? record.msg ?? record.message;
      if (typeof detail === "string" && detail.trim()) {
        return detail.trim().slice(0, 200);
      }
    }
  } catch {
    // Corpo não é JSON; usa mensagem padrão abaixo.
  }
  return `${fallback} (HTTP ${response.status}).`;
}

/**
 * @param {unknown} raw
 * @returns {SupabaseSession | null}
 */
function normalizeSession(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = /** @type {Record<string, unknown>} */ (raw);
  const { access_token, refresh_token, token_type, expires_at, expires_in, user } = record;
  if (typeof access_token !== "string" || !access_token.trim()) return null;
  if (!user || typeof user !== "object" || Array.isArray(user)) return null;
  const userRecord = /** @type {Record<string, unknown>} */ (user);
  if (typeof userRecord.id !== "string" || !userRecord.id.trim()) return null;

  const nowSeconds = Math.floor(Date.now() / 1000);
  const resolvedExpiresAt = typeof expires_at === "number" && Number.isFinite(expires_at)
    ? expires_at
    : typeof expires_in === "number" && Number.isFinite(expires_in)
      ? nowSeconds + expires_in
      : nowSeconds + 3600;

  return {
    access_token,
    refresh_token: typeof refresh_token === "string" ? refresh_token : "",
    token_type: typeof token_type === "string" ? token_type : "bearer",
    expires_at: resolvedExpiresAt,
    user: {
      id: userRecord.id,
      email: typeof userRecord.email === "string" ? userRecord.email : "",
    },
  };
}

/**
 * @param {SupabaseSession} session
 * @param {string} projectUrl
 */
function saveSession(session, projectUrl) {
  if (getSupabaseConfig()?.url !== projectUrl) throw new Error("O projeto mudou. Entre novamente.");
  window.localStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, projectUrl }));
}

function clearSession() {
  const storage = window.localStorage;
  if (typeof storage.removeItem === "function") {
    storage.removeItem(SESSION_KEY);
  } else {
    storage.setItem(SESSION_KEY, "");
  }
}

/**
 * @returns {SupabaseSession | null}
 */
export function getSession() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw);
    const config = getSupabaseConfig();
    if (!config || stored?.projectUrl !== config.url) return null;
    return normalizeSession(stored);
  } catch {
    return null;
  }
}

/**
 * @param {{ email: string, password: string }} credentials
 * @returns {{ email: string, password: string }}
 */
function validateCredentials(credentials) {
  const email = typeof credentials?.email === "string" ? credentials.email.trim() : "";
  const password = typeof credentials?.password === "string" ? credentials.password : "";
  if (!email || !email.includes("@")) {
    throw new Error("Informe um e-mail válido.");
  }
  if (password.length < 6) {
    throw new Error("A senha deve ter pelo menos 6 caracteres.");
  }
  return { email, password };
}

/**
 * Cria uma conta via GoTrue REST (`/auth/v1/signup`).
 * @param {{ email: string, password: string }} credentials
 * @returns {Promise<{ session: SupabaseSession | null, user: SupabaseUser | null, needsEmailConfirmation: boolean }>}
 */
export async function signUp(credentials) {
  const { url, anonKey } = requireConfig();
  const { email, password } = validateCredentials(credentials);

  const response = await fetchWithTimeout(`${url}/auth/v1/signup`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    throw new Error(await extractHttpError(response, "Não foi possível criar a conta no Supabase"));
  }

  const data = /** @type {Record<string, unknown>} */ (await response.json());
  const session = normalizeSession(data);
  if (session) {
    saveSession(session, url);
    return { session, user: session.user, needsEmailConfirmation: false };
  }

  const rawUser = data.user ?? data;
  /** @type {SupabaseUser | null} */
  let user = null;
  if (rawUser && typeof rawUser === "object" && !Array.isArray(rawUser)) {
    const userRecord = /** @type {Record<string, unknown>} */ (rawUser);
    if (typeof userRecord.id === "string" && userRecord.id.trim()) {
      user = {
        id: userRecord.id,
        email: typeof userRecord.email === "string" ? userRecord.email : email,
      };
    }
  }
  return { session: null, user, needsEmailConfirmation: true };
}

/**
 * Autentica via GoTrue REST (`/auth/v1/token?grant_type=password`).
 * @param {{ email: string, password: string }} credentials
 * @returns {Promise<{ session: SupabaseSession, user: SupabaseUser }>}
 */
export async function signIn(credentials) {
  const { url, anonKey } = requireConfig();
  const { email, password } = validateCredentials(credentials);

  const response = await fetchWithTimeout(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    throw new Error(await extractHttpError(response, "Falha ao entrar no Supabase"));
  }

  const session = normalizeSession(await response.json());
  if (!session) {
    throw new Error("Resposta de autenticação inválida do Supabase.");
  }
  saveSession(session, url);
  return { session, user: session.user };
}

/**
 * Renova a sessão atual usando `refresh_token`.
 * Deduplica chamadas concorrentes para evitar revogação por uso duplo do refresh token.
 * @returns {Promise<SupabaseSession>}
 */
export async function refreshSession() {
  const { url, anonKey } = requireConfig();
  const current = getSession();
  if (!current?.refresh_token) {
    if (current) clearSession();
    throw new Error("Nenhuma sessão ativa para renovar. Faça login novamente.");
  }
  const token = current.refresh_token;
  if (refreshInFlight?.url === url && refreshInFlight.token === token) return refreshInFlight.task;

  function checkSession() {
    if (getSupabaseConfig()?.url !== url || getSession()?.refresh_token !== token) {
      throw new Error("A sessão mudou durante a renovação. Tente novamente.");
    }
  }

  const task = (async () => {
    const response = await fetchWithTimeout(`${url}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: {
        apikey: anonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ refresh_token: current.refresh_token }),
    });

    checkSession();
    if (!response.ok) {
      if (response.status === 400 || response.status === 401 || response.status === 403) {
        clearSession();
      }
      throw new Error(await extractHttpError(response, "Não foi possível renovar a sessão"));
    }

    const next = normalizeSession(await response.json());
    checkSession();
    if (!next || next.user.id !== current.user.id) {
      clearSession();
      throw new Error("Resposta de renovação de sessão inválida. Faça login novamente.");
    }
    saveSession(next, url);
    return next;
  })();

  refreshInFlight = { url, token, task };
  try {
    return await task;
  } finally {
    if (refreshInFlight?.task === task) refreshInFlight = null;
  }
}

/**
 * Encerra a sessão no servidor (melhor esforço) e limpa a sessão local.
 * @returns {Promise<void>}
 */
export async function signOut() {
  const config = getSupabaseConfig();
  const current = getSession();
  // Invalida a sessão local antes da rede para não apagar um novo login ao concluir.
  if (current) clearSession();
  try {
    if (config && current?.access_token) {
      await fetchWithTimeout(`${config.url}/auth/v1/logout`, {
        method: "POST",
        headers: {
          apikey: config.anonKey,
          Authorization: `Bearer ${current.access_token}`,
        },
      });
    }
  } catch {
    // Limpa localmente mesmo offline ou com token expirado.
  }
}

/**
 * @returns {Promise<SupabaseSession>}
 */
async function ensureValidSession() {
  const current = getSession();
  if (!current) {
    throw new Error("Faça login no Supabase para sincronizar seus dados.");
  }
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (current.expires_at <= nowSeconds + REFRESH_MARGIN_SECONDS && current.refresh_token) {
    return refreshSession();
  }
  return current;
}

/**
 * Vincula o token ao projeto e à conta exibidos quando a consulta começou.
 * @param {string} projectUrl
 * @param {string} userId
 */
export async function getQuoteSession(projectUrl, userId) {
  const changed = () => getSupabaseConfig()?.url !== projectUrl || getSession()?.user.id !== userId;
  if (changed()) throw new Error("Conta alterada.");
  const active = await ensureValidSession();
  if (changed() || active.user.id !== userId || active.expires_at <= Date.now() / 1000) {
    throw new Error("Sessão indisponível para cotações.");
  }
  return active;
}

/**
 * Busca o snapshot remoto do usuário autenticado (`finance_snapshots`).
 * Retorna `null` se ainda não houver snapshot salvo na nuvem.
 * @returns {Promise<RemoteSnapshot | null>}
 */
export async function pullRemoteState() {
  const { url, anonKey } = requireConfig();
  let session = await ensureValidSession();

  const endpoint = `${url}/rest/v1/finance_snapshots?select=state,schema_version,updated_at&user_id=eq.${encodeURIComponent(session.user.id)}&limit=1`;
  const userId = session.user.id;
  const request = (/** @type {SupabaseSession} */ active) => {
    if (active.user.id !== userId || getSupabaseConfig()?.url !== url) {
      throw new Error("Conta ou projeto alterado. Tente buscar os dados novamente.");
    }
    return fetchWithTimeout(endpoint, {
      method: "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${active.access_token}`,
        Accept: "application/json",
      },
    });
  };

  let response = await request(session);
  if (response.status === 401 && session.refresh_token) {
    session = await refreshSession();
    response = await request(session);
  }
  if (!response.ok) {
    throw new Error(await extractHttpError(response, "Não foi possível baixar o snapshot da nuvem"));
  }

  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error("Resposta inválida ao consultar o backup.");
  if (rows.length === 0) return null;
  const row = rows[0];
  if (!isRecord(row) || !isTimestamp(row.updated_at)) {
    throw new Error("Snapshot remoto com metadados inválidos.");
  }

  const { state: validatedState, rejectedCount } = parseBackupJson(JSON.stringify(row.state));
  if (rejectedCount > 0) {
    throw new Error("Snapshot remoto contém registros inválidos ou incompatíveis.");
  }

  return {
    state: validatedState,
    schemaVersion: validatedState.schemaVersion,
    updatedAt: row.updated_at,
  };
}

/**
 * Insere apenas se ausente ou atualiza a versão que o usuário confirmou.
 * @param {BackupState} state
 * @param {string | null} expectedAt
 * @param {{projectUrl: string, userId: string}} owner
 * @returns {Promise<{ state: BackupState, updatedAt: string }>}
 */
export async function pushRemoteState(state, expectedAt, owner) {
  const { url, anonKey } = requireConfig();
  if (expectedAt !== null && !isTimestamp(expectedAt)) throw new Error("Versão remota inválida.");
  let session = await ensureValidSession();
  // Nunca envia estado inválido, parcial ou com soma insegura.
  const validatedJson = exportStateJson(state);
  const validatedState = /** @type {BackupState} */ (JSON.parse(validatedJson));
  const endpoint = new URL(`${url}/rest/v1/finance_snapshots`);
  endpoint.searchParams.set("select", "updated_at");
  if (expectedAt !== null) {
    endpoint.searchParams.set("user_id", "eq." + owner.userId);
    endpoint.searchParams.set("updated_at", "eq." + expectedAt);
  }

  const request = (/** @type {SupabaseSession} */ active) => {
    if (active.user.id !== owner.userId || url !== owner.projectUrl || getSupabaseConfig()?.url !== url) {
      throw new Error("Conta ou projeto alterado. Confira o destino antes de enviar.");
    }
    return fetchWithTimeout(endpoint.href, {
      method: expectedAt === null ? "POST" : "PATCH",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${active.access_token}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        ...(expectedAt === null ? { user_id: active.user.id } : {}),
        schema_version: validatedState.schemaVersion,
        state: validatedState,
      }),
    });
  };

  let response = await request(session);
  if (response.status === 401 && session.refresh_token) {
    session = await refreshSession();
    response = await request(session);
  }
  const conflict = "O backup mudou durante o envio. Confira a versão da nuvem e tente novamente.";
  if (response.status === 409) throw new Error(conflict);
  if (!response.ok) throw new Error(await extractHttpError(response, "Não foi possível salvar os dados na nuvem"));
  const rows = await response.json();
  if (Array.isArray(rows) && rows.length === 0) throw new Error(conflict);
  if (!Array.isArray(rows) || rows.length !== 1 || !isTimestamp(rows[0]?.updated_at)) {
    throw new Error("Não foi possível confirmar a versão salva na nuvem.");
  }
  return { state: validatedState, updatedAt: rows[0].updated_at };
}
