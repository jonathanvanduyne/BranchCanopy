// Run: node --test tests/*.mjs. The window as you like it: what a card says, how much room rows take, what moves, the fonts, and how a setting is found. With
// design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { Strip } = await import("../mod/strip.js"),
  { Setup } = await import("../mod/setup.js"),
  { DEFAULTS, LOOKS } = await import("../mod/defaults.js"),
  { keepFonts, moves, rowOf, takeSettings } = await import("../mod/data.js"),
  { toggle } = await import("../mod/toggle.js"),
  { theme } = await import("../mod/theme.js");

function set(config = {}, more = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"], ...config },
      "canopy.local": {
        repos: [{ path: "/shop", name: "shop", default: "main", host: "github", worktrees: [{ path: "/w/a", branch: "a", tickets: [], dirty: 3 }] }],
      },
      "canopy.remote": { prs: [], reviews: [], ended: [{ repo: "/shop", branch: "a", number: 4, state: "merged", later: 2 }] },
      "canopy.turns": { "/w/a": 1 },
      ...more,
    }),
  );
  state.spaces = [{ id: "a", name: "a", folder: "/w/a", active: true, tabs: [] }];
  state.props = {};
}
const header = () => Object.assign(new Strip(), { width: 1600, offset: 0, top: 8, error: null }).render().html();

test("a card says what you want of it, and the names get the room of the rest", () => {
  set();
  const all = header();
  for (const words of [">Your turn<", ">±3<", ">Merged<"]) assert.ok(all.includes(words), words);
  set({ card_shows: ["dirty"] });
  const less = header();
  assert.ok(less.includes(">±3<") && !less.includes(">Your turn<") && !less.includes(">Merged<"));
  set({ card_shows: [] });
  assert.ok(!header().includes(">±3<"));
});
test("rows are as high as you like them", () => {
  set({ density: "compact" });
  assert.equal(rowOf(25), 21);
  set({ density: "roomy" });
  assert.equal(rowOf(25), 30);
  set();
  assert.equal(rowOf(25), 25);
});
test("things move unless you or your system say no", () => {
  const seen = () => [moves(), /transition/.test(toggle(true, theme()).html())];
  set();
  assert.equal(seen()[0], true);
  set({}, { "canopy.looks": { dark: true, still: true } });
  assert.equal(moves(), false);
  set({ motion: "all" }, { "canopy.looks": { dark: true, still: true } });
  assert.equal(moves(), true);
  set({ motion: "less" });
  assert.equal(moves(), false);
});
test("the settings that the window keeps know how the system looks", () => {
  set({}, { "canopy.looks": { dark: false, still: false } });
  takeSettings({ repos: ["/shop"], theme: "system" });
  assert.equal(state.shared.get("canopy.config").dark, false);
});
test("fonts go into the layout's file, and out of it again", async () => {
  const file = "/app/layouts/BranchCanopy.json",
    own = { id: "root", theme: "branchcanopy", children: [] };
  state.files = { [file]: JSON.stringify(own) };
  await keepFonts({ font: "Inter", chat_size: 16 });
  assert.deepEqual(JSON.parse(state.files[file]), { ...own, ui_font: "Inter", font_size: 16 });
  const before = state.files[file];
  await keepFonts({ font: "Inter", chat_size: 16 });
  assert.equal(state.files[file], before, "written only when it changes: Herdr reads it again each time");
  await keepFonts({ font: "", code_font: "Hack", chat_size: 0 });
  assert.deepEqual(JSON.parse(state.files[file]), { ...own, font: "Hack" });
  state.files = {};
});
const look = () => {
  const s = new Setup();
  s.init(null, cx);
  s.tab = "look";
  return s;
};
test("a setting is found by its words, and by what they mean", () => {
  set();
  const s = look(),
    titles = html => ["Start from a look", "Colors", "Worktree cards", "Rainbow indentation", "What moves"].filter(x => html.includes(`>${x}<`));
  assert.deepEqual(titles(s.render().html()), ["Start from a look", "Colors"], "one page at a time");
  click(s, "look-page-window");
  assert.deepEqual(titles(s.render().html()), ["What moves"]);
  s.find.set_value("Rainbow");
  assert.deepEqual(titles(s.render().html()), ["Rainbow indentation"]);
  assert.ok(!s.render().html().includes(">Open files in<"));
  s.find.set_value("animation");
  assert.match(s.render().html(), /What moves/);
  s.find.set_value("your turn");
  assert.deepEqual(titles(s.render().html()), ["Worktree cards"]);
  s.find.set_value("elephant");
  assert.match(s.render().html(), /No setting has that in it/);
});
test("a look changes only what isn't so yet", () => {
  set({ sound: "none" });
  const s = look(),
    asked = [];
  s.prefer = (_cx, key) => asked.push(key);
  click(s, "look-calm");
  assert.deepEqual(asked.sort(), ["card_shows", "colored_frames", "motion", "repo_header"]);
  asked.length = 0;
  set(LOOKS.calm[2]);
  click(s, "look-calm");
  assert.deepEqual(asked, []);
  assert.ok(Object.keys(LOOKS.calm[2]).every(key => key in DEFAULTS));
});
