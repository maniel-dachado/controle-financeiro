// Apenas símbolos públicos de exemplo. Não lê a carteira ou sessões do navegador.
import { refreshQuotes, fetchCdiQuote } from "../src/services/market-data.js";
import { formatDateBr } from "../src/domain/dates.js";
import { formatCents } from "../src/domain/money.js";

const clock = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "medium", timeZone: "America/Sao_Paulo",
});
const [result, cdi] = await Promise.all([
  refreshQuotes([
    { quoteSource: "crypto_public", symbol: "BTC" },
    { quoteSource: "fx_public", symbol: "USD" },
  ], { force: true }),
  fetchCdiQuote({ force: true }),
]);
console.log("Consulta em Brasília", clock.format(new Date()));
for (const [key, quote] of Object.entries(result.updates)) {
  console.log(key, formatCents(quote.priceCents), clock.format(new Date(quote.lastQuotedAt)));
}
for (const error of result.errors) console.error(error.symbol, error.reason);
if (cdi) console.log("CDI anual", cdi.bps, "pontos-base", formatDateBr(cdi.date));
else console.error("CDI indisponível");
if (!cdi || Object.keys(result.updates).length !== 2) process.exitCode = 1;
