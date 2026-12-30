import { loadTheme, saveTheme } from "../services/storage.js";

/** @typedef {import("../services/storage.js").ThemePreference} ThemePreference */

const LIGHT_THEME_COLOR = "#f7f5ed";
const DARK_THEME_COLOR = "#12251f";
const SVG_NS = "http://www.w3.org/2000/svg";

/** @type {ThemePreference} */
let currentPreference = "system";

/**
 * @param {ThemePreference} pref
 * @returns {"light" | "dark"}
 */
export function resolveTheme(pref) {
  if (pref === "light" || pref === "dark") return pref;
  if (typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

/**
 * @param {ThemePreference} pref
 * @returns {"light" | "dark"}
 */
export function applyTheme(pref) {
  currentPreference = pref;
  const effective = resolveTheme(pref);
  document.documentElement.dataset.theme = effective;
  document.documentElement.style.colorScheme = effective;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute("content", effective === "dark" ? DARK_THEME_COLOR : LIGHT_THEME_COLOR);
  }
  return effective;
}

/**
 * Aplica a preferência salva o mais cedo possível para evitar flash de tema incorreto.
 * @returns {"light" | "dark"}
 */
export function initThemeEarly() {
  return applyTheme(loadTheme());
}

/**
 * @param {"light" | "dark"} effective
 * @returns {SVGSVGElement}
 */
function buildThemeIcon(effective) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");

  if (effective === "dark") {
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "12");
    circle.setAttribute("r", "4");
    const rays = document.createElementNS(SVG_NS, "path");
    rays.setAttribute("d", "M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41");
    svg.append(circle, rays);
  } else {
    const moon = document.createElementNS(SVG_NS, "path");
    moon.setAttribute("d", "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z");
    svg.append(moon);
  }
  return svg;
}

/**
 * @param {HTMLButtonElement | null} button
 * @param {"light" | "dark"} effective
 */
function renderToggleButton(button, effective) {
  if (!button) return;
  const isDark = effective === "dark";
  button.setAttribute("aria-pressed", String(isDark));
  button.setAttribute(
    "aria-label",
    isDark ? "Alternar para tema claro" : "Alternar para tema escuro"
  );
  button.title = isDark ? "Usar tema claro" : "Usar tema escuro";
  const label = document.createElement("span");
  label.className = "theme-toggle-label";
  label.textContent = isDark ? "Claro" : "Escuro";
  button.replaceChildren(buildThemeIcon(effective), label);
}

/**
 * @param {HTMLButtonElement | null} button
 */
export function setupThemeToggle(button) {
  let effective = applyTheme(loadTheme());
  renderToggleButton(button, effective);

  if (typeof window.matchMedia === "function") {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onSchemeChange = () => {
      if (currentPreference === "system") {
        effective = applyTheme("system");
        renderToggleButton(button, effective);
      }
    };
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", onSchemeChange);
    }
  }

  if (!button) return;
  button.addEventListener("click", () => {
    /** @type {ThemePreference} */
    const next = effective === "dark" ? "light" : "dark";
    try {
      saveTheme(next);
    } catch {
      // Mantém a troca visual nesta sessão mesmo se o storage estiver indisponível.
    }
    effective = applyTheme(next);
    renderToggleButton(button, effective);
  });
}
