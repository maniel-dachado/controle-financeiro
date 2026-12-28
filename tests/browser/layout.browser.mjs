import { test } from "node:test";
import assert from "node:assert/strict";
import { openSite } from "./session.mjs";

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 820]]) {
  test(`Navegação e largura das cinco abas em ${width}px`, async (t) => {
    const page = await openSite(t, width, height);
    for (const tab of ["home", "entry", "history", "budgets", "more"]) {
      await page.locator(`[data-tab="${tab}"]`).click();
      assert.equal(await page.locator("[data-panel]:visible").getAttribute("data-panel"), tab);
      assert.equal(await page.locator(".tabbar [aria-current]").getAttribute("data-tab"), tab);
      const issues = await page.evaluate(() => {
        const viewport = document.documentElement.clientWidth;
        const failures = [];
        if (document.documentElement.scrollWidth > viewport) failures.push("Rolagem horizontal");
        const nav = document.querySelector(".tabbar");
        const fixed = getComputedStyle(nav).position === "fixed";
        window.scrollTo(0, document.documentElement.scrollHeight);
        const top = nav.getBoundingClientRect().top;
        for (const el of document.querySelectorAll(".tabbar a, main button, main select, main input, .card, .balance")) {
          const rect = el.getBoundingClientRect();
          if (!rect.width || !rect.height) continue;
          const label = el.id || el.name || el.className || el.textContent.slice(0, 30);
          if (rect.left < -1 || rect.right > viewport + 1) failures.push(`Fora da tela: ${label}`);
          if (fixed && !nav.contains(el) && rect.bottom > top + 1) failures.push(`Coberto pela barra: ${label}`);
          if (el.matches(".tabbar a, button") && el.scrollWidth > el.clientWidth + 1) failures.push(`Texto cortado: ${label}`);
        }
        return failures;
      });
      assert.deepEqual(issues, [], tab + " em " + width + "px");
    }
  });
}
