/**
 * Cálculo puro de patrimônio líquido consolidado (conta + investimentos - cartão).
 */
import { DEFAULT_CARDS } from "./types.js";
import { summarizeCardStatements } from "./cards.js";
import { summarizePortfolio } from "./investments.js";

/**
 * @typedef {import("./contracts.js").AppState} AppState
 * @typedef {{
 *   key: "account" | "investments" | "credit_card",
 *   label: string,
 *   amountCents: number,
 *   sharePct: number
 * }} NetWorthDistributionItem
 */

/**
 * @typedef {{
 *   month: string,
 *   accountBalanceCents: number,
 *   investmentsTotalCents: number,
 *   monthCardBillCents: number,
 *   creditCardLiabilityCents: number,
 *   netWorthCents: number,
 *   distribution: NetWorthDistributionItem[]
 * }} NetWorthSummary
 */

/**
 * Calcula o patrimônio líquido:
 * - accountBalanceCents: entradas acumuladas - saídas fora do cartão acumuladas
 * - investmentsTotalCents: soma do valor atual da carteira de investimentos
 * - monthCardBillCents: fatura de cartão referente ao mês informado
 * - creditCardLiabilityCents: compras acumuladas menos pagamentos conciliados
 * - netWorthCents: accountBalanceCents + investmentsTotalCents - creditCardLiabilityCents
 * @param {AppState} state
 * @param {string} month
 * @param {string} [asOfDate]
 * @returns {NetWorthSummary}
 */
export function calculateNetWorth(state, month, asOfDate) {
  let incomeCents = 0;
  let accountExpenseCents = 0;
  let creditCardLiabilityCents = 0;

  for (const tx of state.transactions) {
    if (tx.type === "income") {
      incomeCents += tx.amountCents;
    } else if (tx.type === "expense") {
      if (tx.paymentMethod === "credit_card") {
        creditCardLiabilityCents += tx.amountCents;
      } else {
        accountExpenseCents += tx.amountCents;
        if (tx.settlement) creditCardLiabilityCents -= tx.amountCents;
      }
    }
  }

  const accountBalanceCents = incomeCents - accountExpenseCents;
  const investmentsTotalCents = summarizePortfolio(state.investments ?? [], asOfDate).totalCurrentCents;
  const monthCardBillCents = summarizeCardStatements(
    state.transactions,
    month,
    state.cards ?? DEFAULT_CARDS
  ).totalCents;

  if (!Number.isSafeInteger(incomeCents) || !Number.isSafeInteger(accountExpenseCents) ||
      !Number.isSafeInteger(accountBalanceCents) || !Number.isSafeInteger(creditCardLiabilityCents) ||
      !Number.isSafeInteger(investmentsTotalCents)) {
    throw new RangeError("Patrimônio fora do intervalo seguro de centavos.");
  }
  // O subtotal antes do desconto do cartão pode exceder o limite mesmo com resultado seguro.
  const netWorthCents = Number(
    BigInt(accountBalanceCents) + BigInt(investmentsTotalCents) - BigInt(creditCardLiabilityCents)
  );
  if (!Number.isSafeInteger(netWorthCents)) {
    throw new RangeError("Patrimônio fora do intervalo seguro de centavos.");
  }

  const totalMagnitude =
    Math.abs(accountBalanceCents) +
    Math.abs(investmentsTotalCents) +
    Math.abs(creditCardLiabilityCents);
  const safeTotalMagnitude = Number.isSafeInteger(totalMagnitude);
  // Evita perda de precisão caso a soma das magnitudes absolutas ultrapasse MAX_SAFE_INTEGER.
  const scaledMagnitude = safeTotalMagnitude
    ? totalMagnitude
    : Math.abs(accountBalanceCents) / 4 +
      Math.abs(investmentsTotalCents) / 4 +
      Math.abs(creditCardLiabilityCents) / 4;

  /** @param {number} amountCents */
  const shareOf = (amountCents) => {
    if (scaledMagnitude <= 0) return 0;
    const numerator = safeTotalMagnitude ? Math.abs(amountCents) : Math.abs(amountCents) / 4;
    return Math.round((numerator / scaledMagnitude) * 10_000) / 100;
  };

  /** @type {NetWorthDistributionItem[]} */
  const distribution = [
    {
      key: "account",
      label: "Saldo em conta",
      amountCents: accountBalanceCents,
      sharePct: shareOf(accountBalanceCents),
    },
    {
      key: "investments",
      label: "Investimentos",
      amountCents: investmentsTotalCents,
      sharePct: shareOf(investmentsTotalCents),
    },
    {
      key: "credit_card",
      label: "Cartão de crédito",
      amountCents: creditCardLiabilityCents === 0 ? 0 : -creditCardLiabilityCents,
      sharePct: shareOf(creditCardLiabilityCents),
    },
  ];

  return {
    month,
    accountBalanceCents,
    investmentsTotalCents,
    monthCardBillCents,
    creditCardLiabilityCents,
    netWorthCents,
    distribution,
  };
}
