import { parseDateBr, formatDateBr } from "./dates.js";
import { parsePositiveBrlToCents } from "./money.js";

/** Sugere campos para conferência. Nunca decide se é entrada ou saída.
 * @param {string} text
 */
export function receiptSuggestion(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  let best = 1;
  let amount = "";
  let date = "";
  let description = "";
  for (const line of lines) {
    const normalized = line.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (!date) {
      const match = line.match(/\b\d{2}[./-]\d{2}[./-]\d{4}\b/);
      if (match) date = formatDateBr(parseDateBr(match[0].replace(/[.-]/g, "/")) ?? "");
    }
    if (/troco|desconto|imposto|tributo|sub[\s–—-]*total|saldo|parcelas?|quantidade|\bqtd\b/.test(normalized)) continue;
    if (!description && /\p{L}{3}/u.test(line) && line.length <= 64 &&
        !/cnpj|cpf|comprovante|pix|recibo|nfce|nota fiscal|danfe|valor|total|\d{4}|r\$|\d[,.]\d{2}\b/.test(normalized)) {
      description = line;
    }
    // Evita sugerir apenas o fim de um número que o OCR separou com espaços.
    if (/\d\s+[\d.]+[,.]\d{2}\s*[a-z]*$/i.test(line)) continue;
    const value = line.match(/(?:^|[^\d.,])((?:\d{1,3}(?:\.\d{3})+|\d+)[,.]\d{2})(?=\s*(?:[a-z]*\s*)?$)/i)?.[1];
    if (!value || !parsePositiveBrlToCents(value)) continue;
    const score = /a pagar|total pago|valor pago|valor final/.test(normalized) ? 4
      : /total/.test(normalized) ? 3 : /valor/.test(normalized) ? 2 : /r\$/.test(normalized) ? 1 : 0;
    if (score >= best) {
      best = score;
      amount = value.replace(/\.(\d{2})$/, ",$1");
    }
  }
  return { amount, date, description };
}
