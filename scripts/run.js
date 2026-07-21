// Driver: enter Excel 'Edits' into iApps Param Manager.
//
// Usage:
//   node scripts/run.js --part PIC32CM1216PL10064 --dry      (one part, no writes)
//   node scripts/run.js --part PIC32CM1216PL10064            (one part, live)
//   node scripts/run.js --all --dry                          (all parts, no writes)
//   node scripts/run.js --all                                (all parts, live)
//
// Default is DRY unless --live is passed. --dry forces dry. Single --part unless --all.
import fs from "node:fs";
import {
  connect,
  norm,
  openPart,
  openParametrics,
  readRightRows,
  rightTextInput,
  addFieldFromLeft,
  setMultiselect,
  clickSave,
} from "./lib/iapps.js";

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : null;
};

const DRY = has("--dry") || !has("--live");
const ALL = has("--all");
const ONE = val("--part");
const NO_SAVE = has("--no-save");

const edits = JSON.parse(fs.readFileSync("edits.json", "utf8"));
const fieldMap = JSON.parse(fs.readFileSync("field-map.json", "utf8"));
const EXCLUDE = new Set((fieldMap.exclude || []).map(norm));
const SKIP_VALUES = new Set((fieldMap.skipValues || []).map(norm));
const VALUE_TRANSLATE = fieldMap.valueTranslate || {};
const SKIP_COLUMN_VALUE = fieldMap.skipColumnValue || {};

// True if this column+value is explicitly configured to be skipped (e.g. an
// option that doesn't exist in iApps yet, like Part Family "PIC32CM GV").
function isColumnValueSkipped(column, raw) {
  const list = SKIP_COLUMN_VALUE[column];
  if (!list) return false;
  return list.some((v) => norm(v) === norm(raw));
}

// Apply per-column value translation (e.g. Brown-Out Reset "Yes" -> "BOR").
function translateValue(column, raw) {
  const table = VALUE_TRANSLATE[column];
  if (!table) return raw;
  for (const [from, to] of Object.entries(table)) {
    if (norm(from) === norm(raw)) return to;
  }
  return raw;
}

const FROM = val("--from") != null ? parseInt(val("--from"), 10) : null; // 1-based index
const COUNT = val("--count") != null ? parseInt(val("--count"), 10) : null;
const SKIP = (val("--skip") || "").split(",").map(norm).filter(Boolean); // part names to skip

let targets;
if (ONE) targets = edits.parts.filter((p) => norm(p.part) === norm(ONE));
else if (ALL || FROM != null) {
  let list = edits.parts.slice();
  if (FROM != null) {
    const start = Math.max(0, FROM - 1);
    list = list.slice(start, COUNT != null ? start + COUNT : undefined);
  } else if (COUNT != null) {
    list = list.slice(0, COUNT);
  }
  targets = list.filter((p) => !SKIP.includes(norm(p.part)));
} else {
  console.error("Specify --part <name>, or --all, or --from <n> [--count <m>]");
  process.exit(1);
}
if (!targets.length) {
  console.error("No matching part(s) in edits.json");
  process.exit(1);
}
console.log(`Targets: ${targets.length} part(s)` + (FROM != null ? ` (from #${FROM}${COUNT != null ? `, count ${COUNT}` : ""})` : ""));

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const logPath = `logs/run-${stamp}.jsonl`;
fs.mkdirSync("logs", { recursive: true });
const log = (obj) =>
  fs.appendFileSync(logPath, JSON.stringify({ t: Date.now(), ...obj }) + "\n");

const fmtVal = (v) => (v === null || v === undefined ? "" : String(v));

