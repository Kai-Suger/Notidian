import { execFileSync } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { syncChromeToRoot } from "./sync-chrome-root.mjs";

const root = new URL("../", import.meta.url);
const chrome = JSON.parse(await readFile(new URL("apps/chrome/package.json", root), "utf8"));
const obsidian = JSON.parse(await readFile(new URL("apps/obsidian/manifest.json", root), "utf8"));
const obsidianPkg = JSON.parse(await readFile(new URL("apps/obsidian/package.json", root), "utf8"));
const versions = JSON.parse(await readFile(new URL("apps/obsidian/versions.json", root), "utf8"));

if (obsidian.version !== obsidianPkg.version) {
  throw new Error(`Obsidian version mismatch: manifest.json (${obsidian.version}) !== apps/obsidian/package.json (${obsidianPkg.version})`);
}
if (versions[obsidian.version] !== obsidian.minAppVersion) {
  throw new Error(`versions.json entry for ${obsidian.version} does not match minAppVersion (${obsidian.minAppVersion})`);
}

const destination = fileURLToPath(new URL("dist/", root));
await mkdir(destination, { recursive: true });
const staging = await mkdtemp(join(destination, ".packaging-"));
const chromeDirectory = join(destination, "chrome");
const obsidianReleaseDirectory = join(destination, "obsidian-release");
const stagedChrome = join(staging, "chrome");
const stagedObsidianRelease = join(staging, "obsidian-release");
const previousChrome = join(staging, "previous-chrome");
const chromeName = "notidian-chrome-" + chrome.version + ".zip";
const obsidianName = "notidian-obsidian-" + obsidian.version + ".zip";
let keepStaging = false;

try {
  await copyFile(
    new URL("apps/chrome/.output/notidian-chrome-" + chrome.version + "-chrome.zip", root),
    join(staging, chromeName),
  );
  await cp(new URL("apps/chrome/.output/chrome-mv3/", root), stagedChrome, { recursive: true });
  await mkdir(stagedObsidianRelease, { recursive: true });
  for (const asset of ["main.js", "manifest.json", "styles.css", "LICENSE"]) {
    await copyFile(new URL("apps/obsidian/dist/notidian/" + asset, root), join(stagedObsidianRelease, asset));
  }
  execFileSync(
    "zip",
    [
      "-q",
      "-X",
      join(staging, obsidianName),
      "notidian/main.js",
      "notidian/manifest.json",
      "notidian/styles.css",
      "notidian/LICENSE",
    ],
    { cwd: fileURLToPath(new URL("apps/obsidian/dist/", root)), stdio: "inherit" },
  );

  let hasPreviousChrome = false;
  try {
    await rename(chromeDirectory, previousChrome);
    hasPreviousChrome = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  try {
    await rename(stagedChrome, chromeDirectory);
  } catch (error) {
    if (hasPreviousChrome) {
      keepStaging = true;
      await rename(previousChrome, chromeDirectory);
      keepStaging = false;
    }
    throw error;
  }

  await rm(obsidianReleaseDirectory, { recursive: true, force: true });
  await rename(stagedObsidianRelease, obsidianReleaseDirectory);
  await rename(join(staging, chromeName), join(destination, chromeName));
  await rename(join(staging, obsidianName), join(destination, obsidianName));
  await syncChromeToRoot();
  console.log("./ (root Chrome unpacked)\ndist/chrome/\ndist/obsidian-release/\ndist/" + chromeName + "\ndist/" + obsidianName);
} finally {
  if (!keepStaging) await rm(staging, { recursive: true, force: true });
}
