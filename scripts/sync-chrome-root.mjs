import { cp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const chromeOutputDir = fileURLToPath(new URL("../apps/chrome/.output/chrome-mv3/", import.meta.url));

const CHROME_RUNTIME_DIRS = ["_locales", "assets", "chunks", "content-scripts", "fonts", "providers"];
const CHROME_RUNTIME_FILES = [
  "manifest.json",
  "background.js",
  "options.html",
  "reader.html",
  "sidepanel.html",
  "icon-16.png",
  "icon-32.png",
  "icon-48.png",
  "icon-128.png",
  "logo-256.png",
];

export async function syncChromeToRoot() {
  for (const dir of CHROME_RUNTIME_DIRS) {
    await rm(join(rootDir, dir), { recursive: true, force: true });
  }
  for (const file of CHROME_RUNTIME_FILES) {
    await rm(join(rootDir, file), { force: true });
  }

  const entries = await readdir(chromeOutputDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "LICENSE") continue;
    await cp(join(chromeOutputDir, entry.name), join(rootDir, entry.name), { recursive: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await syncChromeToRoot();
}
