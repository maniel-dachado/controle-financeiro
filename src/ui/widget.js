import { filterTransactions, summarizeTransactions } from "../domain/ledger.js";
import { formatCents } from "../domain/money.js";
import { showTab } from "./navigation.js";
import { serializeCurrentState, StorageConflictError } from "../services/storage.js";
import { isAndroidAppOrigin, requestAndroidExport } from "../services/android-export.js";

/** @type {import("../domain/types.js").AppState | undefined} */
let current;
let masked = true;

/** @param {Date} today */
function localMonth(today) {
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
}

/** @param {HTMLElement} status */
function downloadSummary(status) {
  if (!current) return;
  try {
    // Impede a geração de um resumo com dados desatualizados de outra aba.
    serializeCurrentState(current);
    const now = new Date();
    const month = localMonth(now);
    const { balanceCents } = summarizeTransactions(filterTransactions(current.transactions, { month }));
    const { protocol, origin, pathname } = window.location;
    const summary = {
      schemaVersion: 1, kind: "finance-widget", month, balanceCents, updatedAt: now.toISOString(),
      appUrl: protocol === "https:" && !isAndroidAppOrigin() ? origin + pathname : null,
    };
    const filename = `saldo-widget-${month}.json`;
    const json = JSON.stringify(summary);
    if (requestAndroidExport(filename, json)) {
      status.textContent = "Escolha onde salvar o resumo no Android e importe-o no widget.";
      return;
    }
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    try {
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      status.textContent = "Download solicitado. Importe o arquivo no celular para atualizar o widget.";
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  } catch (error) {
    status.textContent = error instanceof StorageConflictError ? error.message : "Não foi possível exportar o saldo.";
  }
}

const instructions = `
  <details class="widget-guide">
    <summary>Salvar na tela inicial</summary>
    <p>Abra o painel compacto no celular e escolha a opção do seu navegador.</p>
    <p><strong>Android · Chrome</strong><br>Abra o menu ⋮, toque em “Adicionar à tela inicial” e confirme.</p>
    <p><strong>iPhone · Safari</strong><br>Toque em Compartilhar, em “Adicionar à Tela de Início” e em “Adicionar”.</p>
    <p>O atalho abre o painel ao tocar. Ele não exibe o saldo na tela inicial. Os dados ficam neste navegador e podem não aparecer em outro dispositivo ou em uma instalação separada.</p>
  </details>`;

/** @param {import("../domain/types.js").AppState} state */
export function renderWidget(state) {
  current = state;
  const panel = document.getElementById("widget-panel");
  if (!panel || panel.hidden) return;
  const available = new Set(state.categories.map((category) => category.kind));
  for (const action of panel.querySelectorAll("[data-widget-action]")) {
    const kind = action.getAttribute("data-widget-action");
    if (kind === "income" || kind === "expense") action.toggleAttribute("disabled", !available.has(kind));
  }
  const today = new Date();
  const month = localMonth(today);
  const label = today.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const balance = panel.querySelector("strong");
  const title = panel.querySelector("h1");
  const toggle = panel.querySelector("#widget-toggle");
  if (!balance || !title || !toggle) return;
  title.textContent = `Saldo de ${label}`;
  toggle.textContent = masked ? "Mostrar saldo" : "Ocultar saldo";
  if (masked) {
    balance.textContent = "••••••";
    return;
  }
  try {
    // Um painel aberto há algum tempo pode estar defasado em relação a outra aba.
    serializeCurrentState(state);
    balance.textContent = formatCents(summarizeTransactions(filterTransactions(state.transactions, { month })).balanceCents);
  } catch (error) {
    balance.textContent = error instanceof StorageConflictError
      ? "Dados alterados. Recarregue a página."
      : "Saldo indisponível.";
  }
}

export function setupWidget() {
  const setup = document.getElementById("widget-setup");
  if (!setup) return;
  setup.innerHTML = `
    <section class="card">
      <h2>Atalho no celular</h2>
      <p>Abra o saldo do mês e os botões de lançamento em um painel compacto.</p>
      <a href="?widget=1">Abrir painel compacto</a>
      ${instructions}
      <h3>Widget com saldo mensal</h3>
      <p>O widget mostra o último resumo importado. Para atualizar, exporte novamente e importe no celular.</p>
      <p>O JSON inclui saldo, mês, data da atualização e o endereço do app se usar HTTPS. Guarde-o em local privado.</p>
      <button id="widget-export" type="button">Exportar saldo do mês atual</button>
      <p role="status" id="widget-status"></p>
      <details class="widget-guide">
        <summary>Configurar no Android ou iPhone</summary>
        <p><strong>Android</strong> · Instale o app auxiliar gerado pelo projeto Android, importe o resumo e adicione o widget à tela inicial.</p>
        <p><strong>iPhone</strong> · Salve o <a href="./mobile/ios/ControleFinanceiro.js" download>script do widget</a> no Scriptable. Execute-o para importar o resumo e selecione o script no widget do Scriptable.</p>
      </details>
    </section>`;
  const feedback = /** @type {HTMLElement} */ (setup.querySelector("#widget-status"));
  setup.querySelector("#widget-export")?.addEventListener("click", () => downloadSummary(feedback));

  const panel = document.createElement("section");
  panel.id = "widget-panel";
  panel.hidden = true;
  panel.setAttribute("aria-labelledby", "widget-heading");
  panel.innerHTML = `
    <div class="widget-total">
      <img src="./icon.svg" width="42" height="42" alt="">
      <h1 id="widget-heading" tabindex="-1"></h1>
      <strong aria-live="polite">••••••</strong>
      <button type="button" id="widget-toggle">Mostrar saldo</button>
    </div>
    <div class="widget-actions"></div>
    <button type="button" id="widget-open">Abrir app completo</button>
    ${instructions}`;
  document.body.append(panel);

  function syncMode() {
    const compact = new URL(window.location.href).searchParams.get("widget") === "1";
    document.body.classList.toggle("compact-mode", compact);
    panel.hidden = !compact;
    masked = true;
    if (compact) {
      document.title = "Painel compacto · Controle Financeiro";
      if (current) renderWidget(current);
      panel.querySelector("h1")?.focus();
    }
  }

  function exitCompact() {
    const url = new URL(window.location.href);
    url.searchParams.delete("widget");
    url.searchParams.delete("action");
    window.history.replaceState(null, "", url.href);
    syncMode();
  }

  setup.querySelector("a")?.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    window.history.pushState(null, "", "?widget=1");
    syncMode();
  });
  window.addEventListener("popstate", syncMode);
  window.addEventListener("storage", () => {
    if (current && !panel.hidden && !masked) renderWidget(current);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) masked = true;
    if (current) renderWidget(current);
  });
  panel.querySelector("#widget-toggle")?.addEventListener("click", () => {
    masked = !masked;
    if (current) renderWidget(current);
  });
  panel.querySelector("#widget-open")?.addEventListener("click", () => {
    exitCompact();
    showTab("home");
  });

  // Reutiliza os ícones e encaminha os cliques para a navegação já configurada.
  const actions = panel.querySelector(".widget-actions");
  const requested = new URL(window.location.href).searchParams.get("action");
  for (const source of document.querySelectorAll(".shortcuts button[data-action]")) {
    const original = /** @type {HTMLButtonElement} */ (source);
    const button = /** @type {HTMLButtonElement} */ (original.cloneNode(true));
    button.removeAttribute("data-action");
    button.dataset.widgetAction = original.dataset.action;
    button.addEventListener("click", () => {
      if (original.matches(":disabled")) return;
      exitCompact();
      original.click();
    });
    actions?.append(button);
  }
  syncMode();
  if (!panel.hidden && (requested === "income" || requested === "expense")) {
    const shortcut = /** @type {HTMLButtonElement | null} */ (
      panel.querySelector(`button[data-widget-action="${requested}"]`)
    );
    shortcut?.click();
  }
}
