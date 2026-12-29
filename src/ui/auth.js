import {
  clearSupabaseConfig,
  loadSupabaseConfig,
  parseBackupJson,
  restoreSiteSupabase,
  saveSupabaseConfig,
} from "../services/storage.js";
import {
  getSession,
  getSupabaseConfig,
  pullRemoteState,
  pushRemoteState,
  signIn,
  signOut,
  signUp,
} from "../services/supabase-client.js";
import { showTab } from "./navigation.js";

/** @param {string} url @param {string} userId */
function syncKeys(url, userId) {
  const scope = JSON.stringify([url, userId]);
  return {
    synced: "controle-financeiro:supabase-last-sync:" + scope,
    remote: "controle-financeiro:supabase-last-remote-updated-at:" + scope,
  };
}

/**
 * @typedef {import("../services/backup.js").BackupState} BackupState
 * @typedef {import("../services/storage.js").SupabasePublicConfig} SupabasePublicConfig
 * @typedef {import("../services/supabase-client.js").SupabaseSession} SupabaseSession
 */

/** @param {string} key @returns {string | null} */
function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** @param {string} key @param {string | null} value */
function writeStorage(key, value) {
  try {
    if (value === null) {
      if (typeof window.localStorage.removeItem === "function") {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, "");
      }
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Storage pode falhar em modo restrito; mantém fluxo em memória.
  }
}

/** @param {string | null} iso */
function formatTimestampPt(iso) {
  if (!iso) return "Nunca sincronizado";
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return iso;
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(time));
  } catch {
    return new Date(time).toLocaleString("pt-BR");
  }
}

/** @param {unknown} error @param {string} fallback */
function getErrorMessage(error, fallback) {
  return error instanceof Error && error.message.trim() ? error.message : fallback;
}

/**
 * @param {{
 *   container: HTMLElement | null,
 *   headerStatusEl: HTMLButtonElement | null,
 *   getState: () => BackupState,
 *   onRemoteStateLoaded: (next: BackupState) => boolean | void,
 *   onSessionChange?: () => void
 * }} options
 * @returns {{
 *   getContext: () => { supabaseConfig: SupabasePublicConfig | null, session: SupabaseSession | null },
 *   render: () => void
 * }}
 */
