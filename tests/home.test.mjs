// Run: node --test tests/*.mjs. A repository's main checkout has no card. With design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cx, state, themeFrom } from "../design/draw.mjs";
const { Strip } = await import("../mods/canopy/strip.js"),
  { Viewer } = await import("../mods/canopy/viewer.js"),
  { hold, isHome } = await import("../mods/canopy/data.js"),
  { goHome, leaveHome, stirring } = await import("../mods/canopy/home.js");

const tree = (branch, more = {}) => ({ path: `/shop/${branch}`, branch, tickets: [], dirty: 0, active: 1, main: false, ...more }),
  space = (w, active = false) => ({ id: w.path, name: w.branch, folder: w.path, active, status: "idle", tabs: [] });
/** `open`: the worktrees with a space, the first one is shown. */
function set(worktrees, open, more = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../mods/canopy/theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"] },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "develop", worktrees }] },
      "canopy.remote": { prs: [], reviews: [] },
      "canopy.setup": { repos: true, agent: true, host: true, tickets: true },
      ...more,
    }),
  );
  state.spaces = open.map((w, i) => space(w, !i));
  state.ran = [];
}
const header = () => {
  const s = new Strip();
  Object.assign(s, { width: 1400, offset: 0, error: null });
  return s.render().html();
};
const main = tree("develop", { main: true }),
  a = tree("a"),
  b = tree("b", { active: 5 });

test("a main checkout is home while it is on the default branch, whatever that is called", () => {
  set([main], []);
  assert.ok(isHome({ ...main, repo: "/shop" }));
  assert.ok(!isHome({ ...main, repo: "/shop", branch: "feature" }));
  assert.ok(!isHome({ ...a, repo: "/shop", branch: "develop" })); // somebody's worktree of it
  assert.ok(isHome({ ...main, repo: "/other", branch: "master" })); // this clone doesn't know its default branch
});
test("it has no card, not even when the window shows it, and has one on another branch", () => {
  set([main, a], [main]);
  assert.ok(!header().includes('title="develop'));
  assert.ok(header().includes('title="a\n'));
  set([{ ...main, branch: "feature" }, a], [a]);
  assert.ok(header().includes('title="feature'));
});
test("without worktrees the window says so, and offers to make one", () => {
  set([main], [main]);
  assert.ok(header().includes("No worktrees yet"));
  const v = new Viewer();
  v.init(null, cx);
  assert.match(v.render().html(), /No worktrees yet.*New Worktree/s);
});
test("it goes to the worktree you were in last, never to home or to one on hold", () => {
  set([main, a, b], [main, a, b]);
  leaveHome();
  assert.deepEqual(state.ran, [["space.select", { id: b.path }]]);
  set([main, a, b], [main, a, b], { "canopy.aside": { [b.path]: { branch: "b", aside: true } } });
  leaveHome();
  assert.deepEqual(state.ran, [["space.select", { id: a.path }]]);
  set([main, a, b], [a, main, b]);
  leaveHome();
  assert.deepEqual(state.ran, []); // you are in one
  set([main, a], [main]);
  leaveHome();
  assert.deepEqual(state.ran, []); // the other one isn't open
});
test("putting the one you are in on hold doesn't take you home", () => {
  set([main, a, b], [a, main, b]);
  hold({ ...a, repo: "/shop" });
  assert.deepEqual(state.ran, [["space.select", { id: b.path }]]);
});
test("what goes on at home is told, and a click goes there without starting an AI tool", () => {
  set([main, a], [a]);
  assert.ok(!header().includes("The main checkout"));
  const dirty = { ...main, dirty: 2 };
  set([dirty, a], [a], { "canopy.stacks": { stacks: { [main.path]: { running: true } } } });
  assert.deepEqual(stirring({ ...dirty, repo: "/shop" }), ["2 uncommitted files", "its app is running"]);
  assert.ok(header().includes("shop develop: 2 uncommitted files, its app is running"));
  goHome({ ...dirty, repo: "/shop" });
  assert.deepEqual(state.ran, [["space.new", { name: "shop develop", folder: main.path, focus: true }]]);
});
