/**
 * Painel da aba Investimentos: resumo da carteira, alocação por classe,
 * cotações (manuais, renda fixa ACT/365, cripto, câmbio e B3 via Edge Function)
 * e CRUD completo de ativos com validação de domínio.
 */

import { formatDateBr, parseDateBr } from "../domain/dates.js";
import {
  ASSET_CLASSES,
  MAX_ANNUAL_RATE_BPS,
  MAX_SYMBOL_LENGTH,
  QUOTE_SOURCES,
  calculatePosition,
  estimateFixedIncomePriceCents,
  summarizePortfolio,
  validateInvestmentAsset,
} from "../domain/investments.js";
import { formatCents, formatCentsForInput, parsePositiveBrlToCents } from "../domain/money.js";
import { fetchCdiQuote, refreshQuotes } from "../services/market-data.js";
import { getQuoteSession } from "../services/supabase-client.js";

/** @typedef {import("../domain/contracts.js").AppState} AppState */
/** @typedef {import("../domain/contracts.js").AssetClass} AssetClass */
/** @typedef {import("../domain/contracts.js").QuoteSource} QuoteSource */
/** @typedef {import("../domain/contracts.js").InvestmentAsset} InvestmentAsset */
/** @typedef {import("../services/storage.js").SupabasePublicConfig} SupabasePublicConfig */
/** @typedef {import("../services/supabase-client.js").SupabaseSession} SupabaseSession */

const AUTO_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

/** @type {Record<AssetClass, string>} */
const ASSET_CLASS_LABELS = {
  fixed_income: "Renda Fixa",
  stock: "Ações",
  fii: "FIIs",
  crypto: "Cripto",
  cash: "Caixa/Reserva",
  other: "Outros",
};

/** @type {Record<QuoteSource, string>} */
const QUOTE_SOURCE_LABELS = {
  manual: "Manual",
  fixed_rate: "Renda fixa (taxa anual)",
  crypto_public: "Cripto (público)",
  fx_public: "Câmbio (público)",
  edge_b3: "B3 (Edge Function)",
};

/** @type {Set<string>} */
const AUTO_QUOTED_SOURCES = new Set(["crypto_public", "fx_public", "edge_b3"]);

const pctFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const qtyFormatter = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 8,
});

const timestampFormatter = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * @template {keyof HTMLElementTagNameMap} Tag
 * @param {Tag} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[Tag]}
 */
function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** @returns {string} */
function todayIso() {
  const now = new Date();
  const y = String(now.getFullYear()).padStart(4, "0");
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** @returns {string} */
function createAssetId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `inv_${globalThis.crypto.randomUUID()}`;
  }
  return `inv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Aceita valores em reais >= 0 (ex.: "0", "0,00", "1.250,90", "45.5").
 * @param {string} raw
 * @returns {number | null}
 */
function parseNonNegativeBrlToCents(raw) {
  const trimmed = raw.trim().replace(/^R\$\s*/i, "");
  if (!trimmed) return null;
  if (/^0+(?:[.,]0{1,2})?$/.test(trimmed)) return 0;
  return parsePositiveBrlToCents(trimmed);
}

/**
 * Converte quantidade digitada (PT-BR ou ponto decimal) para número > 0.
 * @param {string} raw
 * @returns {number | null}
 */
function parsePositiveQuantity(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  /** @type {string | null} */
  let normalized = null;
  if (trimmed.includes(",")) {
    if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(trimmed)) {
      normalized = trimmed.replace(/\./g, "").replace(",", ".");
    } else if (/^\d+(?:,\d+)?$/.test(trimmed)) {
      normalized = trimmed.replace(",", ".");
    }
  } else if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    normalized = trimmed;
  }
  if (normalized === null) return null;
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * Converte taxa percentual anual (ex.: "14,90") em basis points (ex.: 1490).
 * @param {string} raw
 * @returns {number | null}
 */
function parseAnnualRatePctToBps(raw) {
  const trimmed = raw.trim().replace(/%$/, "").trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes(",")
    ? /^\d+(?:,\d+)?$/.test(trimmed) ? trimmed.replace(",", ".") : null
    : /^\d+(?:\.\d+)?$/.test(trimmed) ? trimmed : null;
  if (normalized === null) return null;
  const pct = Number(normalized);
  if (!Number.isFinite(pct) || pct < 0) return null;
  const bps = Math.round(pct * 100);
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > MAX_ANNUAL_RATE_BPS) return null;
  return bps;
}

/**
 * @param {number} bps
 * @returns {string}
 */
function formatBpsForInput(bps) {
  return (bps / 100).toFixed(2).replace(".", ",");
}

/**
 * @param {number} pct
 * @returns {string}
 */
function formatSignedPct(pct) {
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pctFormatter.format(pct)}%`;
}

