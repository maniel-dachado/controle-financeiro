const titles = new Map([
  ["home", "Visão geral"],
  ["entry", "Lançar"],
  ["history", "Histórico"],
  ["budgets", "Orçamento"],
  ["investments", "Investimentos"],
  ["more", "Mais opções"],
]);

export function refreshShortcuts() {
  const type = /** @type {HTMLSelectElement} */ (document.querySelector('#tx-form [name="type"]'));
  document.querySelectorAll(".shortcuts button").forEach((button) => {
    const action = button.getAttribute("data-action");
    if (action === "photo") return;
    const available = Array.from(type.options).some((o) => o.value === action && !o.disabled);
    button.toggleAttribute("disabled", !available);
  });
}

/** @param {string} id */
function activate(id) {
  const tab = titles.has(id) ? id : "home";
  const main = /** @type {HTMLElement} */ (document.querySelector("main"));
  main.dataset.active = tab;
  main.querySelectorAll("[data-panel]").forEach((panel) => {
    panel.toggleAttribute("hidden", panel.getAttribute("data-panel") !== tab);
  });
  document.querySelectorAll("[data-tab]").forEach((link) => {
    if (link.getAttribute("data-tab") === tab) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  const title = /** @type {HTMLHeadingElement} */ (document.getElementById("page-title"));
  title.textContent = titles.get(tab) ?? "";
  document.title = title.textContent + " · Controle Financeiro";
}

/** @param {string} id */
export function showTab(id) {
  if (!titles.has(id)) return;
  const hash = "#" + id;
  if (window.location.hash !== hash) window.history.pushState(null, "", hash);
  activate(id);
  document.getElementById("page-title")?.focus({ preventScroll: true });
  document.documentElement.scrollTop = 0;
}

/** @param {() => void} [beforeNewEntry] */
export function setupNavigation(beforeNewEntry) {
  const fromHash = () => activate(window.location.hash.slice(1));
  fromHash();
  window.addEventListener("hashchange", fromHash);
  document.getElementById("jump-entry")?.addEventListener("click", () => {
    beforeNewEntry?.();
    showTab("entry");
    const amount = /** @type {HTMLInputElement | null} */ (document.querySelector('#tx-form [name="amount"]'));
    amount?.focus();
  });
  document.querySelectorAll("[data-section]").forEach(button => {
    button.addEventListener("click", () => {
      const target = document.getElementById(button.getAttribute("data-section") ?? "");
      if (!target) return;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "start" });
    });
  });
  document.querySelectorAll(".tabbar a").forEach((link) => {
    link.addEventListener("click", (event) => {
      if (event instanceof window.MouseEvent &&
          (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
      event.preventDefault();
      showTab(link.getAttribute("data-tab") ?? "home");
    });
  });
  const type = /** @type {HTMLSelectElement} */ (document.querySelector('#tx-form [name="type"]'));
  document.querySelectorAll(".shortcuts button").forEach((button) => {
    const action = button.getAttribute("data-action");
    button.addEventListener("click", () => {
      beforeNewEntry?.();
      showTab("entry");
      if (action === "photo") {
        document.getElementById("photo-input")?.click();
        return;
      }
      if (action === "income" || action === "expense") {
        if (type.value !== action) {
          type.value = action;
          type.dispatchEvent(new window.Event("change", { bubbles: true }));
        }
        const amount = /** @type {HTMLInputElement} */ (document.querySelector('#tx-form [name="amount"]'));
        amount.focus();
      }
    });
  });
}
