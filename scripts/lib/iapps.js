// Core interactions with the iApps Param Manager UI, driven over CDP.
import { chromium } from "playwright";
import { CDP_ENDPOINT } from "../config.js";

export const norm = (s) =>
  String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export async function connect() {
  const browser = await chromium.connectOverCDP(CDP_ENDPOINT);
  const page = findIappsPage(browser);
  if (!page) {
    await browser.close();
    throw new Error("No iApps page found in the attached Chrome.");
  }
  return { browser, page };
}

export function findIappsPage(browser) {
  for (const ctx of browser.contexts())
    for (const p of ctx.pages()) if (/\/\/iapps\//i.test(p.url())) return p;
  return null;
}

// --- Navigation -----------------------------------------------------------

export async function gotoProductSearch(page) {
  const onSearch = /#\/ProductEdit/i.test(page.url());
  // If we're on another SPA route (e.g. ParametricConfig/ProductData), a hash
  // change alone may not remount the ProductEdit view, leaving a stale Device
  // input. Force a full reload so the search page mounts cleanly.
  if (!onSearch) {
    await page.goto("http://iapps/ProductManager/#/ProductEdit");
    await page.reload({ waitUntil: "domcontentloaded" });
  }
  await page.locator('input[name="Device"]').waitFor({
    state: "visible",
    timeout: 20000,
  });
  await page.waitForTimeout(500);
}

// Search a part, pick the autocomplete suggestion, click Next.
// Returns true if the part edit page loaded.
export async function openPart(page, part) {
  await gotoProductSearch(page);
  const input = page.locator('input[name="Device"]');
  const items = page.locator("div.suggestions li.item");

  // The first type right after a page (re)load sometimes doesn't fire the
  // autocomplete request. Retry the type a few times until suggestions appear.
  let gotSuggestions = false;
  for (let attempt = 0; attempt < 4 && !gotSuggestions; attempt++) {
    await input.click();
    await input.fill("");
    await page.waitForTimeout(150);
    await input.pressSequentially(part, { delay: 50 });
    try {
      await items.first().waitFor({ state: "visible", timeout: 4000 });
      gotSuggestions = true;
    } catch {
      // Nudge: clear and let the app settle before retrying.
      await input.fill("");
      await page.waitForTimeout(500);
    }
  }
  if (!gotSuggestions) return false;

  const n = await items.count();
  let picked = false;
  for (let i = 0; i < n; i++) {
    const t = (await items.nth(i).innerText()).trim();
    if (norm(t) === norm(part)) {
      await items.nth(i).click();
      picked = true;
      break;
    }
  }
  if (!picked && n > 0) {
    // Fall back to the first suggestion if no exact normalized match.
    await items.first().click();
    picked = true;
  }
  if (!picked) return false;
  await page.waitForTimeout(300);

  await page.locator("button.btn-success", { hasText: "Next" }).click();
  await page.waitForFunction(() => /#\/ProductData\//i.test(location.href), {
    timeout: 12000,
  }).catch(() => {});
  return /#\/ProductData\//i.test(page.url());
}

// From the part edit page, click the "Parametric Columns" tab.
export async function openParametrics(page) {
  const tab = page.getByText(/Parametric Columns/i).first();
  await tab.click({ timeout: 8000 });
  await page.waitForFunction(() => /ParametricConfig/i.test(location.href), {
    timeout: 10000,
  });
  await page.waitForTimeout(1200);
}

// --- Field discovery ------------------------------------------------------

// Read the right-table rows: name, key, control type, and a row index.
export async function readRightRows(page) {
  return page.$$eval(
    "div.chartFieldsBox table.table tbody tr",
    (rows) => {
      const vis = (e) =>
        !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
      const out = [];
      rows.forEach((tr, idx) => {
        if (!vis(tr)) return;
        const cells = [...tr.children];
        if (cells.length < 2) return;
        const labelTxt = (cells[0].innerText || "").trim();
        if (!labelTxt) return;
        const lines = labelTxt.split("\n").map((s) => s.trim()).filter(Boolean);
        const name = lines[0] || "";
        const key = lines[lines.length - 1] || "";
        const valCell = cells[1];
        let control = "unknown";
        if (valCell.querySelector('input[type="text"], input.form-control'))
          control = "text";
        if (valCell.querySelector("select")) control = "select";
        if (
          valCell.querySelector(
            '.tag, [class*=chip], [class*=multiselect], [class*=vs__]'
          )
        )
          control = "tagselect";
        if (/Select option/i.test(valCell.innerText || "")) control = "dropdown";
        out.push({ idx, name, key, control });
      });
      return out;
    }
  );
}

