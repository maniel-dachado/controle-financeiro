import { isValidIsoDate } from "./types.js";

/** @param {string} iso */
export function formatDateBr(iso) {
  return isValidIsoDate(iso) ? iso.split("-").reverse().join("/") : "";
}

/**
 * Mantém a data civil sem conversão de fuso horário.
 * @param {unknown} text
 * @returns {string | null}
 */
export function parseDateBr(text) {
  if (typeof text !== "string") return null;
  const iso = text.trim().replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$2-$1");
  return isValidIsoDate(iso) ? iso : null;
}
