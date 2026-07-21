import { chromium } from "playwright";
import { CDP_ENDPOINT } from "./config.js";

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
    console.error("No ParametricConfig page found.");
    await browser.close();
    process.exit(1);
  }

  // Type a distinctive term, then dump the DOM subtree around the search box
  // so we can see the exact container/item class names of the left list.
  const search = page.locator('input[name="selectFields"]').first();
  await search.click();
  await search.fill("");
  await search.fill("Ethernet");
  await page.waitForTimeout(700);

  const info = await page.evaluate(() => {
    const search = document.querySelector('input[name="selectFields"]');
    // Walk up to a reasonable container and print structure with classes.
    let root = search;
    for (let i = 0; i < 4 && root.parentElement; i++) root = root.parentElement;

    const describe = (el, depth = 0, max = 4) => {
      if (depth > max) return "";
      const cls = (el.className && typeof el.className === "string")
        ? "." + el.className.trim().split(/\s+/).join(".")
        : "";
      const txt = (el.children.length === 0)
        ? " «" + (el.innerText || "").trim().slice(0, 30) + "»"
        : "";
      let s = "  ".repeat(depth) + el.tagName.toLowerCase() + cls + txt + "\n";
      for (const ch of [...el.children].slice(0, 6))
        s += describe(ch, depth + 1, max);
      return s;
    };
    return describe(root);
  });

  console.log("=== DOM around left search (filtered to 'Ethernet') ===");
  console.log(info);

  await search.fill("");
  await browser.close();
}

main();
