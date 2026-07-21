import { chromium } from "playwright";
import { CDP_ENDPOINT } from "./config.js";

const PART = process.argv[2] || "PIC32CM1216PL10064";

function pickPage(browser) {
  for (const ctx of browser.contexts())
    for (const page of ctx.pages())
      if (/\/\/iapps\//i.test(page.url())) return page;
  return null;
}

async function snapshot(page, label) {
  const dropdown = await page.evaluate(() => {
    // Look for any list/menu-ish elements that appeared
    const candidates = [
      ...document.querySelectorAll(
        "ul li, .dropdown, .autocomplete, .suggestions, [class*=suggest], [class*=dropdown], [class*=result], [class*=option]"
      ),
    ];
    return candidates
      .filter(
        (e) =>
          (e.offsetWidth || e.offsetHeight) &&
          (e.innerText || "").trim().length &&
          (e.innerText || "").trim().length < 60
      )
      .slice(0, 25)
      .map((e) => ({
        tag: e.tagName.toLowerCase(),
        cls: e.className,
        text: (e.innerText || "").trim().slice(0, 50),
      }));
  });
  const inputVal = await page.inputValue('input[name="Device"]');
  console.log(`\n--- ${label} ---`);
  console.log("input value:", JSON.stringify(inputVal));
  console.log("dropdown/suggestion-like elements:", JSON.stringify(dropdown, null, 2));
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
  await snapshot(page, "after clearing");

  // Type slowly to trigger any autocomplete
  await input.pressSequentially(PART, { delay: 80 });
  await page.waitForTimeout(1500);
  await snapshot(page, `after typing "${PART}"`);

  console.log(
    "\n(Did NOT click Next. Observe the Chrome window: is there an autocomplete dropdown?)"
  );
  await browser.close();
}

main();
