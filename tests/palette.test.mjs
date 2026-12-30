// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ON_SOLID, PALETTE } from "../mods/canopy/colors.js";
import { colorsIn, paletteOf, themeWith, worktreeColors } from "../mods/canopy/palette.js";

const theme = JSON.parse(readFileSync(new URL("../mods/canopy/theme.json", import.meta.url), "utf8")),
  base = theme.colors.background;
const list = text => colorsIn(text).map(f => [f.name, f.color]);

test("colors are found in the usual kinds of files", () => {
  assert.deepEqual(list(":root {\n  --brand-primary: #0a7;\n  --bg: rgb(10, 20, 30); --ink: hsl(0 100% 50% / 0.5);\n}"), [
    ["--brand-primary", "#00AA77"],
    ["--bg", "#0A141E"],
    ["--ink", "#FF0000"],
  ]);
  assert.deepEqual(list('{"brand": {"$type": "color", "$value": "#112233"}, "blue": {"500": "#3B82F6"}, "note": "about #1"}'), [
    ["brand", "#112233"],
    ["blue", "#3B82F6"],
  ]);
  assert.deepEqual(list("module.exports = { colors: { primary: '#E11D48', 'sky-2': \"#0EA5E9FF\" } }"), [
    ["primary", "#E11D48"],
    ["sky-2", "#0EA5E9"],
  ]);
  assert.deepEqual(list("GIMP Palette\nName: x\n#\n255   0 128\tHot pink\n"), [["Hot pink", "#FF0080"]]);
  assert.deepEqual(
    list("https://coolors.co/264653-2a9d8f-e9c46a").map(c => c[1]),
    ["#264653", "#2A9D8F", "#E9C46A"],
  );
  assert.deepEqual(list("Nothing here: issue #12, build 123456, #header"), []);
});
test("worktrees get distinct colors that can be read, the main one first", () => {
  const got = paletteOf(colorsIn("--grey: #888888; \n--navy: #001F5B;\n--navy-2: #00205C;\n--primary: #7A0019;\n--bg: #101820;"), base);
  assert.equal(got.accent, "#7A0019");
  assert.equal(got.ground, "#101820");
  assert.equal(got.colors.length, 6);
  assert.equal(new Set(got.colors).size, 6);
  assert.ok(!got.colors.includes("#001F5B")); // too dark on the window: it was made lighter
  assert.equal(paletteOf(colorsIn("#111 #888 #fff"), base), null);
});
test("the theme takes the palette's color and hue, and keeps what green, amber and red mean", () => {
  const got = themeWith(theme, { accent: "#FFD400", ground: "#0B2E13" });
  assert.equal(got.colors.foreground, theme.colors.foreground);
  for (const [name, high, low] of [
    ["done", 1, 0],
    ["blocked", 0, 1],
    ["working", 0, 2],
  ]) {
    // green, red and amber: a lighter shade at most
    const parts = [1, 3, 5].map(i => parseInt(got.colors[name].slice(i, i + 2), 16));
    assert.ok(parts[high] > parts[low] + 40, `${name}: ${got.colors[name]}`);
  }
  assert.notEqual(got.colors.background, base);
  assert.equal(got.colors.solid_foreground, ON_SOLID.dark); // dark words on a bright yellow button
  assert.deepEqual(themeWith(theme, { accent: "#4D78CC", ground: null }).colors.canvas, theme.colors.canvas);
});
test("settings without usable colors leave the ones BranchCanopy has", () => {
  for (const settings of [undefined, {}, { palette: null }, { palette: { colors: ["red", 3] } }]) assert.deepEqual(worktreeColors(settings), PALETTE);
  assert.deepEqual(worktreeColors({ palette: { colors: ["#4FC3F7", "nope"] } }), ["#4FC3F7"]);
});
