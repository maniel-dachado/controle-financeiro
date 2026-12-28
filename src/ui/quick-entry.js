import { formatDateBr, parseDateBr } from "../domain/dates.js";

const expenses = [
  ["Mercado", "cat_food"], ["Aluguel", "cat_housing"],
  ["Transporte", "cat_transport"], ["Farmácia", "cat_health"],
  ["Assinatura", "cat_subs"], ["Lazer", "cat_leisure"],
];
const income = [["Salário", "cat_salary"], ["Freelance", "cat_extra"]];

/** @param {string} title @param {() => void} action */
function shortcut(title, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = title;
  button.addEventListener("click", action);
  return button;
}

/** @param {HTMLInputElement} field */
function maskDate(field) {
  const raw = field.value;
  if (raw.includes("-")) {
    const iso = parseDateBr(raw);
    if (iso) field.value = formatDateBr(iso);
    return;
  }
  if (!/^[\d/]+$/.test(raw)) return;
  const digits = raw.replaceAll("/", "");
  if (digits.length > 8) return;
  const caret = field.selectionStart ?? raw.length;
  const before = raw.slice(0, caret).replaceAll("/", "").length;
  const formatted = digits.replace(/^(\d{2})(\d)/, "$1/$2").replace(/^(\d{2}\/\d{2})(\d)/, "$1/$2");
  if (formatted === raw) return;
  field.value = formatted;
  const position = before + Number(before > 2) + Number(before > 4);
  field.setSelectionRange(position, position);
}

/** @param {HTMLInputElement} field */
function setupDate(field) {
  field.inputMode = "numeric";
  field.maxLength = 10;
  const actions = document.createElement("div");
  actions.className = "date-actions";
  const calendar = document.createElement("input");
  calendar.type = "date";
  calendar.max = "9999-12-31";
  calendar.setAttribute("aria-label", "Escolher data no calendário");
  const picker = document.createElement("label");
  picker.className = "date-picker";
  picker.append("Calendário", calendar);

  /** @param {string} iso */
  function choose(iso) {
    field.value = formatDateBr(iso);
    field.dispatchEvent(new window.Event("input", { bubbles: true }));
  }
  /** @param {number} days */
  function relativeDate(days) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    choose(`${date.getFullYear()}-${month}-${day}`);
  }
  field.addEventListener("input", () => {
    maskDate(field);
    calendar.value = parseDateBr(field.value) ?? "";
  });
  calendar.addEventListener("change", () => choose(calendar.value));
  actions.append(shortcut("Hoje", () => relativeDate(0)), shortcut("Ontem", () => relativeDate(-1)), picker);
  field.after(actions);
  return () => {
    calendar.value = parseDateBr(field.value) ?? "";
    if (calendar.value) field.value = formatDateBr(calendar.value);
  };
}

export function setupQuickEntry() {
  const container = /** @type {HTMLElement} */ (document.getElementById("quick-entry"));
  const form = /** @type {HTMLFormElement} */ (document.getElementById("tx-form"));
  const type = /** @type {HTMLSelectElement} */ (form.elements.namedItem("type"));
  const category = /** @type {HTMLSelectElement} */ (form.elements.namedItem("categoryId"));
  const description = /** @type {HTMLInputElement} */ (form.elements.namedItem("description"));
  const amount = /** @type {HTMLInputElement} */ (form.elements.namedItem("amount"));
  const refreshDate = setupDate(/** @type {HTMLInputElement} */ (form.elements.namedItem("date")));
  container.setAttribute("role", "group");
  container.setAttribute("aria-label", "Sugestões de lançamento");

  function renderSuggestions() {
    const suggestions = type.value === "income" ? income : expenses;
    const available = new Set(Array.from(category.options, (option) => option.value));
    container.replaceChildren();
    for (const [name, id] of suggestions) {
      if (!available.has(id)) continue;
      container.append(shortcut(name, () => {
        description.value = name;
        category.value = id;
        description.dispatchEvent(new window.Event("input", { bubbles: true }));
        amount.focus();
      }));
    }
    container.hidden = !container.childElementCount;
  }
  function refresh() {
    refreshDate();
    renderSuggestions();
  }
  type.addEventListener("change", renderSuggestions);
  refresh();
  return refresh;
}
