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
test("every color that is taken from the theme is in it", () => {
  const theme = JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")), known = name => name in theme.colors || Boolean(theme.ansi[/^ansi(\d+)$/.exec(name)?.[1]]);
  const used = lines.flatMap(l => [...l.text.matchAll(/\.(?:bg|text_color|border_color)\(([^()]*)/g)].flatMap(([, inside]) => [...inside.matchAll(/\bt\.(\w+)/g)].map(m => ({ name: m[1], at: l.at }))));
  assert.ok(used.length > 200);
  assert.deepEqual(used.filter(u => !known(u.name)).map(u => `${u.name} at ${u.at}`), []);
});
test("On hold can be read on its yellow in every theme, and isn't the color of anything else", () => {
  const light = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const theme of Object.keys(tokens.THEMES)) {
    tokens.wear({ theme });
    const { hold, holdFill, holdOver, header } = tokens.INK;
    for (const fill of [holdFill, holdOver]) { // a fill with a tint lets the header through
      const part = fill.length > 7 ? parseInt(fill.slice(7), 16) / 255 : 1, mix = "#" + [1, 3, 5].map(i => Math.round(parseInt(fill.slice(i, i + 2), 16) * part + parseInt(header.slice(i, i + 2), 16) * (1 - part)).toString(16).padStart(2, "0")).join("");
      const [a, b] = [light(hold), light(mix)].sort((x, y) => y - x);
      assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${theme}: ${fill}`);
    }
    assert.equal(Object.values(tokens.INK).filter(c => c === tokens.INK.hold).length, 1);
  }
  tokens.wear(undefined);
});
