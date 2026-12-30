import { isValidMonth } from "../domain/budgets.js";

/** @typedef {import("../domain/types.js").Category} Category */
/** @typedef {Required<import("../domain/ledger.js").TransactionFilters>} ActiveFilters */

const month = /** @type {HTMLInputElement} */ (document.getElementById("filter-month"));
const type = /** @type {HTMLSelectElement} */ (document.getElementById("filter-type"));
const category = /** @type {HTMLSelectElement} */ (document.getElementById("filter-category"));
const error = /** @type {HTMLParagraphElement} */ (document.getElementById("filter-error"));
/** @type {string} */
let selectedMonth;

/** @returns {ActiveFilters} */
export function readFilters() {
  return {
    month: selectedMonth,
    type: /** @type {ActiveFilters["type"]} */ (type.value),
    categoryId: category.value,
  };
}

/** @param {Category[]} categories */
function fillCategories(categories) {
  const previous = category.value;
  const choices = categories.filter((item) => !type.value || item.kind === type.value);
  category.replaceChildren(new Option("Todas", ""), ...choices.map((item) => new Option(item.name, item.id)));
  if (choices.some((item) => item.id === previous)) category.value = previous;
}

/** @param {Category[]} categories */
export function resetFilters(categories) {
  const today = new Date();
  selectedMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  month.value = selectedMonth;
  type.value = "";
  category.value = "";
  fillCategories(categories);
  error.textContent = "";
}

/**
 * @param {() => Category[]} getCategories
 * @param {(monthChanged: boolean) => void} onChange
 */
export function setupFilters(getCategories, onChange) {
  const toggle = document.getElementById("toggle-filters");
  toggle?.addEventListener("click", () => {
    toggle.setAttribute("aria-expanded", String(toggle.getAttribute("aria-expanded") !== "true"));
  });
  for (const id of ["previous-month", "next-month"]) {
    document.getElementById(id)?.addEventListener("click", () => {
      const [year, current] = selectedMonth.split("-").map(Number);
      const index = year * 12 + current - 1 + (id === "next-month" ? 1 : -1);
      const next = String(Math.floor(index / 12)).padStart(4, "0") + "-" + String(index % 12 + 1).padStart(2, "0");
      if (!isValidMonth(next)) return;
      month.value = next;
      month.dispatchEvent(new window.Event("change", { bubbles: true }));
    });
  }
  month.addEventListener("change", () => {
    if (!isValidMonth(month.value)) {
      month.value = selectedMonth;
      error.textContent = "Informe um mês válido no formato AAAA-MM. O mês anterior foi mantido.";
      return;
    }
    selectedMonth = month.value;
    error.textContent = "";
    onChange(true);
  });
  type.addEventListener("change", () => {
    fillCategories(getCategories());
    onChange(false);
  });
  category.addEventListener("change", () => onChange(false));
  const reset = /** @type {HTMLButtonElement} */ (document.getElementById("reset-filters"));
  reset.addEventListener("click", () => {
    const search = /** @type {HTMLInputElement | null} */ (document.getElementById("history-search"));
    if (search) search.value = "";
    resetFilters(getCategories());
    onChange(true);
  });
}
