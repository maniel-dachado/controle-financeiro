import {
  serializeCurrentState,
  parseBackupJson,
  saveState,
  StorageConflictError,
} from "../services/storage.js";
import { requestAndroidExport } from "../services/android-export.js";

/** @typedef {import("../domain/types.js").AppState} AppState */

/** @param {AppState} state */
function downloadBackup(state) {
  const json = serializeCurrentState(state);
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  const filename = `controle-financeiro-${today.getFullYear()}-${month}-${day}.json`;
  if (requestAndroidExport(filename, json)) return "Escolha onde salvar o backup no Android.";
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    return "Download solicitado. Confira o arquivo na pasta de downloads.";
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * @param {() => AppState} getState
 * @param {(state: AppState) => void} onRestore
 */
export function setupBackup(getState, onRestore) {
  const fileInput = /** @type {HTMLInputElement} */ (document.getElementById("import-json"));
  const status = /** @type {HTMLParagraphElement} */ (document.getElementById("backup-status"));
  const error = /** @type {HTMLParagraphElement} */ (document.getElementById("backup-error"));
  const exportButton = /** @type {HTMLButtonElement} */ (document.getElementById("export-json"));

  exportButton.addEventListener("click", () => {
    error.textContent = "";
    status.textContent = "";
    try {
      status.textContent = downloadBackup(getState());
    } catch (cause) {
      error.textContent = cause instanceof StorageConflictError
        ? cause.message
        : "Não foi possível gerar o arquivo de backup.";
    }
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    fileInput.value = "";
    fileInput.disabled = true;
    status.textContent = "";
    error.textContent = "";
    const previous = getState();
    let text;
    try {
      text = await file.text();
    } catch {
      error.textContent = "Não foi possível ler o arquivo selecionado.";
      return;
    } finally {
      fileInput.disabled = false;
    }

    let parsed;
    try {
      parsed = parseBackupJson(text);
    } catch (cause) {
      error.textContent = cause instanceof Error ? cause.message : "Não foi possível validar o backup.";
      return;
    }
    const { state, rejectedCount } = parsed;
    if (rejectedCount) {
      error.textContent = `Registros inválidos ou duplicados: ${rejectedCount}. Nenhum dado foi substituído.`;
      return;
    }
    if (getState() !== previous) {
      error.textContent = "Os dados mudaram durante a leitura. Selecione o arquivo novamente.";
      return;
    }

    const details = `Lançamentos: ${state.transactions.length}. Limites mensais: ${state.budgets.length}. Repetições: ${state.recurring?.length ?? 0}.`;
    const schedule = state.recurring?.length ? "\nAs repetições vencidas serão lançadas até hoje." : "";
    if (!window.confirm(`Substituir todos os dados locais pelo backup?\n${details}${schedule}\nEssa ação não pode ser desfeita.`)) {
      status.textContent = "Restauração cancelada.";
      return;
    }
    try {
      saveState(state);
    } catch (cause) {
      error.textContent = cause instanceof StorageConflictError
        ? cause.message
        : "Falha ao gravar o backup. Os dados locais foram mantidos.";
      return;
    }
    onRestore(state);
    status.textContent = `Backup restaurado. ${details}`;
  });
}
