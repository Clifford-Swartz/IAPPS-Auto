import { chromium } from "playwright";
import { CDP_ENDPOINT } from "./config.js";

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

  console.log("URL before:", page.url());

  // Find the "Parametric Columns" tab in the right-side rail and click it.
  const tab = page
    .locator("a, button, div, li", { hasText: /Parametric Columns/i })
    .filter({ has: page.locator("text=/^Parametric Columns$/i") })
    .first();

  // Fallback: simplest text match on the rail.
  const clickable = page.getByText(/Parametric Columns/i).first();
  await clickable.scrollIntoViewIfNeeded().catch(() => {});
  await clickable.click({ timeout: 5000 });
  console.log("clicked Parametric Columns");
  await page.waitForTimeout(2500);

  console.log("URL after :", page.url());

  // Dump every labeled field in the parametric section.
  const fields = await page.evaluate(() => {
    const vis = (e) =>
      !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const out = { inputs: [], selects: [], rows: [] };

    [...document.querySelectorAll("input")].filter(vis).forEach((e) =>
      out.inputs.push({
        name: e.name || "",
        placeholder: e.placeholder || "",
        type: e.type,
        value: (e.value || "").slice(0, 30),
        cls: e.className,
      })
    );
    [...document.querySelectorAll("select")].filter(vis).forEach((e) =>
      out.selects.push({
        name: e.name || "",
        cls: e.className,
        options: [...e.options].slice(0, 6).map((o) => o.text),
      })
    );

    // Try to capture label -> control pairs by scanning rows.
    [...document.querySelectorAll("tr, .row, .form-group, .field")]
      .filter(vis)
      .forEach((row) => {
        const labelEl = row.querySelector("label, td, th, .label, .col");
        const ctrl = row.querySelector("input, select, textarea");
        const label = labelEl ? (labelEl.innerText || "").trim().slice(0, 50) : "";
        if (label && ctrl) {
          out.rows.push({
            label,
            ctrl: ctrl.tagName.toLowerCase(),
            name: ctrl.name || "",
            placeholder: ctrl.placeholder || "",
          });
        }
      });
    return out;
  });

  console.log("\n=== PARAMETRIC: input count ===", fields.inputs.length);
  console.log("=== PARAMETRIC: select count ===", fields.selects.length);
  console.log("\n=== LABEL -> CONTROL ROWS (first 70) ===");
  console.log(JSON.stringify(fields.rows.slice(0, 70), null, 2));
  console.log("\n=== RAW INPUTS (first 70) ===");
  console.log(JSON.stringify(fields.inputs.slice(0, 70), null, 2));
  console.log("\n=== RAW SELECTS (first 70) ===");
  console.log(JSON.stringify(fields.selects.slice(0, 70), null, 2));

  await browser.close();
  console.log("\nDetached (Chrome stays open).");
}

main();
