// Run: node --test tests/*.mjs. Holds the window to the design system: see design/README.md.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { LOGO, ROLES } from "../mod/colors.js";
import * as sizes from "../mod/sizes.js";
import { contrasts, looks, page } from "../design/components.mjs";

const mod = new URL("../mod/", import.meta.url), read = file => readFileSync(new URL(file, mod), "utf8").replace(/\r\n/g, "\n");
const files = readdirSync(mod).filter(f => f.endsWith(".js") && f !== "sizes.js").map(name => ({ name, text: read(name) }));
const SHARED = ["button.js", "chip.js", "field.js", "toggle.js", "row.js", "notice.js", "steps.js", "dialog.js"];
const found = (pattern, some = files) => some.flatMap(({ name, text }) => text.split("\n").flatMap((line, i) => pattern.test(line) ? [`${name}:${i + 1}`] : []));

test("text sizes and corners are written out only in sizes.js", () => {
  assert.deepEqual(found(/\.(?:text_size|rounded(?:_\w+)?)\((?:[\d.]|[^()]*[?:] ?[\d.])/), []);
});
test("every size that is used has a definition", () => {
  const used = files.flatMap(({ name, text }) => [...text.matchAll(/(?<![\w.])(TEXT|ROUND|HEIGHT|ICON|SPACE)\.(\w+)/g)].map(m => ({ is: `${m[0]} in ${name}`, known: m[2] in sizes[m[1]] })));
  assert.ok(used.length > 300);
  assert.deepEqual(used.filter(u => !u.known).map(u => u.is), []);
});
test("the shared components space things by name", () => {
  assert.deepEqual(found(/\.(?:gap|p|px)\((?:[2-9]|\d\d)\)/, files.filter(f => SHARED.includes(f.name))), []);
});
test("the colors of actions go by their role", () => {
  assert.deepEqual(found(/\bt\.(?:done|blocked|working)\b/), []);
  assert.deepEqual(Object.keys(ROLES), ["positive", "negative", "warning", "info", "neutral"]);
});
test("text fields and the frame of a dialog are drawn in one place", () => {
  const lines = /(?:Input|Textarea)\.new\((?!\{)/;
  assert.deepEqual([...new Set(found(lines).map(at => at.split(":")[0]))].filter(f => !["field.js", "explorer.js", "search.js", "source-view.js", "notes.js"].includes(f)), [], "take field or area from field.js"); // those four aren't moved over yet
  assert.deepEqual(files.filter(f => /\.max_h_full\(\)\.overflow_hidden\(\)\.rounded\(ROUND\.dialog\)/.test(f.text)).map(f => f.name), ["dialog.js"], "take sheet from dialog.js");
});
test("what has to be read can be read, in every theme", () => {
  const LEAST = { "dim on popover": 2.9, "negative on popover": 4.2, "solid_foreground on solid": 4.2, "chrome on negative": 4.3 }; // still below 4.5: these may only go up
  looks((name, settings, t) => { if (!settings.palette) for (const { ink, ground, ratio } of contrasts(t)) assert.ok(ratio >= (LEAST[`${ink} on ${ground}`] ?? 4.5), `${ink} on ${ground} in ${name}: ${ratio.toFixed(2)}`); });
});
test("the page with the components is up to date", () => {
  assert.ok(readFileSync(new URL("../design/components.html", import.meta.url), "utf8").replace(/\r\n/g, "\n") === page(), "run: node design/components.mjs");
});
test("the logo in the window is the one in the brand kit", () => {
  const kit = name => readFileSync(new URL(`../brand/logo/${name}.svg`, import.meta.url), "utf8"), stripes = svg => [...svg.matchAll(/<path d="M[\d.]+ 27\.5[^"]*" fill="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(stripes(kit("mark-on-dark")), LOGO.dark);
  assert.deepEqual(stripes(kit("mark")), LOGO.light);
  assert.deepEqual(stripes(kit("BranchCanopy")), LOGO.light);
  assert.deepEqual(stripes(kit("icon")), LOGO.dark);
});
test("every picture that the code names is there", () => {
  const own = new Set(readdirSync(mod)), named = files.flatMap(({ text }) => [...text.matchAll(/mods\/canopy\/([\w-]+\.svg)/g)].map(m => m[1]));
  assert.deepEqual([...new Set(named)].filter(n => !own.has(n)), []);
});
