// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import "../design/draw.mjs";

const { kept } = await import("../mod/kept.js"), mod = new URL("../mod/", import.meta.url), files = readdirSync(mod).filter(f => f.endsWith(".js") && f !== "kept.js").map(name => ({ name, text: readFileSync(new URL(name, mod), "utf8") }));

test("only kept.js knows the keys of what the parts share", () => {
  for (const { name, text } of files) assert.doesNotMatch(text, /\b(setShared|shared)\([^)]*canopy|["'`]canopy\.(?!json)/, name);
});
test("what is used is listed, and what is listed is used", () => {
  const used = new Set(files.flatMap(({ text }) => [...text.matchAll(/(?<![.\w])kept\.(\w+)\.(?:get|set)\(|\bremember\(kept\.(\w+)/g)].map(m => m[1] ?? m[2])));
  assert.deepEqual([...used].sort(), Object.keys(kept).sort());
});
test("only its owners set it", () => {
  for (const [key, { by }] of Object.entries(kept)) {
    const set = files.filter(({ text }) => new RegExp(`\\bkept\\.${key}\\.set\\(|remember\\(kept\\.${key}\\b`).test(text)).map(f => f.name);
    assert.deepEqual(set.map(f => f === "edge.js" ? "seam.js" : f).sort(), by, key); // edge.js has seam.js do it
  }
});
