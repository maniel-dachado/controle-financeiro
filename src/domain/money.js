/**
 * Regra de ouro financeira: nunca faça soma/subtração com float.
 * Convertemos tudo para centavos inteiros (amountCents) na entrada
 * e só formatamos para "R$ X,XX" na hora de exibir na interface.
 */

const brlFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

/**
 * Formata centavos inteiros para edição em campo de texto (sem float).
 * @param {number} cents
 * @returns {string}
 */
export function formatCentsForInput(cents) {
  const abs = Math.abs(cents);
  const digits = String(abs).padStart(3, "0");
  return `${cents < 0 ? "-" : ""}${digits.slice(0, -2)},${digits.slice(-2)}`;
}

/**
 * Converte texto digitado em PT-BR (ex.: "1.250,90" ou "45,5") em centavos inteiros.
 * Retorna `null` se for inválido, zero ou negativo.
 * @param {string | number} rawValue
 * @returns {number | null}
 */
export function parsePositiveBrlToCents(rawValue) {
  if (typeof rawValue !== "string" && typeof rawValue !== "number") return null;

  const trimmed = String(rawValue).trim();
  // Valide os grupos de milhar antes de remover pontos como em "1.2,34".
  if (!/^(?:\d+(?:[.,]\d{1,2})?|\d{1,3}(?:\.\d{3})+,\d{1,2})$/.test(trimmed)) return null;

  // Aceita "1.250,90", "1250,90", "1250.90" ou "1250"
  const normalized = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : trimmed;

  const [wholePart, decimalPart = ""] = normalized.split(".");
  const cents = Number(wholePart) * 100 + Number(decimalPart.padEnd(2, "0"));

  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return cents;
}

/**
 * Formata centavos inteiros para exibição em reais (ex.: 4590 -> "R$ 45,90").
 * @param {number} cents
 * @returns {string}
 */
export function formatCents(cents) {
  if (!Number.isSafeInteger(cents)) {
    throw new TypeError(`Esperado inteiro em centavos, recebido: ${cents}`);
  }
  // A divisão por 100 pode perder o último centavo perto de MAX_SAFE_INTEGER.
  const digits = String(Math.abs(cents)).padStart(3, "0");
  const whole = Number(digits.slice(0, -2));
  return brlFormatter.formatToParts(cents < 0 ? -whole : whole)
    .map((part) => part.type === "fraction" ? digits.slice(-2) : part.value)
    .join("");
}
