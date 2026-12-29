// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { INK, PALETTE, THEMES, wear } from "../mod/colors.js";
import { DEFAULTS, NOTE_FONTS } from "../mod/defaults.js";
import { worktreeColors } from "../mod/palette.js";

test("config.default.json and the code agree on every preference", () => {
  const file = JSON.parse(readFileSync(new URL("../mod/config.default.json", import.meta.url), "utf8"));
  for (const [key, value] of Object.entries(DEFAULTS)) assert.deepEqual(file[key], value, key);
});
test("setup.py saves every font the settings offer", () => {
  const allowed = readFileSync(new URL("../mod/setup.py", import.meta.url), "utf8").match(/key == "note_font":\n\s+return value in \(([^)]*)\)/)[1];
  assert.deepEqual([...allowed.matchAll(/"(\w+)"/g)].map(m => m[1]), Object.keys(NOTE_FONTS));
});
test("every theme is whole, and all worktree colors can be told apart in it", () => {
  const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), "utf8")), names = theme => Object.keys(theme.colors).sort();
  for (const [theme, { file, ground }] of Object.entries(THEMES)) {
    assert.deepEqual(names(read(file)), names(read("theme.json")));
    assert.equal(read(file).colors.background, ground);
    assert.equal(new Set(worktreeColors({ theme })).size, PALETTE.length);
  }
});
test("a theme brings its own ink, and leaving it brings Proton's back", () => {
  const before = { ...INK };
  wear({ theme: "light" }); assert.notEqual(INK.header, before.header);
  wear({ theme: "dark" }); assert.equal(INK.talk, before.talk);
  wear(undefined); assert.deepEqual(INK, before);
});
