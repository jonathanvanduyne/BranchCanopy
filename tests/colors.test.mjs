// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as tokens from "../mods/canopy/colors.js";
import { APART, apart, worktreeColors } from "../mods/canopy/palette.js";
import { code, linesOf } from "./code.mjs";

const lines = linesOf(code("colors.js"));

test("colors and tints are written out only in colors.js", () => {
  const raw = /["'`]#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})["'`]|\b(?:rgb|hsl)a?\(|[+?:] ?["'][0-9a-f]{2}["']|\$\{[^}]*\}[0-9a-f]{2}`\)/i;
  assert.deepEqual(
    lines.filter(l => raw.test(l.text)).map(l => l.at),
    [],
  );
});
test("every color and tint that is used has a definition", () => {
  const used = lines.flatMap(l =>
    [...l.text.matchAll(/\b(INK|TINT|CODE)\.(\w+)/g)].map(([name, group, key]) => ({ name: `${name} at ${l.at}`, found: key in tokens[group] })),
  );
  assert.ok(used.length > 50);
  assert.deepEqual(
    used.filter(u => !u.found).map(u => u.name),
    [],
  );
});
test("every color that is taken from the theme is in it", () => {
  const theme = JSON.parse(readFileSync(new URL("../mods/canopy/theme.json", import.meta.url), "utf8")),
    known = name =>
      name in theme.colors || name in tokens.ROLES || name === "outline" /* theme.js makes it */ || Boolean(theme.ansi[/^ansi(\d+)$/.exec(name)?.[1]]);
  const used = lines.flatMap(l =>
    [...l.text.matchAll(/\.(?:bg|text_color|border_color)\(([^()]*)/g)].flatMap(([, inside]) =>
      [...inside.matchAll(/\bt\.(\w+)/g)].map(m => ({ name: m[1], at: l.at })),
    ),
  );
  assert.ok(used.length > 200);
  assert.deepEqual(
    used.filter(u => !known(u.name)).map(u => `${u.name} at ${u.at}`),
    [],
  );
});
test("On hold can be read on its yellow in every theme, and isn't the color of anything else", () => {
  const light = c =>
    [1, 3, 5]
      .map(i => parseInt(c.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const theme of Object.keys(tokens.THEMES)) {
    tokens.wear({ theme });
    const { hold, holdFill, holdOver, header } = tokens.INK;
    for (const fill of [holdFill, holdOver]) {
      // a fill with a tint lets the header through
      const part = fill.length > 7 ? parseInt(fill.slice(7), 16) / 255 : 1,
        mix =
          "#" +
          [1, 3, 5]
            .map(i =>
              Math.round(parseInt(fill.slice(i, i + 2), 16) * part + parseInt(header.slice(i, i + 2), 16) * (1 - part))
                .toString(16)
                .padStart(2, "0"),
            )
            .join("");
      const [a, b] = [light(hold), light(mix)].sort((x, y) => y - x);
      assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${theme}: ${fill}`);
    }
    assert.equal(Object.values(tokens.INK).filter(c => c === tokens.INK.hold).length, 1);
  }
  tokens.wear(undefined);
});
test("the colors of actions are the theme's", () => {
  for (const [id, { file, actions }] of Object.entries(tokens.THEMES)) {
    const { colors } = JSON.parse(readFileSync(new URL(`../mods/canopy/${file}`, import.meta.url), "utf8"));
    assert.deepEqual(Object.keys(actions), Object.keys(tokens.ROLES));
    for (const [name, color] of Object.entries(actions)) assert.equal(color, colors[tokens.ROLES[name]], `${name} in ${id}`);
  }
});
test("no worktree can be taken for an action, for On hold, for a teammate's work, or for another worktree", () => {
  for (const theme of Object.keys(tokens.THEMES)) {
    tokens.wear({ theme });
    const all = worktreeColors({ theme }),
      { colors } = JSON.parse(readFileSync(new URL(`../mods/canopy/${tokens.THEMES[theme].file}`, import.meta.url), "utf8"));
    const taken = { ...tokens.THEMES[theme].actions, solid: colors.solid, hold: tokens.INK.hold, holdLine: tokens.INK.holdLine, review: tokens.INK.review };
    for (const [i, color] of all.entries()) {
      for (const [name, other] of Object.entries(taken))
        assert.ok(apart(color, other) >= APART, `${color} and ${name} in ${theme}: ${apart(color, other).toFixed(1)}`);
      for (const other of all.slice(0, i)) assert.ok(apart(color, other) >= APART, `${color} and ${other} in ${theme}`);
    }
  }
  tokens.wear(undefined);
});
test("a palette of your own keeps its hues, and gives way to the actions too", () => {
  for (const theme of Object.keys(tokens.THEMES)) {
    const { actions } = tokens.THEMES[theme],
      own = [actions.info, actions.positive, actions.negative, actions.warning, "#8E44AD", "#16A085"],
      got = worktreeColors({ theme, palette: { accent: actions.info, colors: own } });
    assert.equal(new Set(got).size, own.length);
    for (const color of got) for (const [name, other] of Object.entries(actions)) assert.ok(apart(color, other) >= APART, `${color} and ${name} in ${theme}`);
  }
});