/**
 * @param {string | undefined} iso
 * @returns {string}
 */
function formatTimestampBr(iso) {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  return timestampFormatter.format(new Date(ms));
}

/**
 * @param {InvestmentAsset[]} assets
 * @returns {string | null}
 */
function latestQuoteTimestamp(assets) {
  /** @type {string | null} */
  let latest = null;
  let latestMs = -Infinity;
  for (const asset of assets) {
    if (!asset.lastQuotedAt) continue;
    const ms = Date.parse(asset.lastQuotedAt);
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latest = asset.lastQuotedAt;
    }
  }
  return latest;
}

/**
 * @param {string} id
 * @param {string} labelText
 * @param {HTMLElement} control
 * @returns {HTMLLabelElement}
 */
function fieldLabel(id, labelText, control) {
  const label = el("label");
  label.htmlFor = id;
  label.textContent = labelText;
  control.id = id;
  label.append(control);
  return label;
}

/**
 * Monta o painel completo da aba Investimentos.
 *
 * @param {{
 *   container: HTMLElement,
 *   getState: () => AppState,
 *   onStateChange: (nextState: AppState, statusMessage?: string) => boolean,
 *   getSupabaseContext: () => { supabaseConfig: SupabasePublicConfig | null, session: SupabaseSession | null }
 * }} options
 * @returns {{ render: () => void }}
 */