// Locator for the value <input> of a given right-table row index.
export function rightTextInput(page, idx) {
  return page
    .locator("div.chartFieldsBox table.table tbody tr")
    .nth(idx)
    .locator('input[type="text"], input.form-control')
    .first();
}

// Search the left panel and click the entry whose display name matches.
// Returns true if an entry was added.
// Build a set of progressively simpler search queries. The left-panel search
// is finicky with the full display string (parentheses/special chars can yield
// zero matches), but matches fine on a leading word/token. We always click the
// EXACT-name match among whatever results a query surfaces.
function searchQueries(displayName) {
  const qs = [];
  const firstWords = displayName.split(/\s+/).slice(0, 2).join(" ");
  const firstWord = displayName.split(/[\s(/]+/)[0];
  // Order: a couple words, single word, then full string as a last resort.
  for (const q of [firstWords, firstWord, displayName]) {
    if (q && q.length >= 2 && !qs.includes(q)) qs.push(q);
  }
  return qs;
}

export async function addFieldFromLeft(page, displayName) {
  const search = page.locator('input[name="selectFields"]').first();
  const items = page.locator("div.selfieldsList div.selfieldsListItems");
  const want = norm(displayName);

  for (const q of searchQueries(displayName)) {
    await search.click();
    await search.fill("");
    await page.waitForTimeout(250);
    await search.fill(q);

    try {
      await items.first().waitFor({ state: "visible", timeout: 3000 });
    } catch {
      continue; // this query yielded nothing; try the next
    }
    await page.waitForTimeout(300);

    const n = await items.count();
    for (let i = 0; i < n; i++) {
      const txt = (await items.nth(i).innerText()).trim();
      const name = txt.split("\n")[0].trim();
      if (norm(name) === want) {
        await items.nth(i).click();
        await page.waitForTimeout(700);
        await search.fill("");
        return true;
      }
    }
  }
  await search.fill("");
  return false;
}

// Operate a vue-multiselect control (covers both 'tagselect' and 'dropdown').
// Sets the control to `desired`. For single-select, replaces the value.
// Returns {ok, reason, matched}.
export async function setMultiselect(page, rowIdx, desired) {
  const cell = page
    .locator("div.chartFieldsBox table.table tbody tr")
    .nth(rowIdx)
    .locator("td")
    .nth(1);
  const ms = cell.locator("div.multiselect").first();

  // If a tag chip already holds the desired value, nothing to do.
  const existingTags = await ms.locator("span.multiselect__tag").allInnerTexts();
  const want = norm(desired);
  if (existingTags.some((t) => norm(t) === want)) {
    return { ok: true, reason: "already_set", matched: desired };
  }

  // Open the dropdown.
  await ms.click();
  await page.waitForTimeout(250);

  // If there's a search box inside, type to filter.
  const search = ms.locator("input.multiselect__input").first();
  if (await search.count()) {
    try {
      await search.fill(desired);
      await page.waitForTimeout(350);
    } catch {}
  }

  // Find the option whose text matches (normalized) the desired value.
  const options = ms.locator("li.multiselect__element span.multiselect__option");
  const n = await options.count();
  let clicked = false;
  for (let i = 0; i < n; i++) {
    const t = (await options.nth(i).innerText()).trim();
    if (norm(t) === want) {
      await options.nth(i).click();
      clicked = true;
      break;
    }
  }
  // NOTE: exact (normalized) match only. Fuzzy/contains matching was removed
  // after the CPU case ("ARM Cortex-M0+" vs option "Cortex-M0+") showed it can
  // silently pick a wrong option. If no exact option exists, report and bail so
  // the value can be reviewed rather than guessed.
  if (!clicked) {
    const available = [];
    for (let i = 0; i < n; i++) available.push((await options.nth(i).innerText()).trim());
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(150);
    return { ok: false, reason: "no_matching_option", matched: null, available };
  }

  // Close the dropdown.
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(150);
  return { ok: true, reason: "selected", matched: desired };
}

export async function clickSave(page) {
  await page.locator("button.btn-success, .btn-success", { hasText: /Save/i })
    .first()
    .click();
  await page.waitForTimeout(1200);
}
