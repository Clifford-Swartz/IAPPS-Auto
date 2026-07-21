import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import {
  CHROME_EXE,
  USER_DATA_DIR,
  DEBUG_PORT,
  CDP_ENDPOINT,
  IAPPS_URL,
} from "./config.js";

function portIsLive() {
  return new Promise((resolve) => {
    const req = http.get(`${CDP_ENDPOINT}/json/version`, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve(body));
    });
    req.on("error", () => resolve(null));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(null);
    });
  });
}

async function main() {
  const already = await portIsLive();
  if (already) {
    console.log(`Debug port ${DEBUG_PORT} is already live:`);
    console.log(already);
    console.log("\nReusing the running instance. Nothing to launch.");
    return;
  }

  if (!fs.existsSync(CHROME_EXE)) {
    console.error(`Chrome not found at: ${CHROME_EXE}`);
    process.exit(1);
  }

  fs.mkdirSync(USER_DATA_DIR, { recursive: true });

  const args = [
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${USER_DATA_DIR}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--new-window",
    IAPPS_URL,
  ];

  console.log("Launching Chrome (dedicated automation profile)...");
  console.log(`  exe:     ${CHROME_EXE}`);
  console.log(`  profile: ${USER_DATA_DIR}`);
  console.log(`  port:    ${DEBUG_PORT}`);

  const child = spawn(CHROME_EXE, args, {
    detached: true,
    stdio: "ignore",
  });
  child.unref();

  // Poll until the CDP endpoint answers.
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const v = await portIsLive();
    if (v) {
      console.log("\nDebug port is live:");
      console.log(v);
      console.log(
        `\nChrome is up. Log into iApps in that window if prompted, then run:\n  npm run connect-test`
      );
      return;
    }
  }
  console.error(
    "\nChrome launched but the debug port never came up. " +
      "Check that no flag is being ignored and the window opened."
  );
  process.exit(1);
}

main();
