// Run: node --test tests/*.mjs. The part of the window that shows a file, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cx, state, themeFrom } from "../design/draw.mjs";
const { Viewer } = await import("../mods/canopy/viewer.js"),
  { drafts, openFile, opened } = await import("../mods/canopy/data.js");

const ROOT = "/shop/a";
function viewer(mode = "file") {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../mods/canopy/theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"] },
      "canopy.local": { repos: [] },
      "canopy.git": { root: ROOT, folder: ROOT, files: [], stamp: "1" },
      "canopy.setup": { repos: true, agent: true, host: true, tickets: true },
    }),
  );
  openFile("/shop/b", "other.js");
  openFile(ROOT, "src/a.js", mode);
  const v = new Viewer();
  v.init(null, cx);
  v.sync(cx);
  return v;
}
test("closing a file leaves nothing open in this worktree, and the others alone", () => {
  for (const mode of ["file", "diff", "history"]) {
    const v = viewer(mode);
    v.close(ROOT, cx);
    assert.equal(opened(ROOT), null, mode);
    assert.equal(opened("/shop/b").path, "other.js");
    assert.equal(v.key, null);
    assert.equal(v.past ?? v.rows, null);
    v.render();
  }
});
test("edits that weren't saved are kept when the file is closed", () => {
  const v = viewer();
  Object.assign(v, { full: `${ROOT}/src/a.js`, base: "before", locked: false });
  Object.defineProperty(v.editor, "text", { get: () => "typed" });
  assert.ok(v.unsaved);
  v.close(ROOT, cx);
  assert.deepEqual(drafts()[`${ROOT}/src/a.js`], { base: "before", text: "typed" });
  assert.equal(v.full, null);
});
test("the × is there for every way to look at a file, and the key closes it too", () => {
  for (const mode of ["file", "diff", "history"]) assert.match(viewer(mode).render().html(), /title="Close this file \(Ctrl\+W\)/);
});
test("the logo keeps clear of the Mac's window buttons, which aren't there in full screen, and drops its name when it is narrow", async () => {
  const { Strip } = await import("../mods/canopy/strip.js"),
    at = (width, more) => {
      viewer();
      Object.assign(state, { platform: "macos", fullscreen: false }, more);
      const s = new Strip();
      s.width = width;
      s.offset = 0;
      s.error = null;
      const html = s.render().html();
      return [Number(/left:([\d.]+)px;top:[\d.]+px"><div title="Many branches/.exec(html)[1]), html.includes('viewBox="112 0 368 96"'), s.left];
    };
  const [left, words, cards] = at(1400),
    full = at(1400, { fullscreen: true });
  assert.deepEqual([left, words], [78, true]);
  assert.deepEqual([full[0], full[1], cards - full[2]], [10, true, 68]);
  assert.deepEqual(at(800).slice(0, 2), [78, false]);
  assert.equal(at(1400, { platform: "windows" })[0], 10);
  viewer();
  state.shared.set("canopy.config", { repos: ["/shop"], logo: false });
  const s = new Strip();
  Object.assign(s, { width: 1400, offset: 0, error: null });
  Object.assign(state, { platform: "macos", fullscreen: false });
  assert.ok(!s.render().html().includes("Many branches"));
  assert.equal(s.left, 78); // the cards take its place
  Object.assign(state, { platform: "macos", fullscreen: false });
});
test("the dots on a card are an arrow while their menu is open, and dots again however it is closed", async () => {
  const { Strip } = await import("../mods/canopy/strip.js");
  viewer();
  const s = new Strip(),
    color = "#44E1F9",
    w = { path: ROOT, repo: "/shop", branch: "a", tickets: [] },
    at = () =>
      [
        ...s
          .dots(w, 0, color)
          .html()
          .matchAll(/left:([\d.]+)px;top:([\d.]+)px/g),
      ].map(m => [Number(m[1]), Number(m[2])]),
    wide = () => new Set(at().map(([, top]) => top)).size > 1,
    was = Date.now;
  assert.equal(new Set(at().map(String)).size, 3); // three dots
  s.menuOf = ROOT;
  s.menus(cx);
  const arrow = at(),
    middle = arrow[(arrow.length - 1) / 2];
  assert.ok(arrow.every(p => p === middle || p[1] > middle[1])); // the middle one is on top
  assert.deepEqual(
    arrow.map(p => p[1]),
    arrow.map(p => p[1]).reverse(),
  );
  assert.equal(wide(), true); // clicked, and the menu is still on its way
  state.shared.set("canopy.menu", { path: ROOT, at: Date.now() });
  s.menus(cx);
  assert.equal(wide(), true);
  try {
    Date.now = () => was() + 2000;
    s.menus(cx);
  } finally {
    Date.now = was;
  } // gone without a word
  assert.equal(wide(), false);
  s.menuOf = ROOT;
  state.shared.set("canopy.menu", { path: ROOT, at: Date.now() });
  s.menus(cx);
  state.shared.set("canopy.menu", null);
  s.menus(cx);
  assert.equal(wide(), false);
});
test("a card shows its sticky notes, and nothing where there are none, also when it is selected", async () => {
  const { noteTabs, noteRoom } = await import("../mods/canopy/notes.js"),
    w = { path: ROOT, repo: "/shop", branch: "a" };
  viewer();
  assert.equal(noteTabs(w), null);
  assert.equal(noteRoom(w), 0);
  state.shared.set("canopy.notes", {
    [ROOT]: [
      { id: "1", color: "sun", text: "Try 0" },
      { id: "2", color: "sky", text: "" },
    ],
  });
  assert.match(noteTabs(w).html(), /title="2 sticky notes\n• Try 0"/);
  state.shared.set("canopy.config", { notes: false });
  assert.equal(noteTabs(w), null);
});
test("the menu on a card opens the notes, by its number too", async () => {
  const { Menu } = await import("../mods/canopy/menu.js");
  viewer();
  state.shared.set("canopy.local", { repos: [{ path: "/shop", name: "shop", host: "github", worktrees: [{ path: ROOT, branch: "a", tickets: [] }] }] });
  state.props = { path: ROOT, overlay: "1" };
  state.overlays = [];
  const m = new Menu();
  m.init(null, cx);
  m.render();
  m.key({ key: String(m.rows.findIndex(r => r.id === "notes") + 1) }, cx);
  assert.deepEqual(
    state.overlays.map(o => o.props),
    [{ part: "notes", path: ROOT }],
  );
});
