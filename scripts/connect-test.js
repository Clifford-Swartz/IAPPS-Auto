import { chromium } from "playwright";
import { CDP_ENDPOINT } from "./config.js";

async function main() {
  let browser;
  try {
    browser = await chromium.connectOverCDP(CDP_ENDPOINT);
  } catch (err) {
    console.error(`Could not connect to ${CDP_ENDPOINT}`);
    console.error("Is Chrome running with the debug port? Run: npm run launch-chrome");
    console.error(String(err.message || err));
    process.exit(1);
  }

  const contexts = browser.contexts();
  console.log(`Connected. ${contexts.length} browser context(s).`);

  let pageCount = 0;
  for (const ctx of contexts) {
    for (const page of ctx.pages()) {
      pageCount++;
      let title = "(unknown)";
      try {
        title = await page.title();
      } catch {}
      const url = page.url();
      const isIapps = /(^https?:\/\/iapps\b|\/\/iapps\/)/i.test(url);
      console.log(`  [${pageCount}] ${isIapps ? "IAPPS  " : "       "}${url}  — "${title}"`);
    }
  }

  if (pageCount === 0) {
    console.log("No open pages found in the attached browser.");
  }

  // Do not close the browser — it's the user's live session.
  await browser.close(); // detaches the CDP connection only, does not quit Chrome
  console.log("\nDetached (Chrome stays open).");
}

main();
