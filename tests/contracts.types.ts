// Conferido por tsc sem gerar código. Cada caso negativo deve continuar inválido.
import type { AppState, Transaction } from "../src/domain/contracts.js";
import { parsePositiveBrlToCents, formatCents } from "../src/domain/money.js";
import { filterTransactions } from "../src/domain/ledger.js";
import { parseBackupJson } from "../src/services/backup.js";
import { parseStatementCsv } from "../src/services/csv-parser.js";

declare const text: string;
const state: AppState = parseBackupJson(text).state;
const entries: Transaction[] = filterTransactions(state.transactions, { type: "expense" });
const amount = parsePositiveBrlToCents(text);
if (amount !== null) formatCents(amount);

// @ts-expect-error O formulário deve tratar um valor inválido antes de formatá-lo.
formatCents(amount);
// @ts-expect-error O domínio só aceita os tipos de lançamento definidos no contrato.
filterTransactions(entries, { type: "transfer" });
// @ts-expect-error Uma linha da prévia ainda precisa de conta, categoria, ID e horário.
state.transactions.push(...parseStatementCsv(text).validRows);
// @ts-expect-error Os centavos do limite devem ser numéricos.
state.budgets.push({ month: "2026-12", categoryId: "cat_food", limitCents: "5000" });
