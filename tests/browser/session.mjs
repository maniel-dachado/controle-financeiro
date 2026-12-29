import { chromium } from "playwright-core";
import assert from "node:assert/strict";

export async function openSite(t, width = 1280, height = 820, path = "./") {
  const base = new URL(process.env.SITE_URL || "http://127.0.0.1:8187/");
  // No GitHub Pages, a raiz do app pode ser /nome-do-repositorio/.
  if (!base.pathname.endsWith("/") && !base.pathname.endsWith("/index.html")) base.pathname += "/";
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome", headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width, height }, locale: "pt-BR", timezoneId: "America/Sao_Paulo",
    baseURL: base.href,
    isMobile: width < 700, hasTouch: width < 700,
  });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", r => { if (r.status() >= 400) errors.push(r.status() + " " + r.url()); });
  t.after(() => assert.deepEqual(errors, []));
  page.setDefaultTimeout(4500);
  await page.goto(path, { timeout: 30000 });
  await page.waitForSelector("#tx-form fieldset:enabled", { state: "attached" });
  return page;
}
