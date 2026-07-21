import { chromium } from "playwright";
import { CDP_ENDPOINT } from "./config.js";

const PART = process.argv[2] || "PIC32CM1216PL10064";

function pickPage(browser) {
  for (const ctx of browser.contexts())
    for (const page of ctx.pages())
      if (/\/\/iapps\//i.test(page.url())) return page;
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

  const input = page.locator('input[name="Device"]');
  await input.click();
  await input.fill("");
  await input.pressSequentially(PART, { delay: 60 });
  await page.waitForTimeout(1200);

  // Click the matching suggestion in the autocomplete list.
  const suggestion = page.locator("div.suggestions li.item", { hasText: PART }).first();
  const count = await suggestion.count();
  console.log(`suggestion matches found: ${count}`);
  if (count > 0) {
    await suggestion.click();
    console.log("clicked suggestion");
  } else {
    console.log("no suggestion item to click; leaving typed text as-is");
  }
  await page.waitForTimeout(400);
  console.log("input value now:", JSON.stringify(await input.inputValue()));

  const urlBefore = page.url();
  await page.locator("button.btn-success", { hasText: "Next" }).click();
  console.log("clicked Next");

  // Wait for the edit form to render (URL change or new inputs appearing).
  await page.waitForTimeout(2500);
  const urlAfter = page.url();
  console.log("URL before:", urlBefore);
  console.log("URL after :", urlAfter);

  // Count form fields now present.
  const summary = await page.evaluate(() => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const inputs = [...document.querySelectorAll("input")].filter(vis);
    const selects = [...document.querySelectorAll("select")].filter(vis);
    const textareas = [...document.querySelectorAll("textarea")].filter(vis);
    return {
      inputCount: inputs.length,
      selectCount: selects.length,
      textareaCount: textareas.length,
      firstInputs: inputs.slice(0, 10).map((e) => ({
        name: e.name,
        placeholder: e.placeholder,
        value: (e.value || "").slice(0, 30),
      })),
      headings: [...document.querySelectorAll("h1,h2,h3,h4,label,legend")]
        .filter(vis)
        .slice(0, 20)
        .map((e) => (e.innerText || "").trim())
        .filter(Boolean),
    };
  });
  console.log("\n=== EDIT FORM SUMMARY ===");
  console.log(JSON.stringify(summary, null, 2));

  await browser.close();
  console.log("\nDetached (Chrome stays open).");
}

main();
