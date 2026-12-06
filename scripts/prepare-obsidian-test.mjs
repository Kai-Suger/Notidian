import { constants } from "node:fs";
import { copyFile, cp, mkdir, readdir } from "node:fs/promises";

const fixture = new URL("../examples/obsidian-test/", import.meta.url);
const vault = new URL("../dist/obsidian-test-vault/", import.meta.url);
const plugin = new URL(".obsidian/plugins/notidian/", vault);
await mkdir(plugin, { recursive: true });
await cp(new URL("../apps/obsidian/dist/notidian/", import.meta.url), plugin, { recursive: true });

for (const name of await readdir(fixture)) {
  if (!name.endsWith(".md")) continue;
  try {
    await copyFile(new URL(encodeURIComponent(name), fixture), new URL(encodeURIComponent(name), vault), constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}

console.log("dist/obsidian-test-vault/");