async function processPart(page, partRec) {
  const part = partRec.part;
  console.log(`\n=== ${part} (${partRec.edits.length} edits) [${DRY ? "DRY" : "LIVE"}] ===`);
  log({ event: "part_start", part, dry: DRY });

  const opened = await openPart(page, part);
  if (!opened) {
    console.log(`  ! could not open part (no autocomplete match)`);
    log({ event: "part_open_failed", part });
    return { part, ok: false, reason: "open_failed" };
  }
  await openParametrics(page);

  let rows = await readRightRows(page);
  const findRow = () => readRightRows(page);
  const rowByName = (name) =>
    rows.find((r) => norm(r.name) === norm(name)) || null;

  const results = [];
  for (const e of partRec.edits) {
    if (EXCLUDE.has(norm(e.column))) continue;

    // Skip junk values (literal "null", empty, etc.) — report, don't write.
    if (SKIP_VALUES.has(norm(e.value))) {
      console.log(`  ~ skip "${e.column}" = ${JSON.stringify(e.value)} (junk/blank value)`);
      results.push({ column: e.column, action: "skipped_value", value: e.value, color: e.color });
      log({ event: "edit", part, column: e.column, action: "skipped_value", value: e.value });
      continue;
    }

    // Skip configured column+value combos with no valid iApps option yet.
    if (isColumnValueSkipped(e.column, e.value)) {
      console.log(`  ~ skip "${e.column}" = ${JSON.stringify(e.value)} (no iApps option — manual)`);
      results.push({ column: e.column, action: "skipped_no_option", value: e.value, color: e.color });
      log({ event: "edit", part, column: e.column, action: "skipped_no_option", value: e.value });
      continue;
    }

    const desired = translateValue(e.column, fmtVal(e.value));
    let row = rowByName(e.column);

    if (!row) {
      // Field not on the part yet -> needs adding from the left panel.
      if (DRY) {
        console.log(`  + ADD  "${e.column}" then set "${desired}" (${e.color})`);
        results.push({ column: e.column, action: "would_add_and_fill", value: desired, color: e.color });
        log({ event: "edit", part, column: e.column, action: "would_add_and_fill", value: desired, color: e.color });
        continue;
      }
      const added = await addFieldFromLeft(page, e.column);
      if (!added) {
        console.log(`  ! "${e.column}" not found in left panel — skipped`);
        results.push({ column: e.column, action: "add_failed" });
        log({ event: "edit", part, column: e.column, action: "add_failed" });
        continue;
      }
      // The right table re-renders after an add; retry the re-read a few
      // times so we don't declare the row missing prematurely.
      for (let tries = 0; tries < 4 && !row; tries++) {
        await page.waitForTimeout(500);
        rows = await findRow();
        row = rowByName(e.column);
      }
      if (!row) {
        console.log(`  ! "${e.column}" added but row not found — skipped`);
        results.push({ column: e.column, action: "row_missing_after_add" });
        log({ event: "edit", part, column: e.column, action: "row_missing_after_add", value: desired, color: e.color });
        continue;
      }
    }

    // Row exists. Fill according to control type.
    if (row.control === "text") {
      if (DRY) {
        console.log(`  · set  "${e.column}" = "${desired}" (${e.color})`);
        results.push({ column: e.column, action: "would_fill_text", value: desired, color: e.color });
        log({ event: "edit", part, column: e.column, action: "would_fill_text", value: desired, color: e.color });
      } else {
        const input = rightTextInput(page, row.idx);
        await input.click();
        await input.fill("");
        await input.fill(desired);
        console.log(`  · set  "${e.column}" = "${desired}"`);
        results.push({ column: e.column, action: "filled_text", value: desired });
        log({ event: "edit", part, column: e.column, action: "filled_text", value: desired });
      }
    } else if (row.control === "tagselect" || row.control === "dropdown") {
      if (DRY) {
        console.log(`  ▾ pick "${e.column}" = "${desired}" (${row.control}, ${e.color})`);
        results.push({ column: e.column, action: "would_pick_option", control: row.control, value: desired, color: e.color });
        log({ event: "edit", part, column: e.column, action: "would_pick_option", control: row.control, value: desired, color: e.color });
      } else {
        const res = await setMultiselect(page, row.idx, desired);
        if (res.ok) {
          console.log(`  ▾ pick "${e.column}" = "${desired}" (${res.reason})`);
          results.push({ column: e.column, action: "picked_option", value: desired, reason: res.reason });
          log({ event: "edit", part, column: e.column, action: "picked_option", value: desired, reason: res.reason });
        } else {
          console.log(`  ! "${e.column}" => "${desired}" — ${res.reason}; options: ${JSON.stringify(res.available || [])}`);
          results.push({ column: e.column, action: "pick_failed", value: desired, reason: res.reason, available: res.available });
          log({ event: "edit", part, column: e.column, action: "pick_failed", value: desired, reason: res.reason, available: res.available });
        }
      }
    } else {
      // unknown control type — log for review.
      console.log(`  ? UNKNOWN control "${e.column}" => "${desired}" (NOT set)`);
      results.push({ column: e.column, action: "unknown_control", control: row.control, value: desired, color: e.color });
      log({ event: "edit", part, column: e.column, action: "unknown_control", control: row.control, value: desired, color: e.color });
    }
  }

  if (!DRY && !NO_SAVE) {
    await clickSave(page);
    console.log(`  >> Saved`);
    log({ event: "saved", part });
  } else if (!DRY && NO_SAVE) {
    console.log(`  (skipped Save: --no-save)`);
  }

  log({ event: "part_done", part });
  return { part, ok: true, results };
}

async function main() {
  let { browser, page } = await connect();
  console.log(`Log: ${logPath}`);
  const summary = [];
  try {
    for (const p of targets) {
      let r;
      try {
        r = await processPart(page, p);
      } catch (err) {
        // A transient CDP drop surfaces as "Target ... closed". Reconnect and
        // retry this part once before giving up on it.
        const msg = String(err && err.message);
        console.log(`  !! error on ${p.part}: ${msg.split("\n")[0]}`);
        log({ event: "part_error", part: p.part, error: msg.slice(0, 300) });
        try { await browser.close(); } catch {}
        await new Promise((res) => setTimeout(res, 1500));
        ({ browser, page } = await connect());
        try {
          console.log(`  .. reconnected, retrying ${p.part}`);
          r = await processPart(page, p);
        } catch (err2) {
          console.log(`  !! retry failed for ${p.part}: ${String(err2.message).split("\n")[0]}`);
          log({ event: "part_retry_failed", part: p.part, error: String(err2.message).slice(0, 300) });
          r = { part: p.part, ok: false, reason: "error", results: [] };
        }
      }
      summary.push(r);
    }
  } finally {
    try { await browser.close(); } catch {} // detach only; Chrome stays open
  }

  // Aggregate
  const counts = {};
  for (const s of summary)
    for (const r of s.results || [])
      counts[r.action] = (counts[r.action] || 0) + 1;
  console.log("\n=== SUMMARY ===");
  console.log("parts processed:", summary.length);
  console.log("actions:", JSON.stringify(counts, null, 2));
  console.log("log file:", logPath);
}

main();
