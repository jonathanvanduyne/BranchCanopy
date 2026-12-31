// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { INK, PALETTE, THEMES, wear } from "../mods/canopy/colors.js";
import { DEFAULTS, EDITORS, NOTE_FONTS, OPEN_CHAT, editorsFound } from "../mods/canopy/defaults.js";
import { worktreeColors } from "../mods/canopy/palette.js";

test("config.default.json and the code agree on every preference", () => {
  const file = JSON.parse(readFileSync(new URL("../mods/canopy/config.default.json", import.meta.url), "utf8"));
  for (const [key, value] of Object.entries(DEFAULTS)) assert.deepEqual(file[key], value, key);
});
test("setup.py saves every font and every editor the settings offer", () => {
  const code = readFileSync(new URL("../mods/canopy/setup.py", import.meta.url), "utf8");
  for (const [key, choices] of [
    ["note_font", NOTE_FONTS],
    ["editor", EDITORS],
    ["open_chat", OPEN_CHAT],
  ]) {
    const allowed = code.match(new RegExp(`key == "${key}":\\s+return value in \\(([^)]*)\\)`))[1];
    assert.deepEqual(
      [...allowed.matchAll(/"(\w+)"/g)].map(m => m[1]),
      Object.keys(choices),
    );
  }
});
test("ide.py can start every editor the settings offer, under the same name", () => {
  const code = readFileSync(new URL("../mods/canopy/ide.py", import.meta.url), "utf8")
    .split("EDITORS = {")[1]
    .split("\n}")[0];
  const { other: _other, ...known } = EDITORS;
  assert.deepEqual(Object.fromEntries([...code.matchAll(/^ {4}"(\w+)": (?:\{"name": |jetbrains\()"([^"]+)"/gm)].map(m => [m[1], m[2]])), known);
});
test("the editors to choose from are those found on this computer, and Other", () => {
  assert.deepEqual(editorsFound({ vscode: true, cursor: false, zed: true }), { vscode: "VS Code", zed: "Zed", other: "Other" });
  assert.deepEqual(editorsFound(undefined), { other: "Other" });
});
test("every theme is whole, and all worktree colors can be told apart in it", () => {
  const read = file => JSON.parse(readFileSync(new URL(`../mods/canopy/${file}`, import.meta.url), "utf8")),
    names = theme => Object.keys(theme.colors).sort();
  for (const [theme, { file, ground }] of Object.entries(THEMES)) {
    assert.deepEqual(names(read(file)), names(read("theme.json")));
    assert.equal(read(file).colors.background, ground);
    assert.equal(new Set(worktreeColors({ theme })).size, PALETTE.length);
  }
});
test("a theme brings its own ink, and leaving it brings Proton's back", () => {
  const before = { ...INK };
  wear({ theme: "light" });
  assert.notEqual(INK.header, before.header);
  wear({ theme: "dark" });
  assert.equal(INK.talk, before.talk);
  wear(undefined);
  assert.deepEqual(INK, before);
});
