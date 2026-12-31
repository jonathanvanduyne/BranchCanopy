// Run: node --test tests/*.mjs. Holds the window to the design system: see design/README.md.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { LOGO, ROLES } from "../mods/canopy/colors.js";
import * as sizes from "../mods/canopy/sizes.js";
import { contrasts, everything, looks, page } from "../design/components.mjs";
import { contrast, themeWith } from "../mods/canopy/palette.js";
import { code, linesOf } from "./code.mjs";

const mod = new URL("../mods/canopy/", import.meta.url),
  read = file => readFileSync(new URL(file, mod), "utf8").replace(/\r\n/g, "\n");
const files = code("sizes.js");
const SHARED = ["button.js", "chip.js", "field.js", "toggle.js", "row.js", "notice.js", "steps.js", "dialog.js"];
const found = (pattern, some = files) =>
  linesOf(some)
    .filter(l => pattern.test(l.text))
    .map(l => l.at);

test("text sizes and corners are written out only in sizes.js", () => {
  assert.deepEqual(found(/\.(?:text_size|rounded(?:_\w+)?)\((?:[\d.]|[^()]*[?:] ?[\d.])/), []);
});
test("every size that is used has a definition", () => {
  const used = files.flatMap(({ name, text }) =>
    [...text.matchAll(/(?<![\w.])(TEXT|ROUND|HEIGHT|ICON|SPACE)\.(\w+)/g)].map(m => ({ is: `${m[0]} in ${name}`, known: m[2] in sizes[m[1]] })),
  );
  assert.ok(used.length > 300);
  assert.deepEqual(
    used.filter(u => !u.known).map(u => u.is),
    [],
  );
});
test("the shared components space things by name", () => {
  assert.deepEqual(
    found(
      /\.(?:gap|p|px)\((?:[2-9]|\d\d)\)/,
      files.filter(f => SHARED.includes(f.name)),
    ),
    [],
  );
});
test("the colors of actions go by their role", () => {
  assert.deepEqual(found(/\bt\.(?:done|blocked|working)\b/), []);
  assert.deepEqual(Object.keys(ROLES), ["positive", "negative", "warning", "info", "neutral"]);
});
test("text fields and the frame of a dialog are drawn in one place", () => {
  const lines = /(?:Input|Textarea)\.new\((?!\{)/;
  assert.deepEqual(
    [...new Set(found(lines).map(at => at.split(":")[0]))].filter(f => !["field.js", "explorer.js", "search.js", "source-view.js", "notes.js"].includes(f)),
    [],
    "take field or area from field.js",
  ); // those four aren't moved over yet
  assert.deepEqual(
    files.filter(f => /\.max_h_full\(\)\.overflow_hidden\(\)\.rounded\(ROUND\.dialog\)/.test(f.text)).map(f => f.name),
    ["dialog.js"],
    "take sheet from dialog.js",
  );
});
test("the theme's colors can be read, in every theme and in a palette of your own", () => {
  looks((name, _settings, t) => {
    for (const { ink, ground, ratio, needs } of contrasts(t)) assert.ok(ratio >= needs, `${ink} on ${ground} in ${name}: ${ratio.toFixed(2)}`);
  });
});
test("every text in the header and in the components can be read where it is", () => {
  let texts = 0;
  looks((name, settings, t) => {
    for (const [part, , , drawn] of everything(settings, t))
      for (const { text, ink, ground } of drawn.texts(t.popover, t.foreground)) {
        texts++;
        assert.ok(contrast(ink, ground) >= 4.495, `"${text}" in ${part}, ${name}: ${ink} on ${ground} is ${contrast(ink, ground).toFixed(2)}`);
      }
  });
  assert.ok(texts > 300);
});
test("a colored background of your own leaves everything readable", () => {
  const file = JSON.parse(read("theme.json"));
  for (const ground of ["#0B2E13", "#1A1A40", "#40101A", "#3B2F00", "#003B46", null])
    for (const accent of ["#0033CC", "#FFD400", "#E4572E", "#00FF88", "#222222"]) {
      const { colors } = themeWith(file, { accent, ground }),
        say = ink => `${ink} with ${accent} on ${ground}`;
      for (const ink of ["foreground", "muted", "dim", "accent", "done", "blocked", "working"])
        for (const under of ["popover", "background", "chrome", "raised"]) assert.ok(contrast(colors[ink], colors[under]) >= 4.5, `${say(ink)}, ${under}`);
      assert.ok(contrast(colors.solid_foreground, colors.solid) >= 4.5, say("the main button"));
    }
});
test("the page with the components is up to date", () => {
  assert.ok(readFileSync(new URL("../design/components.html", import.meta.url), "utf8").replace(/\r\n/g, "\n") === page(), "run: node design/components.mjs");
});
test("the logo in the window is the one in the brand kit", () => {
  const kit = name => readFileSync(new URL(`../brand/logo/${name}.svg`, import.meta.url), "utf8"),
    stripes = svg => [...svg.matchAll(/<path d="M[\d.]+ 27\.5[^"]*" fill="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(stripes(kit("mark-on-dark")), LOGO.dark.stripes);
  assert.deepEqual(stripes(kit("mark")), LOGO.light.stripes);
  assert.deepEqual(stripes(kit("BranchCanopy")), LOGO.light.stripes);
  assert.deepEqual(stripes(kit("icon")), LOGO.dark.stripes);
  for (const [name, { ink }] of [
    ["BranchCanopy-on-dark", LOGO.dark],
    ["BranchCanopy", LOGO.light],
  ])
    assert.ok(kit(name).includes(`fill="${ink}" d="${/ d="([^"]+)"/.exec(read("logo-word.svg"))[1]}"`), name);
});
test("every picture that the code names is there", () => {
  const own = new Set(readdirSync(mod)),
    named = files.flatMap(({ text }) => [...text.matchAll(/mods\/canopy\/([\w-]+\.svg)/g)].map(m => m[1]));
  assert.deepEqual(
    [...new Set(named)].filter(n => !own.has(n)),
    [],
  );
});
