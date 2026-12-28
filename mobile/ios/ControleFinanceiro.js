// Scriptable para iPhone. Execute no app para importar o resumo local.
// Na tela inicial, use o parâmetro "mostrar" para revelar o saldo.
const files = FileManager.local();
const path = files.joinPath(files.documentsDirectory(), "controle-financeiro-widget-v1.json");
const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const pad = n => String(n).padStart(2, "0");

function formatBalance(cents) {
  const digits = String(Math.abs(cents)).padStart(3, "0");
  const whole = digits.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (cents < 0 ? "−" : "") + "R$ " + whole + "," + digits.slice(-2);
}

// O JavaScriptCore do Scriptable pode não oferecer a classe URL do navegador.
// Aceita apenas destinos HTTPS sem credenciais. Descarta parâmetros e fragmentos.
function safeBase(value) {
  if (typeof value !== "string") return null;
  const base = value.split(/[?#]/, 1)[0];
  const parts = /^https:\/\/([a-z0-9.-]+)(?::(\d{1,5}))?(\/(?:[a-z0-9._~/-]|%[\da-f]{2})*)?$/i.exec(base);
  if (!parts || (parts[2] && (+parts[2] < 1 || +parts[2] > 65535))) return null;
  const host = parts[1];
  const labels = host.split(".");
  if (host.length > 253 || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))) return null;
  if (/^\d+$/.test(labels[labels.length - 1]) &&
      (labels.length !== 4 || labels.some(label => !/^(0|[1-9]\d{0,2})$/.test(label) || +label > 255))) return null;
  return base;
}

// Date.parse pode normalizar uma data impossível para o mês seguinte.
function validTimestamp(value) {
  if (typeof value !== "string" ||
      !/^(?!0000)\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:(?:0\d|1[0-7]):[0-5]\d|18:00))$/.test(value) ||
      !Number.isFinite(Date.parse(value))) return false;
  const day = value.slice(0, 10);
  const utc = new Date(day + "T00:00:00Z");
  return Number.isFinite(utc.getTime()) && utc.toISOString().slice(0, 10) === day;
}

function parseSummary(text) {
  const data = JSON.parse(text.replace(/^\uFEFF/, ""));
  if (!data || data.schemaVersion !== 1 || data.kind !== "finance-widget" ||
      typeof data.month !== "string" || !/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(data.month) ||
      !Number.isSafeInteger(data.balanceCents) ||
      !validTimestamp(data.updatedAt) ||
      (data.appUrl !== null && typeof data.appUrl !== "string")) {
    throw new Error("Resumo inválido");
  }
  // Nunca copie o arquivo inteiro, mesmo que ele inclua dados extras.
  return {
    schemaVersion: 1, kind: "finance-widget", month: data.month,
    balanceCents: data.balanceCents, updatedAt: data.updatedAt, appUrl: safeBase(data.appUrl),
  };
}

function readLocal() {
  try {
    return files.fileExists(path) ? parseSummary(files.readString(path)) : null;
  } catch {
    return null;
  }
}

function makeWidget(data) {
  const widget = new ListWidget();
  widget.backgroundColor = new Color("#064c45");
  widget.setPadding(14, 14, 14, 14);
  function line(value, font, color) {
    const text = widget.addText(value);
    text.font = font;
    text.textColor = new Color(color);
    text.lineLimit = 1;
    text.minimumScaleFactor = 0.46;
  }
  line("FINANÇAS", Font.boldSystemFont(11), "#aef5ce");
  widget.addSpacer();
  if (!data) {
    line("Sem resumo", Font.boldSystemFont(18), "#ffffff");
    widget.addSpacer(5);
    line("Importe no Scriptable", Font.systemFont(12), "#d8f6e5");
    return widget;
  }
  const [year, month] = data.month.split("-");
  line("Saldo · " + months[+month - 1] + " " + year, Font.mediumSystemFont(14), "#d8f6e5");
  widget.addSpacer(4);
  const visible = String(args.widgetParameter || "").trim().toLowerCase() === "mostrar";
  line(visible ? formatBalance(data.balanceCents) : "••••••", Font.boldSystemFont(24), "#ffffff");
  widget.addSpacer();
  const date = new Date(data.updatedAt);
  line("Resumo gerado em", Font.systemFont(11), "#aef5ce");
  line(pad(date.getDate()) + "/" + pad(date.getMonth() + 1) + "/" + date.getFullYear() +
    " · " + pad(date.getHours()) + ":" + pad(date.getMinutes()), Font.mediumSystemFont(12), "#ffffff");
  if (data.appUrl) widget.url = data.appUrl + "?widget=1";
  return widget;
}

async function ask(title, message, options) {
  const dialog = new Alert();
  dialog.title = title;
  dialog.message = message;
  for (const option of options) dialog.addAction(option);
  dialog.addCancelAction("Cancelar");
  return await dialog.presentAlert();
}

async function configure() {
  const action = await ask("Controle Financeiro", "O resumo fica salvo neste aparelho.",
    ["Importar resumo JSON", "Ver prévia", "Apagar resumo local"]);
  if (action === 1) return await makeWidget(readLocal()).presentSmall();
  if (action === 2) {
    if (await ask("Apagar o resumo?", "O arquivo original e o app não serão alterados.", ["Apagar"]) === 0 &&
        files.fileExists(path)) files.remove(path);
    return;
  }
  if (action !== 0) return;
  const paths = await DocumentPicker.open(["public.json"]);
  if (!paths || !paths.length) return;
  if (paths.length !== 1) throw new Error("Escolha um resumo");
  const data = parseSummary(files.readString(paths[0]));
  const previous = readLocal();
  const older = previous && Date.parse(data.updatedAt) < Date.parse(previous.updatedAt);
  const message = (older ? "Atenção! Este arquivo é mais antigo que o resumo salvo.\n\n" : "") +
    "Usar o resumo de " + data.month + "?";
  const choice = await ask("Confirmar importação", data.appUrl
    ? message + "\n\nConfira o endereço antes de habilitar o toque.\n" + data.appUrl + "?widget=1"
    : message + "\n\nSem endereço HTTPS compatível.", data.appUrl
    ? ["Salvar sem link", "Salvar com link"] : ["Salvar sem link"]);
  if (choice < 0) return;
  if (choice === 0) data.appUrl = null;
  files.writeString(path, JSON.stringify(data));
  await makeWidget(data).presentSmall();
}

if (config.runsInWidget) {
  Script.setWidget(makeWidget(readLocal()));
} else if (config.runsInApp) {
  try {
    await configure();
  } catch {
    const error = new Alert();
    error.title = "Operação não concluída";
    error.message = "Confira o acesso aos arquivos e escolha um único JSON de resumo do widget.";
    error.addAction("OK");
    await error.presentAlert();
  }
}
Script.complete();
