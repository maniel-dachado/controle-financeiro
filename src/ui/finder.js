import { findEntries, searchIndex } from "../domain/assistance.js";
import { formatCents } from "../domain/money.js";
import { showTab } from "./navigation.js";
import { resetFilters } from "./filters.js";

/** @typedef {import("../domain/contracts.js").AppState} AppState */

/**
 * @param {() => AppState} getState
 * @param {(id: string) => void} edit
 * @param {(tx: AppState["transactions"][number]) => void} repeat
 */
export function setupFinder(getState, edit, repeat) {
  const trigger = /** @type {HTMLButtonElement} */ (document.getElementById("find-open"));
  const dialog = /** @type {HTMLDialogElement} */ (document.getElementById("finder"));
  const query = /** @type {HTMLInputElement} */ (document.getElementById("finder-query"));
  const list = /** @type {HTMLElement} */ (document.getElementById("finder-results"));
  const status = /** @type {HTMLElement} */ (document.getElementById("finder-status"));
  const more = /** @type {HTMLButtonElement} */ (document.getElementById("finder-more"));
  /** @type {ReturnType<typeof searchIndex>} */
  let index = [];
  let limit = 15;

  function render() {
    const hits = findEntries(index, query.value);
    status.textContent = !index.length ? "Seus lançamentos aparecerão aqui."
      : !hits.length ? "Nada encontrado. Experimente um valor ou outra data."
      : `${hits.length} ${hits.length === 1 ? "resultado" : "resultados"} em todo o histórico`;
    list.replaceChildren();
    more.hidden = hits.length <= limit;
    for (const { tx, meta } of hits.slice(0, limit)) {
      const li = document.createElement("li");
      const action = document.createElement("button");
      action.type = "button";
      action.className = "finder-item";
      const details = document.createElement("span");
      details.textContent = tx.description;
      const secondary = document.createElement("small");
      secondary.textContent = meta;
      details.append(secondary);
      const amount = document.createElement("b");
      amount.textContent = (tx.type === "income" ? "+ " : "− ") + formatCents(tx.amountCents);
      amount.className = tx.type;
      action.append(details, amount);
      action.setAttribute("aria-expanded", "false");
      const choices = document.createElement("div");
      choices.className = "finder-actions";
      choices.hidden = true;
      action.onclick = () => {
        choices.hidden = !choices.hidden;
        action.setAttribute("aria-expanded", String(!choices.hidden));
      };
      const view = document.createElement("button");
      view.type = "button";
      view.textContent = "Abrir mês no histórico";
      view.onclick = () => {
        dialog.close();
        const month = /** @type {HTMLInputElement} */ (document.getElementById("filter-month"));
        const search = /** @type {HTMLInputElement} */ (document.getElementById("history-search"));
        resetFilters(getState().categories);
        search.value = "";
        month.value = tx.date.slice(0, 7);
        month.dispatchEvent(new window.Event("change", { bubbles: true }));
        showTab("history");
      };
      choices.append(view);
      if (!("settlement" in tx && tx.settlement)) {
        const change = document.createElement("button");
        change.type = "button";
        change.textContent = "Editar";
        change.onclick = () => { dialog.close(); edit(tx.id); };
        choices.append(change);
        if (tx.paymentMethod !== "credit_card" && !document.querySelector('[data-panel="home"].discreet')) {
          const again = document.createElement("button");
          again.type = "button";
          again.textContent = "Repetir hoje";
          again.onclick = () => {
            dialog.close();
            repeat(tx);
          };
          choices.append(again);
        }
      }
      li.append(action, choices);
      list.append(li);
    }
  }

  function open() {
    if (document.querySelector("dialog[open]") || document.body.classList.contains("compact-mode")) return;
    if (document.querySelector('[data-panel="home"].discreet:not([hidden])')) return;
    index = searchIndex(getState());
    query.value = "";
    limit = 15;
    render();
    dialog.showModal();
    query.focus();
  }
  trigger.disabled = false;
  trigger.onclick = open;
  document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && !event.altKey) {
      event.preventDefault();
      open();
    }
  });
  query.oninput = () => { limit = 15; render(); };
  more.onclick = () => {
    const offset = limit;
    limit += 15;
    render();
    const next = /** @type {HTMLButtonElement | undefined} */ (list.children[offset]?.firstElementChild);
    next?.focus();
  };
  dialog.onclose = () => {
    index = [];
    query.value = "";
    list.replaceChildren();
  };
}
