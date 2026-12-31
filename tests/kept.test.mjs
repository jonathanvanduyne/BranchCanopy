// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import test from "node:test";
import "../design/draw.mjs";
import { code } from "./code.mjs";

const { kept } = await import("../mod/kept.js"),
  files = code("kept.js");

test("only kept.js knows the keys of what the parts share", () => {
  for (const { name, text } of files) assert.doesNotMatch(text, /\b(setShared|shared)\([^)]*canopy|(?<!run\()["'`]canopy\.(?!json)/, name); // `run` gives a command
});
test("what is used is listed, and what is listed is used", () => {
  const used = new Set(files.flatMap(({ text }) => [...text.matchAll(/(?<![.\w])kept\.(\w+)\.(?:get|set)\(|\bremember\(kept\.(\w+)/g)].map(m => m[1] ?? m[2])));
  assert.deepEqual([...used].sort(), Object.keys(kept).sort());
});
test("only its owners set it", () => {
  for (const [key, { by }] of Object.entries(kept)) {
    const set = files.filter(({ text }) => new RegExp(`\\bkept\\.${key}\\.set\\(|remember\\(kept\\.${key}\\b`).test(text)).map(f => f.name);
    assert.deepEqual(set.map(f => (f === "edge.js" ? "seam.js" : f)).sort(), by, key); // edge.js has seam.js do it
  }
});
