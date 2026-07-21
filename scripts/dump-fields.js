import { chromium } from "playwright";
import fs from "node:fs";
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
    console.error("No iApps page found. Navigate to a ParametricConfig page first.");
    await browser.close();
    process.exit(1);
  }
  if (!/ParametricConfig/i.test(page.url())) {
    console.error("Page is not on ParametricConfig. URL:", page.url());
    await browser.close();
    process.exit(1);
  }

  // LEFT PANEL: enumerate the available-fields library.
  // It is likely virtualized, so scroll its container to load all rows.
  const left = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const search = document.querySelector('input[name="selectFields"]');
    // Find the scroll container that holds the list items near the search box.
    let container = search ? search.closest("div") : null;
    // Heuristic: climb to a scrollable ancestor.
    let node = container;
    for (let i = 0; i < 6 && node; i++) {
      if (node.scrollHeight > node.clientHeight + 20) break;
      node = node.parentElement;
    }
    const scroller = node || document.scrollingElement;

    const seen = new Map();
    const collect = () => {
      // Items appear as a bold name + a smaller key line. Capture both.
      const items = [
        ...document.querySelectorAll(
          'div, li, a'
        ),
      ];
      for (const el of items) {
        const txt = (el.innerText || "").trim();
        if (!txt || txt.length > 120) continue;
        // An item has two lines: "Display Name\nkey" with a chevron.
        if (el.children.length <= 3 && /\n/.test(txt)) {
          const [name, ...rest] = txt.split("\n").map((s) => s.trim());
          const key = rest.filter(Boolean).pop() || "";
          if (name && key && name !== key && key.length < 60 && !/\s{2,}/.test(key)) {
            seen.set(name + "||" + key, { name, key });
          }
        }
      }
    };

    for (let i = 0; i < 60; i++) {
      collect();
      scroller.scrollTop = Math.min(
        scroller.scrollTop + scroller.clientHeight * 0.8,
        scroller.scrollHeight
      );
      await sleep(120);
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
        collect();
        break;
      }
    }
    return [...seen.values()];
  });

  // RIGHT TABLE: fields currently on this part (label+key) and their control type.
  const right = await page.evaluate(() => {
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const rows = [...document.querySelectorAll("tr")].filter(vis);
    const out = [];
    for (const tr of rows) {
      const cells = [...tr.children];
      if (cells.length < 2) continue;
      const labelTxt = (cells[0].innerText || "").trim();
      if (!labelTxt || /Parametric Field/i.test(labelTxt)) continue;
      const [name, ...rest] = labelTxt.split("\n").map((s) => s.trim());
      const key = rest.filter(Boolean).pop() || "";
      const valCell = cells[1];
      let control = "unknown";
      if (valCell.querySelector('input[type="text"], input.form-control')) control = "text";
      if (valCell.querySelector("select")) control = "select";
      if (valCell.querySelector('.tag, [class*=chip], [class*=multiselect], [class*=vs__]'))
        control = "tagselect";
      if (/Select option/i.test(valCell.innerText || "")) control = "dropdown";
      out.push({ name, key, control, sample: (valCell.innerText || "").trim().slice(0, 40) });
    }
    return out;
  });

  const result = {
    url: page.url(),
    leftLibraryCount: left.length,
    rightRowCount: right.length,
    leftLibrary: left.sort((a, b) => a.name.localeCompare(b.name)),
    rightRows: right,
  };
  fs.writeFileSync("fields-dump.json", JSON.stringify(result, null, 2));
  console.log(
    `left library: ${left.length} fields | right table: ${right.length} rows`
  );
  console.log("Wrote fields-dump.json");
  console.log("\nFirst 15 left-library entries:");
  console.log(JSON.stringify(result.leftLibrary.slice(0, 15), null, 2));

  await browser.close();
  console.log("\nDetached (Chrome stays open).");
}

main();
