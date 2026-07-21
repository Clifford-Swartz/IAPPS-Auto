import { chromium } from "playwright";
import { CDP_ENDPOINT } from "./config.js";

const TERMS = process.argv.slice(2);
if (!TERMS.length) {
  console.error('Usage: node scripts/search-fields.js "CPU" "Packages" ...');
  process.exit(1);
}

function pickPage(browser) {
  for (const ctx of browser.contexts())
    for (const page of ctx.pages())
      if (/ParametricConfig/i.test(page.url())) return page;
  return null;
}

async function main() {
  const browser = await chromium.connectOverCDP(CDP_ENDPOINT);
  const page = pickPage(browser);
  if (!page) {
    console.error("No ParametricConfig page found. Open one in the window first.");
    await browser.close();
    process.exit(1);
  }

  const search = page.locator('input[name="selectFields"]').first();

  for (const term of TERMS) {
    await search.click();
    await search.fill("");
    await page.waitForTimeout(250);
    await search.fill(term);
    await page.waitForTimeout(700);

    const results = await page.evaluate(() => {
      const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
      // Collect two-line items (name + key) currently shown in the left list.
      const out = [];
      for (const el of document.querySelectorAll("div, li, a")) {
        if (!vis(el) || el.children.length > 3) continue;
        const txt = (el.innerText || "").trim();
        if (!txt || txt.length > 120 || !/\n/.test(txt)) continue;
        const lines = txt.split("\n").map((s) => s.trim()).filter(Boolean);
        if (lines.length >= 2) {
          const name = lines[0];
          const key = lines[lines.length - 1];
          if (name && key && name !== key && key.length < 60 && !/\s{2,}/.test(key))
            out.push(name + "  ||  " + key);
        }
      }
      return [...new Set(out)].slice(0, 12);
    });

    console.log(`\n=== search "${term}" ===`);
    if (results.length) results.forEach((r) => console.log("   " + r));
    else console.log("   (no matches in left panel)");
  }

  await search.fill("");
  await browser.close();
  console.log("\nDetached (Chrome stays open).");
}

main();
