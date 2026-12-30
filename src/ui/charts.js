import { chartData } from "../domain/charts.js";
import { formatCents } from "../domain/money.js";

/** @typedef {ReturnType<typeof chartData>} ChartData */
const names = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const palette = ["#12645c", "#d57951", "#749749", "#61598d", "#308999", "#b88724", "#a34b72"];
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

/** @param {string} key */
function monthLabel(key) {
  return names[Number(key.slice(5)) - 1] + " " + key.slice(0, 4);
}

/**
 * @template {keyof HTMLElementTagNameMap} Tag
 * @param {Tag} tag
 * @param {string} className
 * @param {string} [text]
 */
function element(tag, className, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/**
 * @param {"svg" | "rect" | "circle"} tag
 * @param {Record<string, string | number>} attributes
 */
function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

/** @param {ChartData} data */
function flowChart({ months, peak }) {
  const card = element("article", "card chart-flow");
  const start = monthLabel(months[0].key);
  const end = monthLabel(months[months.length - 1].key);
  card.append(element("h2", "", "Entradas e saídas"), element("p", "chart-period", start + " a " + end));
  card.append(element("p", "chart-period", "O gráfico usa a data da compra. O saldo mensal usa o mês da fatura. Pagamentos conciliados não são contados novamente."));
  if (!peak) {
    card.append(element("p", "chart-empty", "Sem lançamentos neste período. Revise os filtros ou registre uma entrada ou saída."));
    return card;
  }

  const bars = element("div", "chart-bars");
  const detail = element("div", "chart-detail");
  detail.setAttribute("role", "status");
  for (const item of months) {
    const label = monthLabel(item.key);
    const income = "Entradas " + formatCents(item.incomeCents);
    const expense = "Saídas " + formatCents(item.expenseCents);
    const button = element("button", "chart-month");
    button.type = "button";
    button.setAttribute("aria-label", [label, income, expense].join(", "));
    const graph = svg("svg", { viewBox: "0 0 40 104", preserveAspectRatio: "none", "aria-hidden": "true" });
    [item.incomeCents, item.expenseCents].forEach((value, i) => {
      const height = value ? Math.max(1, 100 * (value / peak)) : 0;
      graph.append(svg("rect", {
        x: i ? 21 : 6, y: 104 - height, width: 13, height, rx: 3,
        fill: i ? "var(--expense)" : "var(--income)",
      }));
    });
    button.append(graph, element("span", "", label.slice(0, 3)));
    bars.append(button);
    function select() {
      for (const node of bars.children) node.setAttribute("aria-pressed", String(node === button));
      detail.replaceChildren(element("strong", "", label), element("span", "", income), element("span", "", expense));
    }
    button.addEventListener("click", select);
    if (item.key === months[months.length - 1].key) select();
  }
  card.append(bars, detail);
  return card;
}

/** @param {ChartData} data */
function categoryChart({ months, total, slices }) {
  const card = element("article", "card chart-categories");
  card.append(element("h2", "", "Gastos por categoria"),
    element("p", "chart-period", monthLabel(months[months.length - 1].key) + " · " + formatCents(total)));
  if (!total) {
    card.append(element("p", "chart-empty", "Nenhuma saída para os filtros atuais. Selecione outro mês ou consulte todos os tipos."));
    return card;
  }
  const body = element("div", "chart-breakdown");
  const ring = element("div", "chart-ring");
  const graph = svg("svg", { viewBox: "0 0 100 100", "aria-hidden": "true" });
  const center = element("strong", "", "100%");
  center.setAttribute("aria-hidden", "true");
  const legend = element("div", "chart-legend");
  let offset = 0;
  for (const item of slices) {
    const color = palette[item.index % palette.length];
    const circle = svg("circle", {
      cx: 50, cy: 50, r: 41, fill: "none", stroke: color, "stroke-width": 15,
      pathLength: 1, "stroke-dasharray": item.share + " 1", "stroke-dashoffset": -offset,
    });
    offset += item.share;
    graph.append(circle);
    const button = element("button", "chart-key");
    button.type = "button";
    button.style.setProperty("--slice", color);
    const share = percent.format(item.share);
    button.append(element("span", "", item.name), element("strong", "", formatCents(item.cents)));
    button.setAttribute("aria-label", [item.name, formatCents(item.cents), share].join(", "));
    button.setAttribute("aria-pressed", "false");
    legend.append(button);
    function toggle() {
      const active = button.getAttribute("aria-pressed") !== "true";
      for (const node of legend.children) node.setAttribute("aria-pressed", String(active && node === button));
      for (const node of graph.children) node.setAttribute("opacity", active && node !== circle ? "0.25" : "1");
      center.textContent = active ? share : "100%";
    }
    button.addEventListener("click", toggle);
    circle.addEventListener("click", toggle);
  }
  ring.append(graph, center);
  body.append(ring, legend);
  card.append(body);
  return card;
}

/**
 * @param {import("../domain/types.js").AppState} state
 * @param {Required<import("../domain/ledger.js").TransactionFilters>} filters
 */
export function renderCharts(state, filters) {
  const data = chartData(state, filters);
  const root = document.getElementById("charts");
  if (!root) return;
  let grid = root.querySelector(".chart-grid");
  if (!grid) {
    const details = element("details", "insights");
    grid = element("div", "chart-grid");
    details.append(element("summary", "", "Analisar gastos e evolução dos últimos 6 meses"), grid);
    root.append(details);
  }
  grid.replaceChildren(flowChart(data), categoryChart(data));
}
