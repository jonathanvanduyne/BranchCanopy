// A key that a dialog stops is not typed into its fields. So where there are fields, only the keys a dialog uses itself may be stopped.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const MOD = new URL("../mods/canopy/", import.meta.url);
const files = readdirSync(MOD)
  .filter(f => f.endsWith(".js"))
  .map(f => [f, readFileSync(new URL(f, MOD), "utf8")]);

test("dialogs with text fields let typing through", () => {
  const typed = files.filter(([f, code]) => f === "dialog.js" || /\b(Input|Textarea)State\.new\(/.test(code)); // dialog.js: the frame of several of them
  assert.ok(typed.length > 4);
  for (const [f, code] of typed)
    for (const line of code.split("\n").filter(l => l.includes(".on_key_down(")))
      assert.doesNotMatch(line, /\} cx\.stop_propagation\(\); \}\)/, `${f} stops every key`);
});