export function mountAuthPanel({
  container,
  headerStatusEl,
  getState,
  onRemoteStateLoaded,
  onSessionChange,
}) {
  /** @type {"signin" | "signup"} */
  let authMode = "signin";
  let busy = false;
  let statusMessage = "";
  let errorMessage = "";
  let configOpen = false;

  /** @returns {{ supabaseConfig: SupabasePublicConfig | null, session: SupabaseSession | null }} */
  function getContext() {
    return {
      supabaseConfig: getSupabaseConfig(),
      session: getSession(),
    };
  }

  function updateHeaderStatus() {
    if (!headerStatusEl) return;
    const { supabaseConfig, session } = getContext();
    if (supabaseConfig && session?.user?.email) {
      headerStatusEl.textContent = session.user.email;
      headerStatusEl.dataset.connected = "true";
      headerStatusEl.title = `Conectado como ${session.user.email}. Clique para gerenciar sincronização.`;
      headerStatusEl.setAttribute("aria-label", `Conta conectada: ${session.user.email}. Abrir sincronização.`);
    } else if (supabaseConfig) {
      headerStatusEl.textContent = "Entrar";
      headerStatusEl.dataset.connected = "false";
      headerStatusEl.title = "Supabase configurado. Clique para entrar ou criar conta.";
      headerStatusEl.setAttribute("aria-label", "Entrar ou criar conta na nuvem");
    } else {
      headerStatusEl.textContent = "Modo local";
      headerStatusEl.dataset.connected = "false";
      headerStatusEl.title = "Dados salvos apenas neste navegador. Clique para configurar nuvem.";
      headerStatusEl.setAttribute("aria-label", "Modo local. Abrir configuração de conta e nuvem.");
    }
  }

  if (headerStatusEl) {
    headerStatusEl.addEventListener("click", () => {
      showTab("more");
      container?.scrollIntoView({ behavior: "smooth", block: "start" });
      const target = container?.querySelector("h2, input, button");
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    });
  }

  /**
   * @param {SupabasePublicConfig | null} existingConfig
   * @returns {HTMLDetailsElement}
   */
  function buildConfigSection(existingConfig) {
    const details = document.createElement("details");
    details.className = "auth-config";
    if (!existingConfig || configOpen) details.open = !existingConfig || configOpen;
    details.addEventListener("toggle", () => {
      configOpen = details.open;
    });

    const summary = document.createElement("summary");
    summary.textContent = existingConfig
      ? "Configuração do projeto Supabase"
      : "Conectar projeto Supabase";
    details.append(summary);

    const hint = document.createElement("p");
    hint.className = "subtitle";
    hint.textContent =
      "Informe apenas a URL HTTPS e a chave pública (anon/publishable). Nunca cole a chave service_role no navegador. Consulte o passo a passo em supabase/README.md.";

    const form = document.createElement("form");
    form.className = "auth-form";
    form.autocomplete = "off";

    const urlLabel = document.createElement("label");
    urlLabel.textContent = "URL do projeto (https://...)";
    const urlInput = document.createElement("input");
    urlInput.type = "url";
    urlInput.name = "supabaseUrl";
    urlInput.placeholder = "https://seu-projeto.supabase.co";
    urlInput.required = true;
    urlInput.value = existingConfig?.url ?? "";
    urlLabel.append(urlInput);

    const keyLabel = document.createElement("label");
    keyLabel.textContent = "Anon key pública";
    const keyInput = document.createElement("input");
    keyInput.type = "password";
    keyInput.name = "supabaseAnonKey";
    keyInput.placeholder = "eyJ... ou sb_publishable_...";
    keyInput.autocomplete = "off";
    keyInput.required = true;
    keyInput.value = existingConfig?.anonKey ?? "";
    keyLabel.append(keyInput);

    const actions = document.createElement("div");
    actions.className = "auth-actions";

    const saveBtn = document.createElement("button");
    saveBtn.type = "submit";
    saveBtn.disabled = busy;
    saveBtn.textContent = "Salvar configuração";
    actions.append(saveBtn);

    if (existingConfig) {
      const clearBtn = document.createElement("button");
      clearBtn.type = "button";
      clearBtn.className = "auth-btn-secondary";
      clearBtn.disabled = busy;
      clearBtn.textContent = "Remover configuração";
      clearBtn.addEventListener("click", async () => {
        if (!window.confirm("Desconectar este projeto Supabase? Seus dados locais serão mantidos.")) return;
        errorMessage = "";
        statusMessage = "";
        busy = true;
        render();
        try {
          const current = getSession();
          if (current) {
            const keys = syncKeys(existingConfig.url, current.user.id);
            await signOut();
            writeStorage(keys.synced, null);
            writeStorage(keys.remote, null);
          }
          clearSupabaseConfig();
          configOpen = false;
          statusMessage = "Configuração do Supabase removida. O app voltou para o Modo local.";
          onSessionChange?.();
        } catch (err) {
          errorMessage = getErrorMessage(err, "Não foi possível remover a configuração.");
        } finally {
          busy = false;
          render();
        }
      });
      actions.append(clearBtn);
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      errorMessage = "";
      statusMessage = "";
      try {
        saveSupabaseConfig({ url: urlInput.value, anonKey: keyInput.value });
        configOpen = false;
        statusMessage = "Supabase configurado! Agora entre ou crie sua conta.";
        onSessionChange?.();
      } catch (err) {
        errorMessage = getErrorMessage(err, "Configuração do Supabase inválida.");
        configOpen = true;
      }
      render();
    });

    form.append(urlLabel, keyLabel, actions);
    details.append(hint, form);
    return details;
  }

  /** @returns {HTMLElement} */
  function buildLoginSection() {
    const wrapper = document.createElement("div");
    wrapper.className = "auth-logged-out";

    const tabs = document.createElement("div");
    tabs.className = "auth-tabs";
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Autenticação");

    /** @param {"signin" | "signup"} mode @param {string} text */
    const makeTab = (mode, text) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(authMode === mode));
      btn.className = authMode === mode ? "auth-tab active" : "auth-tab";
      btn.textContent = text;
      btn.disabled = busy;
      btn.addEventListener("click", () => {
        authMode = mode;
        errorMessage = "";
        statusMessage = "";
        render();
      });
      return btn;
    };

    tabs.append(makeTab("signin", "Entrar"), makeTab("signup", "Criar conta"));

    const form = document.createElement("form");
    form.className = "auth-form";
    form.autocomplete = "on";

    const emailLabel = document.createElement("label");
    emailLabel.textContent = "E-mail";
    const emailInput = document.createElement("input");
    emailInput.type = "email";
    emailInput.name = "email";
    emailInput.required = true;
    emailInput.autocomplete = "email";
    emailInput.placeholder = "voce@exemplo.com";
    emailLabel.append(emailInput);

    const passwordLabel = document.createElement("label");
    passwordLabel.textContent = "Senha";
    const passwordInput = document.createElement("input");
    passwordInput.type = "password";
    passwordInput.name = "password";
    passwordInput.required = true;
    passwordInput.minLength = 6;
    passwordInput.autocomplete = authMode === "signup" ? "new-password" : "current-password";
    passwordInput.placeholder = "Mínimo 6 caracteres";
    passwordLabel.append(passwordInput);

    const submitBtn = document.createElement("button");
    submitBtn.type = "submit";
    submitBtn.disabled = busy;
    submitBtn.textContent = busy
      ? "Aguarde…"
      : authMode === "signup"
        ? "Criar conta"
        : "Entrar";

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      errorMessage = "";
      statusMessage = "";
      const email = emailInput.value.trim();
      const password = passwordInput.value;
      if (!email || !email.includes("@")) {
        errorMessage = "Informe um e-mail válido.";
        render();
        return;
      }
      if (password.length < 6) {
        errorMessage = "A senha deve ter pelo menos 6 caracteres.";
        render();
        return;
      }

      busy = true;
      render();
      try {
        if (authMode === "signup") {
          const result = await signUp({ email, password });
          if (result.needsEmailConfirmation) {
            statusMessage = "Conta criada! Confira seu e-mail para confirmar o cadastro antes de entrar.";
            authMode = "signin";
          } else {
            statusMessage = "Conta criada e conectada com sucesso.";
            onSessionChange?.();
          }
        } else {
          await signIn({ email, password });
          statusMessage = "Sessão iniciada com sucesso.";
          onSessionChange?.();
        }
      } catch (err) {
        errorMessage = getErrorMessage(
          err,
          authMode === "signup" ? "Não foi possível criar a conta." : "Não foi possível entrar."
        );
      } finally {
        busy = false;
        render();
      }
    });

    form.append(emailLabel, passwordLabel, submitBtn);
    wrapper.append(tabs, form);
    return wrapper;
  }

  /** @param {SupabaseSession} session @param {string} projectUrl @returns {HTMLElement} */
  function buildConnectedSection(session, projectUrl) {
    const owner = { projectUrl, userId: session.user.id };
    const keys = syncKeys(projectUrl, owner.userId);
    function checkAccount() {
      if (getSession()?.user.id !== owner.userId || getSupabaseConfig()?.url !== projectUrl) {
        throw new Error("A conta mudou. Confira a conta conectada e tente novamente.");
      }
    }
    const wrapper = document.createElement("div");
    wrapper.className = "auth-connected";

    const info = document.createElement("div");
    info.className = "auth-account-info";
    const badge = document.createElement("span");
    badge.className = "auth-badge";
    badge.textContent = "Conectado";
    const emailEl = document.createElement("strong");
    emailEl.textContent = session.user.email || "Usuário autenticado";
    const syncEl = document.createElement("span");
    syncEl.className = "auth-last-sync";
    syncEl.textContent = `Última sincronização: ${formatTimestampPt(readStorage(keys.synced))}`;
    info.append(badge, emailEl, syncEl);

    const actions = document.createElement("div");
    actions.className = "auth-actions";

    const pullBtn = document.createElement("button");
    pullBtn.type = "button";
    pullBtn.disabled = busy;
    pullBtn.textContent = busy ? "Aguarde…" : "Buscar da nuvem";
    pullBtn.addEventListener("click", async () => {
      errorMessage = "";
      statusMessage = "";
      busy = true;
      render();
      try {
        checkAccount();
        const before = getState();
        const remote = await pullRemoteState();
        checkAccount();
        if (getState() !== before) throw new Error("Os dados locais mudaram durante a busca. Tente novamente.");
        if (!remote) {
          statusMessage = "Ainda não há backup na nuvem. Use “Enviar para a nuvem” para criar o primeiro.";
          return;
        }
        const validated = parseBackupJson(JSON.stringify(remote.state));
        if (validated.rejectedCount > 0) {
          throw new Error("Os dados da nuvem possuem registros inválidos ou incompatíveis.");
        }
        const confirmed = window.confirm(
          `Substituir os dados locais pela versão da nuvem?\n` +
          `Atualizada em: ${formatTimestampPt(remote.updatedAt)}\n` +
          `Lançamentos na nuvem: ${validated.state.transactions.length}`
        );
        if (!confirmed) {
          statusMessage = "Busca da nuvem cancelada. Seus dados locais foram mantidos.";
          return;
        }
        const applied = onRemoteStateLoaded(validated.state);
        if (applied === false) {
          errorMessage = "Não foi possível aplicar os dados baixados localmente.";
          return;
        }
        writeStorage(keys.synced, new Date().toISOString());
        writeStorage(keys.remote, remote.updatedAt);
        statusMessage = `Dados baixados da nuvem (${formatTimestampPt(remote.updatedAt)}).`;
      } catch (err) {
        errorMessage = getErrorMessage(err, "Falha ao buscar dados da nuvem.");
      } finally {
        busy = false;
        render();
      }
    });

    const pushBtn = document.createElement("button");
    pushBtn.type = "button";
    pushBtn.disabled = busy;
    pushBtn.textContent = busy ? "Aguarde…" : "Enviar para a nuvem";
    pushBtn.addEventListener("click", async () => {
      errorMessage = "";
      statusMessage = "";
      busy = true;
      render();
      try {
        checkAccount();
        const lastKnownRemote = readStorage(keys.remote);
        const currentRemote = await pullRemoteState();
        checkAccount();
        if (currentRemote && lastKnownRemote && currentRemote.updatedAt !== lastKnownRemote) {
          const overwrite = window.confirm(
            `A nuvem foi atualizada em outro momento (${formatTimestampPt(currentRemote.updatedAt)}).\n` +
            `Deseja sobrescrever a versão da nuvem com os dados deste navegador?`
          );
          if (!overwrite) {
            statusMessage = "Envio cancelado para evitar sobrescrita da nuvem.";
            return;
          }
        } else if (currentRemote && !lastKnownRemote) {
          const overwrite = window.confirm(
            `Já existe um backup na nuvem (${formatTimestampPt(currentRemote.updatedAt)}, ` +
            `${currentRemote.state.transactions.length} lançamentos).\n` +
            `Deseja substituí-lo pelos dados deste navegador?`
          );
          if (!overwrite) {
            statusMessage = "Envio cancelado. Considere buscar da nuvem primeiro.";
            return;
          }
        }

        const result = await pushRemoteState(getState(), currentRemote?.updatedAt ?? null, owner);
        writeStorage(keys.synced, new Date().toISOString());
        writeStorage(keys.remote, result.updatedAt);
        statusMessage = `Dados enviados para a nuvem (${formatTimestampPt(result.updatedAt)}).`;
      } catch (err) {
        errorMessage = getErrorMessage(err, "Falha ao enviar dados para a nuvem.");
      } finally {
        busy = false;
        render();
      }
    });

    const logoutBtn = document.createElement("button");
    logoutBtn.type = "button";
    logoutBtn.className = "auth-btn-secondary";
    logoutBtn.disabled = busy;
    logoutBtn.textContent = "Sair";
    logoutBtn.addEventListener("click", async () => {
      errorMessage = "";
      statusMessage = "";
      busy = true;
      render();
      try {
        await signOut();
        statusMessage = "Você saiu da conta. Os dados locais continuam neste navegador.";
        onSessionChange?.();
      } catch (err) {
        errorMessage = getErrorMessage(err, "Não foi possível encerrar a sessão.");
      } finally {
        busy = false;
        render();
      }
    });

    actions.append(pullBtn, pushBtn, logoutBtn);
    wrapper.append(info, actions);
    return wrapper;
  }

  function render() {
    updateHeaderStatus();
    if (!container) return;

    const config = loadSupabaseConfig();
    const session = getSession();

    const card = document.createElement("section");
    card.className = "card auth-card";
    card.setAttribute("aria-labelledby", "auth-title");

    const title = document.createElement("h2");
    title.id = "auth-title";
    title.textContent = "Conta e sincronização na nuvem";
    card.append(title);

    if (!config) {
      const notice = document.createElement("p");
      notice.className = "auth-notice";
      notice.textContent =
        "Seus dados estão salvos apenas neste navegador (Modo local). Conecte seu projeto Supabase para criar conta com login, senha e sincronizar entre dispositivos.";
      const connect = document.createElement("button");
      connect.type = "button";
      connect.textContent = "Usar a nuvem do site";
      connect.addEventListener("click", () => {
        try {
          restoreSiteSupabase();
          errorMessage = "";
          statusMessage = "Entre na conta para sincronizar.";
          configOpen = false;
          onSessionChange?.();
        } catch {
          errorMessage = "Não foi possível salvar a configuração neste navegador.";
        }
        render();
      });
      card.append(notice, connect);
    } else if (!session) {
      const notice = document.createElement("p");
      notice.className = "subtitle";
      notice.textContent =
        "Modo local ativo até você entrar na sua conta. Faça login ou cadastre-se para sincronizar com a nuvem.";
      card.append(notice, buildLoginSection());
    } else {
      card.append(buildConnectedSection(session, config.url));
    }

    if (errorMessage) {
      const errEl = document.createElement("p");
      errEl.setAttribute("role", "alert");
      errEl.textContent = errorMessage;
      card.append(errEl);
    }
    if (statusMessage) {
      const stEl = document.createElement("p");
      stEl.setAttribute("role", "status");
      stEl.textContent = statusMessage;
      card.append(stEl);
    }

    card.append(buildConfigSection(config));
    container.replaceChildren(card);
  }

  render();
  return { getContext, render };
}
