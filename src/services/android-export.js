const APP_ORIGIN = "https://appassets.androidplatform.net";

export function isAndroidAppOrigin() {
  return window.location.origin === APP_ORIGIN;
}

/**
 * @param {string} filename
 * @param {string} json
 * @returns {boolean} Indica se o Android recebeu a solicitação de exportação.
 */
export function requestAndroidExport(filename, json) {
  if (!isAndroidAppOrigin() || window.top !== window) return false;
  const host = /** @type {Window & {AndroidExport?: {saveJson(filename: string, json: string): void}}} */ (window);
  if (typeof host.AndroidExport?.saveJson !== "function") return false;
  host.AndroidExport.saveJson(filename, json);
  return true;
}
