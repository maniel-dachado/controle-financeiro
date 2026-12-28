import { parsePositiveBrlToCents } from "../domain/money.js";
import { parseDateBr } from "../domain/dates.js";

const required = ["data", "descricao", "valor"];
const allowed = [...required, "categoria", "tipo"];

/**
 * Um registro pode ocupar várias linhas se houver quebras dentro de aspas.
 * @param {string} text
 * @param {"," | ";"} delimiter
 * @returns {Generator<{line: number, fields: string[]}, void>}
 */
function* records(text, delimiter) {
  /** @type {string[]} */
  let fields = [];
  let field = "";
  let quoted = false;
  let closed = false;
  let line = 1;
  let start = 1;

  for (let i = 0; i <= text.length; i++) {
    const char = text[i] ?? "\n";
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        field += char;
        if (char === "\n") line++;
      }
    } else if (char === delimiter || char === "\n") {
      // Somente linhas em branco são ignoradas. Campos vazios exigem validação.
      if (char === delimiter || fields.length || closed || field.trim()) {
        fields.push(field.trim());
      }
      field = "";
      closed = false;
      if (char === "\n") {
        if (fields.length) yield { line: start, fields };
        fields = [];
        start = ++line;
      }
    } else if (!closed && char === '"' && !field.trim()) {
      field = "";
      quoted = true;
    } else if (closed || char === '"') {
      if (!closed || !/\s/.test(char)) {
        throw new Error(`Aspas inválidas no CSV na linha ${line}.`);
      }
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error(`Aspas abertas sem fechamento na linha ${start}.`);
}

/** @param {string[]} fields */
function readHeader(fields) {
  const columns = fields.map((name) =>
    name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  );
  if (new Set(columns).size !== columns.length ||
      columns.some((name) => !allowed.includes(name)) ||
      required.some((name) => !columns.includes(name))) {
    throw new Error("Cabeçalho inválido. Use data, descricao, valor e, opcionalmente, categoria e tipo.");
  }
  return columns;
}

/**
 * @param {string[]} columns
 * @param {string[]} fields
 * @returns {Omit<import("../domain/csv-import.js").CsvRow, "line"> | {reason: string}}
 */
function parseRow(columns, fields) {
  if (fields.length !== columns.length) {
    return { reason: "Quantidade de campos diferente do cabeçalho." };
  }
  const { data, descricao, valor, categoria = "", tipo } =
    Object.fromEntries(columns.map((name, index) => [name, fields[index]]));
  const date = parseDateBr(data);
  if (!date) return { reason: "Data inválida. Use DD/MM/AAAA ou AAAA-MM-DD." };
  if (!descricao) return { reason: "Descrição obrigatória." };

  const type = valor.startsWith("-") ? "expense" : "income";
  const amountCents = parsePositiveBrlToCents(valor.replace(/^[+-](?=\d)/, ""));
  if (amountCents === null) return { reason: "Valor inválido ou igual a zero." };
  if (tipo && tipo.toLowerCase() !== type) {
    return { reason: "Tipo inválido ou incompatível com o sinal do valor." };
  }
  return { date, description: descricao, type, amountCents, category: categoria };
}

/**
 * Lê o extrato sem persistir dados ou descartar possíveis duplicatas.
 * @param {string} text
 * @returns {import("../domain/csv-import.js").ParsedStatement}
 */
export function parseStatementCsv(text) {
  if (typeof text !== "string" || !text.trim()) throw new Error("CSV vazio.");
  if (/[\u0000\uFFFD]/.test(text)) throw new Error("Codificação inválida. Use um arquivo CSV em UTF-8.");
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const [header] = normalized.trimStart().split("\n", 1);
  const delimiter = header.includes(";") ? ";" : ",";
  /** @type {import("../domain/csv-import.js").CsvRow[]} */
  const validRows = [];
  /** @type {import("../domain/csv-import.js").RejectedRow[]} */
  const rejectedRows = [];
  /** @type {string[] | undefined} */
  let columns;
  for (const { line, fields } of records(normalized, delimiter)) {
    if (!columns) {
      columns = readHeader(fields);
      continue;
    }
    const row = parseRow(columns, fields);
    if ("reason" in row) rejectedRows.push({ line, reason: row.reason });
    else validRows.push({ line, ...row });
  }
  if (!columns) throw new Error("Cabeçalho CSV ausente.");
  return { validRows, rejectedRows };
}
