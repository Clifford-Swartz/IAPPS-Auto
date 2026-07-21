import { chromium } from "playwright";
import { CDP_ENDPOINT } from "./config.js";

const TERMS = process.argv.slice(2);

function pickPage(browser) {
  for (const ctx of browser.contexts())
    for (const page of ctx.pages())
      if (/ParametricConfig/i.test(page.url())) return page;
  return null;
}

async function readLeft(page) {
  return page.$$eval("div.selfieldsList div.selfieldsListItems", (items) =>
    items
      .map((it) => {
        const txt = (it.innerText || "").trim();
        if (!txt) return null;
        const lines = txt.split("\n").map((s) => s.trim()).filter(Boolean);
        // Expect [displayName, key] (chevron is an svg, not text)
        if (lines.length < 1) return null;
        return { name: lines[0], key: lines[lines.length - 1] };
      })
      .filter(Boolean)
  );
}

async function main() {
  const browser = await chromium.connectOverCDP(CDP_ENDPOINT);
  const page = pickPage(browser);
  if (!page) {
    console.error("No ParametricConfig page found.");
    await browser.close();
    process.exit(1);
  }
  const search = page.locator('input[name="selectFields"]').first();

  for (const term of TERMS) {
    await search.click();
    await search.fill("");
    await page.waitForTimeout(200);
    await search.fill(term);
    await page.waitForTimeout(600);
    const res = await readLeft(page);
    console.log(`\n=== "${term}" -> ${res.length} item(s) ===`);
    res.forEach((r) => console.log(`   "${r.name}"  ||  key="${r.key}"`));
  }

  await search.fill("");
  await browser.close();
  console.log("\nDetached.");
}

main();
