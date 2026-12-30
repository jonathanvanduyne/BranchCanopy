// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { SKILL_GROUPS } from "../mods/canopy/defaults.js";
import { flip, sorted } from "../mods/canopy/shown.js";

const all = [
  { say: "/release", origin: "repo" },
  { say: "/tidy", origin: "own" },
  { say: "/kit:draw", origin: "more" },
  { say: "/kit:new", origin: "more" },
];
const names = ({ shown, hidden }) => [shown.map(s => s.say), hidden.map(s => s.say)];

test("everything shows until you hide it", () => assert.deepEqual(names(sorted(all)), [all.map(s => s.say), []]));
test("a skill or a whole group can be hidden", () => {
  assert.deepEqual(names(sorted(all, ["/tidy"])), [["/release", "/kit:draw", "/kit:new"], ["/tidy"]]);
  assert.deepEqual(names(sorted(all, ["/tidy"], ["more"])), [["/release"], ["/tidy", "/kit:draw", "/kit:new"]]);
});
test("hiding twice brings it back, and leaves the others and the list itself alone", () => {
  const list = ["a", "b"];
  assert.deepEqual(flip(flip(list, "c"), "c"), ["a", "b"]);
  assert.deepEqual(flip(list, "a"), ["b"]);
  assert.deepEqual(list, ["a", "b"]);
});
test("setup.py knows the same groups", () => {
  const code = readFileSync(new URL("../mods/canopy/setup.py", import.meta.url), "utf8");
  assert.deepEqual(
    [...code.match(/key == "skill_groups_hidden":\s+return .* in \(([^)]*)\)/)[1].matchAll(/"(\w+)"/g)].map(m => m[1]),
    Object.keys(SKILL_GROUPS),
  );
});
