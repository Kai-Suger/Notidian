import { cp, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const output = new URL("./dist/notidian/", import.meta.url);
await mkdir(output, { recursive: true });
await build({
  entryPoints: [fileURLToPath(new URL("./src/main.ts", import.meta.url))],
  outfile: fileURLToPath(new URL("main.js", output)),
  bundle: true,
  format: "cjs",
  target: "es2022",
  external: ["obsidian"],
  minify: true,
});
await Promise.all([
  cp(new URL("./manifest.json", import.meta.url), new URL("manifest.json", output)),
  cp(new URL("./styles.css", import.meta.url), new URL("styles.css", output)),
  cp(new URL("../../LICENSE", import.meta.url), new URL("LICENSE", output)),
]);
