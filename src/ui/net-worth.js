import { calculateNetWorth } from "../domain/net-worth.js";
import { formatCents } from "../domain/money.js";

/**
 * @param {string} month "YYYY-MM"
 * @returns {string} "MM/AAAA"
 */
function formatMonthPt(month) {
  if (!/^\d{4}-\d{2}$/.test(month)) return month;
  const [year, mm] = month.split("-");
  return `${mm}/${year}`;
}

/**
 * @param {number} pct
 * @returns {string}
 */
function formatPct(pct) {
  return `${pct.toFixed(1).replace(".", ",")}%`;
}

/**
 * @param {HTMLElement | null} container
 * @param {import("../domain/types.js").AppState} state
 * @param {string} month
 * @param {string} asOfDate Data local de avaliação da carteira (AAAA-MM-DD).
 */
export function renderNetWorth(container, state, month, asOfDate) {
  if (!container) return;

  let summary;
  try {
    summary = calculateNetWorth(state, month, asOfDate);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    const notice = document.createElement("p");
    notice.setAttribute("role", "alert");
    notice.textContent = "Não foi possível calcular o patrimônio. " + error.message;
    container.replaceChildren(notice);
    return;
  }
  const card = document.createElement("article");
  card.className = "card net-worth-card";
  card.setAttribute("aria-labelledby", "nw-title");

  const header = document.createElement("div");
  header.className = "nw-header";

  const titleGroup = document.createElement("div");
  const title = document.createElement("h2");
  title.id = "nw-title";
  title.textContent = "Patrimônio total";

  const subtitle = document.createElement("p");
  subtitle.className = "subtitle";
  subtitle.textContent = "Saldo acumulado em conta + investimentos atuais − despesas acumuladas no cartão.";
  titleGroup.append(title, subtitle);

  const help = document.createElement("details");
  const explanation = document.createElement("summary");
  explanation.textContent = "Como é calculado?";
  help.append(explanation, subtitle);
  titleGroup.append(help);

  const totalEl = document.createElement("strong");
  totalEl.className = summary.netWorthCents < 0 ? "card-value nw-total expense" : "card-value nw-total";
  totalEl.id = "net-worth-total";
  totalEl.textContent = formatCents(summary.netWorthCents);

  header.append(titleGroup, totalEl);

  const bar = document.createElement("div");
  bar.className = "nw-bar";
  bar.setAttribute("role", "img");

  const hasMagnitude = summary.distribution.some((item) => item.sharePct > 0);
  if (hasMagnitude) {
    const ariaParts = summary.distribution.map((item) => {
      const val = item.key === "credit_card" && summary.creditCardLiabilityCents > 0
        ? `− ${formatCents(summary.creditCardLiabilityCents)}`
        : formatCents(item.amountCents);
      return `${item.label}: ${val} (${formatPct(item.sharePct)})`;
    });
    bar.setAttribute("aria-label", `Distribuição do patrimônio — ${ariaParts.join(", ")}`);

    for (const item of summary.distribution) {
      if (item.sharePct <= 0) continue;
      const seg = document.createElement("span");
      seg.className = `nw-seg nw-seg-${item.key}`;
      seg.style.width = `${item.sharePct}%`;
      bar.append(seg);
    }
  } else {
    bar.classList.add("nw-bar-empty");
    bar.setAttribute("aria-label", "Sem valores cadastrados para compor o patrimônio.");
  }

  const legend = document.createElement("ul");
  legend.className = "nw-legend";
  legend.setAttribute("role", "list");

  const labelByKey = {
    account: "Conta",
    investments: "Investimentos",
    credit_card: "Cartão de crédito (acumulado)",
  };

  for (const item of summary.distribution) {
    const li = document.createElement("li");
    li.className = "nw-legend-item";

    const labelRow = document.createElement("span");
    labelRow.className = "nw-legend-label";
    const dot = document.createElement("span");
    dot.className = `nw-dot nw-seg-${item.key}`;
    dot.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.textContent = labelByKey[item.key];
    labelRow.append(dot, name);

    const values = document.createElement("div");
    values.className = "nw-legend-values";
    const amountEl = document.createElement("strong");
    amountEl.className = "card-value";
    if (item.key === "credit_card") {
      if (summary.creditCardLiabilityCents > 0) {
        amountEl.classList.add("expense");
        amountEl.textContent = `− ${formatCents(summary.creditCardLiabilityCents)}`;
      } else {
        amountEl.textContent = formatCents(0);
      }
    } else {
      if (item.amountCents < 0) amountEl.classList.add("expense");
      amountEl.textContent = formatCents(item.amountCents);
    }

    const pctEl = document.createElement("span");
    pctEl.className = "nw-pct";
    pctEl.textContent = formatPct(item.sharePct);

    values.append(amountEl, pctEl);
    li.append(labelRow, values);
    legend.append(li);
  }

  const footer = document.createElement("p");
  footer.className = "nw-footer";
  footer.textContent =
    `Total das faturas em ${formatMonthPt(month)}: ${formatCents(summary.monthCardBillCents)}`;

  card.append(header, bar, legend, footer);
  container.replaceChildren(card);
}