export function mountInvestmentsPanel({ container, getState, onStateChange, getSupabaseContext }) {
  /** @type {InvestmentAsset | null} */
  let editingAsset = null;
  let formRevision = 0;
  /** @type {string} */
  let bannerStatus = "";
  /** @type {string[]} */
  let bannerErrors = [];
  /** @type {string[]} */
  let bannerNotes = [];
  /** @type {number | null} */
  let latestCdiBps = null;
  let cdiDate = "";
  let isRefreshing = false;
  let isFetchingCdi = false;
  /** @type {number | null} */
  let autoRefreshTimer = null;

  const root = el("div", "inv-panel");

  // --- Cabeçalho: Resumo + Alocação ---
  const summarySection = el("section", "inv-overview");
  const summaryCard = el("article", "card inv-summary");
  const summaryHeading = el("h2", "", "Resumo da carteira");
  const summaryMetrics = el("div", "inv-metrics");
  const summaryUpdated = el("p", "inv-updated");
  summaryCard.append(summaryHeading, summaryMetrics, summaryUpdated);

  const allocCard = el("article", "card inv-allocation");
  allocCard.append(el("h2", "", "Distribuição por classe"));
  const allocBody = el("div", "inv-alloc-body");
  allocCard.append(allocBody);

  summarySection.append(summaryCard, allocCard);

  // --- Barra de cotações ---
  const controlsCard = el("section", "card inv-controls");
  const controlsRow = el("div", "inv-controls-row");

  const refreshBtn = el("button", "inv-btn-primary", "Atualizar cotações agora");
  refreshBtn.type = "button";

  const cdiBtn = el("button", "inv-btn-secondary", "Buscar último CDI publicado");
  cdiBtn.type = "button";

  const autoWrap = el("label", "inv-auto-toggle");
  const autoCheckbox = el("input");
  autoCheckbox.type = "checkbox";
  autoWrap.append(autoCheckbox, el("span", "", "Auto-atualizar (5 min)"));

  const newAssetBtn = el("button", "inv-btn-secondary inv-new-btn", "+ Novo ativo");
  newAssetBtn.type = "button";

  controlsRow.append(refreshBtn, cdiBtn, autoWrap, newAssetBtn);

  const cdiBadge = el("p", "inv-cdi-badge");
  cdiBadge.hidden = true;

  const statusBanner = el("div", "inv-banner");
  statusBanner.setAttribute("role", "status");
  statusBanner.setAttribute("aria-live", "polite");
  statusBanner.hidden = true;

  controlsCard.append(controlsRow, el("p", "subtitle",
    "Cada ativo mostra o horário informado pela fonte. Os preços podem ter atraso, mesmo após atualizar."),
    cdiBadge, statusBanner);

  // --- Formulário de ativo (persistente entre renders) ---
  const formDetails = el("details", "card inv-form-details");
  const formSummary = el("summary", "inv-form-summary", "Adicionar investimento");
  const form = el("form", "inv-form");
  form.noValidate = true;

  const symbolInput = el("input");
  symbolInput.type = "text";
  symbolInput.maxLength = MAX_SYMBOL_LENGTH;
  symbolInput.placeholder = "Ex.: PETR4, BTC, CDB-DI";
  symbolInput.autocomplete = "off";

  const nameInput = el("input");
  nameInput.type = "text";
  nameInput.placeholder = "Ex.: Petrobras PN";

  const assetClassSelect = el("select");
  for (const cls of ASSET_CLASSES) {
    const opt = el("option", "", ASSET_CLASS_LABELS[cls]);
    opt.value = cls;
    assetClassSelect.append(opt);
  }

  const quantityInput = el("input");
  quantityInput.type = "text";
  quantityInput.inputMode = "decimal";
  quantityInput.placeholder = "Ex.: 10 ou 0,0125";

  const avgCostInput = el("input");
  avgCostInput.type = "text";
  avgCostInput.inputMode = "decimal";
  avgCostInput.placeholder = "Ex.: 35,50";

  const currentPriceInput = el("input");
  currentPriceInput.type = "text";
  currentPriceInput.inputMode = "decimal";
  currentPriceInput.placeholder = "Ex.: 38,20";

  const quoteSourceSelect = el("select");
  for (const src of QUOTE_SOURCES) {
    const opt = el("option", "", QUOTE_SOURCE_LABELS[src]);
    opt.value = src;
    quoteSourceSelect.append(opt);
  }

  const annualRateInput = el("input");
  annualRateInput.type = "text";
  annualRateInput.inputMode = "decimal";
  annualRateInput.placeholder = "Ex.: 14,90";
  const annualRateField = fieldLabel("inv-annual-rate", "Taxa anual (% a.a.)", annualRateInput);

  const purchaseDateInput = el("input");
  purchaseDateInput.type = "text";
  purchaseDateInput.placeholder = "DD/MM/AAAA";
  purchaseDateInput.value = formatDateBr(todayIso());

  const notesInput = el("textarea");
  notesInput.rows = 2;
  notesInput.placeholder = "Observações opcionais (corretora, vencimento, liquidez...)";
  const notesField = fieldLabel("inv-notes", "Observações", notesInput);
  notesField.className = "inv-field-wide";

  const formFields = el("fieldset", "inv-form-grid");
  formFields.append(
    fieldLabel("inv-symbol", "Código / Símbolo", symbolInput),
    fieldLabel("inv-name", "Nome do ativo", nameInput),
    fieldLabel("inv-class", "Classe", assetClassSelect),
    fieldLabel("inv-qty", "Quantidade", quantityInput),
    fieldLabel("inv-avg-cost", "Preço médio (R$)", avgCostInput),
    fieldLabel("inv-current-price", "Preço atual (R$)", currentPriceInput),
    fieldLabel("inv-quote-source", "Fonte de cotação", quoteSourceSelect),
    annualRateField,
    fieldLabel("inv-purchase-date", "Data de compra", purchaseDateInput),
    notesField,
  );

  const formError = el("div", "inv-form-error");
  formError.setAttribute("role", "alert");

  const formActions = el("div", "inv-form-actions");
  const saveBtn = el("button", "inv-btn-primary", "Salvar ativo");
  saveBtn.type = "submit";
  const cancelBtn = el("button", "inv-btn-secondary", "Cancelar");
  cancelBtn.type = "button";
  cancelBtn.hidden = true;
  formActions.append(saveBtn, cancelBtn);

  form.append(formFields, formError, formActions);
  formDetails.append(formSummary, form);

  // --- Lista de ativos ---
  const listSection = el("section", "card inv-list-section");
  const listHeading = el("h2", "", "Ativos da carteira");
  const listBody = el("div", "inv-list");
  listSection.append(listHeading, listBody);

  root.append(summarySection, controlsCard, formDetails, listSection);
  container.replaceChildren(root);

  function syncAnnualRateVisibility() {
    const isFixed = quoteSourceSelect.value === "fixed_rate";
    annualRateField.hidden = !isFixed;
  }

  function clearFormError() {
    formError.replaceChildren();
  }

  /** @param {string[]} messages */
  function showFormErrors(messages) {
    formError.replaceChildren(
      ...messages.map((msg) => el("p", "", msg)),
    );
  }

  function resetForm() {
    editingAsset = null;
    formRevision++;
    formSummary.textContent = "Adicionar investimento";
    saveBtn.textContent = "Salvar ativo";
    cancelBtn.hidden = true;
    symbolInput.value = "";
    nameInput.value = "";
    assetClassSelect.value = "fixed_income";
    quantityInput.value = "";
    avgCostInput.value = "";
    currentPriceInput.value = "";
    quoteSourceSelect.value = "manual";
    annualRateInput.value = latestCdiBps !== null ? formatBpsForInput(latestCdiBps) : "";
    purchaseDateInput.value = formatDateBr(todayIso());
    notesInput.value = "";
    clearFormError();
    syncAnnualRateVisibility();
  }

  /** @param {InvestmentAsset} asset */
  function startEdit(asset) {
    editingAsset = asset;
    formRevision++;
    formSummary.textContent = `Editando ${asset.symbol}`;
    saveBtn.textContent = "Atualizar ativo";
    cancelBtn.hidden = false;
    symbolInput.value = asset.symbol;
    nameInput.value = asset.name;
    assetClassSelect.value = asset.assetClass;
    quantityInput.value = String(asset.quantity).replace(".", ",");
    avgCostInput.value = formatCentsForInput(asset.avgCostCents);
    currentPriceInput.value = formatCentsForInput(asset.currentPriceCents);
    quoteSourceSelect.value = asset.quoteSource;
    annualRateInput.value = asset.annualRateBps !== undefined ? formatBpsForInput(asset.annualRateBps) : "";
    purchaseDateInput.value = formatDateBr(asset.purchaseDate);
    notesInput.value = asset.notes ?? "";
    clearFormError();
    syncAnnualRateVisibility();
    formDetails.open = true;
    symbolInput.focus();
  }

  function renderBanner() {
    const hasContent = Boolean(bannerStatus) || bannerErrors.length > 0 || bannerNotes.length > 0;
    statusBanner.hidden = !hasContent;
    if (!hasContent) {
      statusBanner.replaceChildren();
      return;
    }

    /** @type {HTMLElement[]} */
    const parts = [];
    if (bannerStatus) {
      parts.push(el("p", "inv-banner-status", bannerStatus));
    }
    if (bannerErrors.length > 0) {
      const list = el("ul", "inv-banner-errors");
      for (const msg of bannerErrors) list.append(el("li", "", msg));
      parts.push(list);
    }
    if (bannerNotes.length > 0) {
      const list = el("ul", "inv-banner-notes");
      for (const msg of bannerNotes) list.append(el("li", "", msg));
      parts.push(list);
    }
    statusBanner.replaceChildren(...parts);
  }

  function renderCdiBadge() {
    if (latestCdiBps === null) {
      cdiBadge.hidden = true;
      cdiBadge.textContent = "";
      return;
    }
    cdiBadge.hidden = false;
    cdiBadge.textContent = `CDI de ${cdiDate} (BCB SGS 4389) · ${formatBpsForInput(latestCdiBps)}% a.a.`;
  }

  /** @param {InvestmentAsset[]} investments */
  function renderPortfolioView(investments) {
    const today = todayIso();

    if (investments.length === 0) {
      summaryMetrics.replaceChildren(
        metricItem("Total investido", formatCents(0)),
        metricItem("Valor atual", formatCents(0)),
        metricItem("Resultado", `${formatCents(0)} (0,00%)`, "inv-neutral"),
      );
      summaryUpdated.textContent = "Adicione seu primeiro ativo para acompanhar a carteira.";
      allocBody.replaceChildren(
        el("p", "inv-empty", "Sem ativos cadastrados para exibir distribuição."),
      );
      listBody.replaceChildren(
        el("p", "inv-empty", "Nenhum investimento cadastrado ainda. Use o formulário acima para adicionar."),
      );
      return;
    }

    /** @type {ReturnType<typeof summarizePortfolio>} */
    let summary;
    try {
      summary = summarizePortfolio(investments, today);
    } catch {
      summaryMetrics.replaceChildren(
        el("p", "inv-loss", "Não foi possível calcular o total da carteira (valor fora do limite seguro)."),
      );
      allocBody.replaceChildren();
      listBody.replaceChildren();
      return;
    }

    const gainClass = summary.totalGainCents > 0
      ? "inv-gain"
      : summary.totalGainCents < 0
        ? "inv-loss"
        : "inv-neutral";
    const gainText = `${formatCents(summary.totalGainCents)} (${formatSignedPct(summary.totalGainPct)})`;

    summaryMetrics.replaceChildren(
      metricItem("Total investido", formatCents(summary.totalInvestedCents)),
      metricItem("Valor atual", formatCents(summary.totalCurrentCents)),
      metricItem("Resultado", gainText, gainClass),
    );

    const lastTs = latestQuoteTimestamp(investments);
    summaryUpdated.textContent = lastTs
      ? `Última atualização de cotação: ${formatTimestampBr(lastTs)}`
      : "Sem cotações automáticas registradas ainda.";

    // Distribuição por classe
    if (summary.totalCurrentCents <= 0) {
      allocBody.replaceChildren(
        el("p", "inv-empty", "Valor atual igual a zero — adicione preços para visualizar a alocação."),
      );
    } else {
      const bars = el("div", "inv-alloc-list");
      for (const cls of ASSET_CLASSES) {
        const value = Object.hasOwn(summary.byClassCents, cls) ? summary.byClassCents[cls] : 0;
        if (value <= 0) continue;
        const sharePct = Math.min(100, Math.round((value / summary.totalCurrentCents) * 10000) / 100);
        const row = el("div", "inv-alloc-row");
        const head = el("div", "inv-alloc-head");
        head.append(
          el("span", "inv-alloc-name", ASSET_CLASS_LABELS[cls]),
          el("span", "inv-alloc-val", `${formatCents(value)} · ${pctFormatter.format(sharePct)}%`),
        );
        const track = el("div", "inv-alloc-track");
        track.setAttribute("role", "progressbar");
        track.setAttribute("aria-label", `${ASSET_CLASS_LABELS[cls]}: ${pctFormatter.format(sharePct)}%`);
        track.setAttribute("aria-valuenow", String(sharePct));
        track.setAttribute("aria-valuemin", "0");
        track.setAttribute("aria-valuemax", "100");
        const fill = el("div", `inv-alloc-fill inv-class-${cls}`);
        fill.style.width = `${sharePct}%`;
        track.append(fill);
        row.append(head, track);
        bars.append(row);
      }
      allocBody.replaceChildren(bars);
    }

    // Lista de ativos
    const listFrag = document.createDocumentFragment();
    for (const asset of investments) {
      listFrag.append(renderAssetCard(asset, today));
    }
    listBody.replaceChildren(listFrag);
  }

  /**
   * @param {string} label
   * @param {string} value
   * @param {string} [valueClass]
   * @returns {HTMLElement}
   */
  function metricItem(label, value, valueClass = "") {
    const wrap = el("div", "inv-metric");
    wrap.append(
      el("span", "inv-metric-label", label),
      el("strong", `inv-metric-value ${valueClass}`.trim(), value),
    );
    return wrap;
  }

  /**
   * @param {InvestmentAsset} asset
   * @param {string} today
   * @returns {HTMLElement}
   */
  function renderAssetCard(asset, today) {
    const card = el("article", "inv-asset");
    const header = el("div", "inv-asset-head");
    const titleGroup = el("div", "inv-asset-title");
    titleGroup.append(
      el("strong", "inv-symbol", asset.symbol),
      el("span", "inv-name", asset.name),
    );

    const badges = el("div", "inv-badges");
    badges.append(
      el("span", `inv-badge inv-badge-class inv-class-${asset.assetClass}`, ASSET_CLASS_LABELS[asset.assetClass]),
      el("span", "inv-badge inv-badge-source", QUOTE_SOURCE_LABELS[asset.quoteSource]),
    );
    header.append(titleGroup, badges);

    const body = el("div", "inv-asset-grid");
    try {
      const pos = calculatePosition(asset, today);
      const unitPriceCents = asset.quoteSource === "fixed_rate" && typeof asset.annualRateBps === "number"
        ? estimateFixedIncomePriceCents(asset, today)
        : asset.currentPriceCents;
      const gainClass = pos.gainCents > 0 ? "inv-gain" : pos.gainCents < 0 ? "inv-loss" : "inv-neutral";

      body.append(
        metricItem("Quantidade", qtyFormatter.format(asset.quantity)),
        metricItem("Preço médio", formatCents(asset.avgCostCents)),
        metricItem(
          asset.quoteSource === "fixed_rate" ? "Preço estimado" : "Preço atual",
          formatCents(unitPriceCents),
        ),
        metricItem("Investido", formatCents(pos.investedCents)),
        metricItem("Valor atual", formatCents(pos.currentValueCents)),
        metricItem(
          "Resultado",
          `${formatCents(pos.gainCents)} (${formatSignedPct(pos.gainPct)})`,
          gainClass,
        ),
      );
    } catch {
      body.append(el("p", "inv-loss", "Valor fora do intervalo seguro para cálculo."));
    }

    const meta = el("div", "inv-asset-meta");
    meta.append(el("span", "", `Compra: ${formatDateBr(asset.purchaseDate) || asset.purchaseDate}`));
    if (asset.quoteSource === "fixed_rate") {
      const rateLabel = asset.annualRateBps !== undefined
        ? `${formatBpsForInput(asset.annualRateBps)}% a.a.`
        : "taxa não definida";
      meta.append(el("span", "inv-fixed-note", `Rendimento estimado (ACT/365) · ${rateLabel}`));
    } else if (asset.lastQuotedAt) {
      meta.append(el("span", "", `Cotação: ${formatTimestampBr(asset.lastQuotedAt)}`));
    }
    if (asset.notes) {
      meta.append(el("span", "inv-asset-notes", asset.notes));
    }

    const actions = el("div", "inv-asset-actions");
    const editBtn = el("button", "inv-btn-secondary inv-btn-sm", "Editar");
    editBtn.type = "button";
    editBtn.addEventListener("click", () => startEdit(asset));

    const deleteBtn = el("button", "inv-btn-danger inv-btn-sm", "Excluir");
    deleteBtn.type = "button";
    deleteBtn.addEventListener("click", () => {
      if (!window.confirm(`Excluir o ativo ${asset.symbol} (${asset.name})?`)) return;
      const state = getState();
      const nextInvestments = (state.investments ?? []).filter((item) => item.id !== asset.id);
      const saved = onStateChange(
        { ...state, investments: nextInvestments },
        `Ativo ${asset.symbol} excluído.`,
      );
      if (saved) {
        if (editingAsset?.id === asset.id) resetForm();
        bannerStatus = `Ativo ${asset.symbol} excluído.`;
        bannerErrors = [];
        bannerNotes = [];
        render();
      } else {
        bannerStatus = "";
        bannerErrors = ["Não foi possível salvar a exclusão do ativo."];
        renderBanner();
      }
    });

    actions.append(editBtn, deleteBtn);
    card.append(header, body, meta, actions);
    return card;
  }

  function stopAutoRefresh() {
    if (autoRefreshTimer !== null) {
      window.clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
  }

  function startAutoRefresh() {
    stopAutoRefresh();
    autoRefreshTimer = window.setInterval(() => {
      if (!container.isConnected) {
        stopAutoRefresh();
        return;
      }
      if (!isRefreshing) {
        void runQuoteRefresh(false);
      }
    }, AUTO_REFRESH_INTERVAL_MS);
  }

  /** @param {boolean} force */
  async function runQuoteRefresh(force) {
    if (isRefreshing) return;
    const state = getState();
    const investments = state.investments ?? [];
    if (investments.length === 0) {
      bannerStatus = "Adicione pelo menos um ativo antes de atualizar cotações.";
      bannerErrors = [];
      bannerNotes = [];
      renderBanner();
      return;
    }

    isRefreshing = true;
    refreshBtn.disabled = true;
    refreshBtn.textContent = "Atualizando...";
    bannerStatus = "Buscando cotações...";
    bannerErrors = [];
    bannerNotes = [];
    renderBanner();

    try {
      const { supabaseConfig, session } = getSupabaseContext();
      const result = await refreshQuotes(investments, {
        supabaseConfig, force,
        getB3Session: supabaseConfig && session
          ? () => getQuoteSession(supabaseConfig.url, session.user.id)
          : undefined,
      });
      const requested = new Set(investments);
      let updatedCount = 0;
      let skipped = false;
      const latestState = getState();
      const currentInvestments = latestState.investments ?? [];
      const nextInvestments = currentInvestments.map((asset) => {
        if (!AUTO_QUOTED_SOURCES.has(asset.quoteSource)) return asset;
        const sym = asset.symbol.trim().toUpperCase();
        const update = result.updates[`${asset.quoteSource}:${sym}`];
        if (!update || update.source !== asset.quoteSource || !Number.isSafeInteger(update.priceCents) || update.priceCents <= 0) {
          return asset;
        }
        // Não substitui edições, restaurações ou cotações mais recentes durante a consulta.
        if (!requested.has(asset) || asset === editingAsset ||
            (asset.lastQuotedAt && Date.parse(update.lastQuotedAt) <= Date.parse(asset.lastQuotedAt))) {
          skipped = true;
          return asset;
        }
        updatedCount += 1;
        return {
          ...asset,
          currentPriceCents: update.priceCents,
          lastQuotedAt: update.lastQuotedAt,
        };
      });

      bannerErrors = result.errors.map((err) => `${err.symbol}: ${err.reason}`);
      bannerNotes = result.notes.map((note) => `${note.symbol}: ${note.message}`);

      if (updatedCount > 0) {
        const msg = `${updatedCount} ${updatedCount === 1 ? "cotação atualizada" : "cotações atualizadas"}. Consulta em ${formatTimestampBr(result.updatedAt)}.`;
        const saved = onStateChange({ ...latestState, investments: nextInvestments }, msg);
        bannerStatus = saved ? msg : "Cotações obtidas, mas não foi possível salvar no armazenamento.";
      } else if (skipped) {
        bannerStatus = "Cotações mantidas. Ativos editados ou já atualizados foram preservados.";
      } else if (bannerErrors.length > 0) {
        bannerStatus = "Nenhuma cotação automática foi atualizada.";
      } else {
        bannerStatus = "Nenhum ativo elegível para cotação automática (ativos manuais ou renda fixa).";
      }
      render();
    } catch {
      bannerStatus = "";
      bannerErrors = ["Falha inesperada ao buscar cotações. Tente novamente mais tarde."];
      renderBanner();
    } finally {
      isRefreshing = false;
      refreshBtn.disabled = false;
      refreshBtn.textContent = "Atualizar cotações agora";
    }
  }

  refreshBtn.addEventListener("click", () => {
    void runQuoteRefresh(true);
  });

  cdiBtn.addEventListener("click", async () => {
    if (isFetchingCdi) return;
    isFetchingCdi = true;
    const requestRevision = formRevision;
    const previousRate = annualRateInput.value;
    cdiBtn.disabled = true;
    cdiBtn.textContent = "Buscando CDI...";
    try {
      const quote = await fetchCdiQuote({ force: true });
      if (quote === null) {
        bannerStatus = "";
        bannerErrors = ["Não foi possível obter a taxa CDI do Banco Central agora. Você pode informá-la manualmente."];
        renderBanner();
      } else {
        const { bps, date } = quote;
        cdiDate = formatDateBr(date);
        latestCdiBps = bps;
        renderCdiBadge();
        if (quoteSourceSelect.value === "fixed_rate" && formRevision === requestRevision &&
            annualRateInput.value === previousRate) {
          annualRateInput.value = formatBpsForInput(bps);
        }
        bannerStatus = `CDI de ${cdiDate} · ${formatBpsForInput(bps)}% a.a.`;
        bannerErrors = [];
        bannerNotes = [];
        renderBanner();
      }
    } catch {
      bannerStatus = "";
      bannerErrors = ["Erro ao consultar a API do Banco Central."];
      renderBanner();
    } finally {
      isFetchingCdi = false;
      cdiBtn.disabled = false;
      cdiBtn.textContent = "Buscar último CDI publicado";
    }
  });

  autoCheckbox.addEventListener("change", () => {
    if (autoCheckbox.checked) {
      startAutoRefresh();
      bannerStatus = "Auto-atualização ativada (a cada 5 minutos).";
      bannerErrors = [];
      renderBanner();
    } else {
      stopAutoRefresh();
      bannerStatus = "Auto-atualização desativada.";
      bannerErrors = [];
      renderBanner();
    }
  });

  newAssetBtn.addEventListener("click", () => {
    resetForm();
    formDetails.open = true;
    symbolInput.focus();
  });

  quoteSourceSelect.addEventListener("change", syncAnnualRateVisibility);

  cancelBtn.addEventListener("click", () => {
    resetForm();
    formDetails.open = false;
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    clearFormError();

    /** @type {string[]} */
    const parseErrors = [];
    const symbol = symbolInput.value.trim();
    const name = nameInput.value.trim();
    const assetClass = /** @type {AssetClass} */ (assetClassSelect.value);
    const quoteSource = /** @type {QuoteSource} */ (quoteSourceSelect.value);
    const quantity = parsePositiveQuantity(quantityInput.value);
    const avgCostCents = parseNonNegativeBrlToCents(avgCostInput.value);
    const currentPriceCents = parseNonNegativeBrlToCents(currentPriceInput.value);
    const purchaseDate = parseDateBr(purchaseDateInput.value);
    if (!purchaseDate) {
      showFormErrors(["Informe a data da compra no formato DD/MM/AAAA."]);
      return;
    }
    const notes = notesInput.value.trim();

    if (quantity === null) {
      parseErrors.push("Informe uma quantidade válida maior que zero (ex.: 10 ou 0,0125).");
    }
    if (avgCostCents === null) {
      parseErrors.push("Informe um preço médio válido em R$ (aceita 0,00).");
    }
    if (currentPriceCents === null) {
      parseErrors.push("Informe um preço atual válido em R$ (aceita 0,00).");
    }

    /** @type {number | undefined} */
    let annualRateBps;
    if (quoteSource === "fixed_rate") {
      const parsedBps = parseAnnualRatePctToBps(annualRateInput.value);
      if (parsedBps === null) {
        parseErrors.push("Informe uma taxa anual válida em % a.a. (ex.: 14,90).");
      } else {
        annualRateBps = parsedBps;
      }
    }

    if (parseErrors.length > 0) {
      showFormErrors(parseErrors);
      return;
    }

    const state = getState();
    const currentList = state.investments ?? [];
    const existing = editingAsset;
    if (existing && !currentList.includes(existing)) {
      showFormErrors(["A carteira mudou. Cancele a edição e confira o ativo antes de continuar."]);
      return;
    }

    /** @type {InvestmentAsset} */
    const candidate = {
      id: existing ? existing.id : createAssetId(),
      symbol,
      name,
      assetClass,
      quantity: /** @type {number} */ (quantity),
      avgCostCents: /** @type {number} */ (avgCostCents),
      currentPriceCents: /** @type {number} */ (currentPriceCents),
      quoteSource,
      purchaseDate,
    };
    if (annualRateBps !== undefined) {
      candidate.annualRateBps = annualRateBps;
    }
    if (notes) {
      candidate.notes = notes;
    }
    if (
      existing?.lastQuotedAt &&
      existing.symbol === candidate.symbol &&
      existing.quoteSource === candidate.quoteSource &&
      existing.currentPriceCents === candidate.currentPriceCents
    ) {
      candidate.lastQuotedAt = existing.lastQuotedAt;
    }

    const validation = validateInvestmentAsset(candidate);
    if (!validation.ok) {
      showFormErrors(validation.errors);
      return;
    }

    const nextInvestments = existing
      ? currentList.map((item) => (item.id === existing.id ? candidate : item))
      : [...currentList, candidate];

    const actionMsg = existing
      ? `Ativo ${candidate.symbol} atualizado.`
      : `Ativo ${candidate.symbol} adicionado.`;

    const saved = onStateChange({ ...state, investments: nextInvestments }, actionMsg);
    if (!saved) {
      showFormErrors(["Não foi possível salvar o ativo. Verifique o alerta do aplicativo."]);
      return;
    }

    resetForm();
    formDetails.open = false;
    bannerStatus = actionMsg;
    bannerErrors = [];
    bannerNotes = [];
    render();
  });

  function render() {
    const investments = getState().investments ?? [];
    syncAnnualRateVisibility();
    renderCdiBadge();
    renderBanner();
    renderPortfolioView(investments);
  }

  if ((getState().investments ?? []).length === 0) {
    formDetails.open = true;
  }
  render();

  return { render };
}
