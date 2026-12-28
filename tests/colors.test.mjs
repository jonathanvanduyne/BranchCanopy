// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import * as tokens from "../mod/colors.js";

const mod = new URL("../mod/", import.meta.url);
const lines = readdirSync(mod).filter(f => f.endsWith(".js") && f !== "colors.js")
  .flatMap(f => readFileSync(new URL(f, mod), "utf8").split("\n").map((text, i) => ({ at: `${f}:${i + 1}`, text })));

test("colors and tints are written out only in colors.js", () => {
  const raw = /["'`]#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})["'`]|\b(?:rgb|hsl)a?\(|[+?:] ?["'][0-9a-f]{2}["']|\$\{[^}]*\}[0-9a-f]{2}`\)/i;
  assert.deepEqual(lines.filter(l => raw.test(l.text)).map(l => l.at), []);
});
test("every color and tint that is used has a definition", () => {
  const used = lines.flatMap(l => [...l.text.matchAll(/\b(INK|TINT|CODE)\.(\w+)/g)].map(([name, group, key]) => ({ name: `${name} at ${l.at}`, found: key in tokens[group] })));
  assert.ok(used.length > 50);
  assert.deepEqual(used.filter(u => !u.found).map(u => u.name), []);
});
