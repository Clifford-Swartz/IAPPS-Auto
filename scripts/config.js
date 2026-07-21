import os from "node:os";
import path from "node:path";

export const CHROME_EXE =
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

// Dedicated, isolated Chrome profile used only for automation.
// Kept out of the project dir so it isn't tracked or accidentally deleted.
export const USER_DATA_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
  "iapps-auto-chrome"
);

export const DEBUG_PORT = 9222;
export const CDP_ENDPOINT = `http://127.0.0.1:${DEBUG_PORT}`;

export const IAPPS_URL = "http://iapps/ProductManager/#/ProductEdit";
