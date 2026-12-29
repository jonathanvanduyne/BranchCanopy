// Run: node --test tests/*.mjs. The part of the window that shows a file, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cx, state, themeFrom } from "../design/draw.mjs";
const { Viewer } = await import("../mod/viewer.js"), { drafts, openFile, opened } = await import("../mod/data.js");

const ROOT = "/shop/a";
function viewer(mode = "file") {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
  state.shared = new Map(Object.entries({ "canopy.config": { repos: ["/shop"] }, "canopy.local": { repos: [] }, "canopy.git": { root: ROOT, folder: ROOT, files: [], stamp: "1" }, "canopy.setup": { repos: true, agent: true, host: true, tickets: true } }));
  openFile("/shop/b", "other.js"); openFile(ROOT, "src/a.js", mode);
  const v = new Viewer(); v.init(null, cx); v.sync(cx);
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
  for (const mode of ["file", "diff", "history"]) assert.match(viewer(mode).render().html(), /title="Close this file \(⌘W\)/);
});
