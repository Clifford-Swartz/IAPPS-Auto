import { chromium } from "playwright";
import { CDP_ENDPOINT } from "./config.js";

function pickPage(browser) {
  for (const ctx of browser.contexts()) {
    for (const page of ctx.pages()) {
      if (/\/\/iapps\//i.test(page.url())) return page;
    }
  }
  return null;
}

async function main() {
  const browser = await chromium.connectOverCDP(CDP_ENDPOINT);
  const page = pickPage(browser);
  if (!page) {
    console.error("No iApps page found.");
    await browser.close();
    process.exit(1);
  }

  console.log("URL:", page.url());

  // Inputs
  const inputs = await page.$$eval("input", (els) =>
    els.map((e) => ({
      type: e.type,
      placeholder: e.placeholder,
      id: e.id,
      name: e.name,
      cls: e.className,
      visible: !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length),
    }))
  );
  console.log("\n=== INPUTS ===");
  console.log(JSON.stringify(inputs, null, 2));

  // Buttons + clickable elements with text
  const buttons = await page.$$eval(
    "button, a, .btn, [role=button]",
    (els) =>
      els
        .map((e) => ({
          tag: e.tagName.toLowerCase(),
          text: (e.innerText || e.textContent || "").trim().slice(0, 40),
          id: e.id,
          cls: e.className,
          visible: !!(
            e.offsetWidth ||
            e.offsetHeight ||
            e.getClientRects().length
          ),
        }))
        .filter((e) => e.text && e.visible)
  );
  console.log("\n=== BUTTONS / CLICKABLES (visible, with text) ===");
  console.log(JSON.stringify(buttons, null, 2));

  await browser.close();
  console.log("\nDetached (Chrome stays open).");
}

main();
