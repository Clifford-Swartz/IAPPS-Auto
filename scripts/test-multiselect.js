import { connect, openPart, openParametrics, readRightRows } from "./lib/iapps.js";

async function main() {
  const { browser, page } = await connect();
  if (!/ParametricConfig/i.test(page.url())) {
    await openPart(page, "PIC32CM1216PL10064");
    await openParametrics(page);
  }
  const rows = await readRightRows(page);
  const cpu = rows.find((r) => r.name.toLowerCase() === "cpu");
  console.log("CPU row:", cpu);

  // Open the CPU multiselect and ENUMERATE its options (no clicking/saving),
  // so we can see exactly what option strings exist vs the Excel value
  // "ARM Cortex-M0+".
  const cell = page
    .locator("div.chartFieldsBox table.table tbody tr")
    .nth(cpu.idx)
    .locator("td")
    .nth(1);
  const ms = cell.locator("div.multiselect").first();

  const currentTags = await ms.locator("span.multiselect__tag").allInnerTexts();
  console.log("current chip(s):", currentTags);

  await ms.click();
  await page.waitForTimeout(400);
  const opts = await ms
    .locator("li.multiselect__element span.multiselect__option")
    .allInnerTexts();
  console.log(`\nCPU option list (${opts.length}):`);
  opts.forEach((o) => console.log("   " + JSON.stringify(o.trim())));

  // Does "ARM Cortex-M0+" appear?
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const want = norm("ARM Cortex-M0+");
  const exact = opts.find((o) => norm(o) === want);
  const loose = opts.find((o) => norm(o).includes(want) || want.includes(norm(o)));
  console.log("\nexact match for 'ARM Cortex-M0+':", exact ?? "(none)");
  console.log("loose match:", loose ?? "(none)");

  await page.keyboard.press("Escape").catch(() => {});
  await browser.close();
  console.log("\nDetached. (no selection made, nothing saved)");
}
main();
