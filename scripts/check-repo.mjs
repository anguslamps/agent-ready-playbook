import { readdir, readFile, stat } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
let count = 0;
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (["node_modules", ".git"].includes(entry.name)) continue;
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(path);
      continue;
    }
    if (entry.name.endsWith(".json")) {
      JSON.parse(await readFile(path, "utf8"));
      count++;
    }
    if (entry.name.endsWith(".md")) {
      const text = await readFile(path, "utf8");
      for (const match of text.matchAll(/\[[^\]]*\]\(([^\s)]+)\)/g)) {
        const target = match[1].split("#")[0];
        if (!target || /^[a-z]+:/i.test(target)) continue;
        await stat(resolve(dirname(path), target));
        count++;
      }
    }
  }
}
await walk(root);
console.log(`Checked ${count} JSON documents and local Markdown links.`);
