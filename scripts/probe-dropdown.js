import { connect, openPart, openParametrics, readRightRows } from "./lib/iapps.js";

async function main() {
  const { browser, page } = await connect();
  // Make sure we're on the parametric page for the test part.
  if (!/ParametricConfig/i.test(page.url())) {
    await openPart(page, "PIC32CM1216PL10064");
    await openParametrics(page);
  }
  const rows = await readRightRows(page);

  // Inspect the CPU (tagselect) and Part Prefix / Functional Safety (dropdown).
  const targets = ["CPU", "Part Family", "Part Prefix", "Functional Safety Ready/Compliant"];
  for (const name of targets) {
    const row = rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (!row) {
      console.log(`\n### ${name}: not on this part`);
      continue;
    }
    const html = await page
      .locator("div.chartFieldsBox table.table tbody tr")
      .nth(row.idx)
      .locator("td")
      .nth(1)
      .evaluate((el) => el.outerHTML.slice(0, 1500));
    console.log(`\n### ${name} (control=${row.control}) ###`);
    console.log(html);
  }

  await browser.close();
  console.log("\nDetached.");
}
main();
