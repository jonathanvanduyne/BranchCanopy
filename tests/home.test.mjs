// Run: node --test tests/*.mjs. A repository's main checkout has no card. With design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { Strip } = await import("../mods/canopy/strip.js"),
  { Viewer } = await import("../mods/canopy/viewer.js"),
  { hold, isHome } = await import("../mods/canopy/data.js"),
  { goHome, leaveHome, stirring } = await import("../mods/canopy/home.js"),
  { Menu } = await import("../mods/canopy/menu.js");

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
const strip = (width = 1400) => Object.assign(new Strip(), { width, offset: 0, error: null }),
  header = width => strip(width).render().html();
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
test("what goes on at home is told, and going there starts no AI tool", () => {
  set([main, a], [a]);
  assert.ok(!header().includes("Click for what you can do there"));
  const dirty = { ...main, dirty: 2 };
  set([dirty, a], [a], { "canopy.stacks": { stacks: { [main.path]: { running: true } } } });
  assert.deepEqual(stirring({ ...dirty, repo: "/shop" }), ["2 uncommitted files", "its app is running"]);
  assert.ok(header().includes("develop: 2 uncommitted files, its app is running"));
  assert.ok(!header().includes("App running")); // only the dots, as the words are in the menu
  goHome({ ...dirty, repo: "/shop" });
  assert.deepEqual(state.ran, [["space.new", { name: "shop develop", folder: main.path, focus: true }]]);
});
test("the header starts with the branch that worktrees are made from, and only what goes on there can be pressed", () => {
  set([main, a], [a]);
  state.clicks.clear();
  assert.match(header(), /From.*develop.*New Worktree.*title="a\n/s);
  assert.ok(state.clicks.has("wt-new") && !state.clicks.has("origin") && !state.clicks.has("origin-branch") && !state.clicks.has("origin-more"));
  set([{ ...main, dirty: 1 }, a], [a]);
  header();
  state.overlays = [];
  state.clicks.get("origin-more")(null, cx);
  assert.deepEqual([state.overlays[0].props.part, state.overlays[0].props.path], ["menu", main.path]);
});
test("what runs at home can be stopped from its menu, whatever the menus of the cards have in them", () => {
  const menu = () => {
    const m = new Menu();
    m.init(null, cx);
    state.clicks.clear();
    return [m, m.render().html()];
  };
  const rows = () => [...state.clicks.keys()].filter(id => /^menu-(?!away|below|sheet)/.test(id));
  const stacks = more => ({ "canopy.stacks": { stacks: { [main.path]: { set: true, running: true, ...more } } } });
  state.props = { path: main.path };
  set([main, a], [a], { ...stacks(), "canopy.config": { repos: ["/shop"], card_icons: [] } });
  const [m, html] = menu();
  assert.deepEqual(rows(), ["menu-go", "menu-stack", "menu-stop"]);
  assert.ok(html.includes("develop") && !html.includes("On hold"));
  click(m, "menu-stop");
  assert.equal(state.shared.get("canopy.stopAsk").path, main.path);
  set([main, a], [a], { ...stacks(), "canopy.stops": { [main.path]: { busy: true } } });
  assert.ok(header().includes("M21 12a9 9 0 1 1-6.219-8.56")); // the spinner, instead of the dots
  menu();
  assert.deepEqual(rows(), ["menu-go", "menu-stack"]);
  set([{ ...main, dirty: 1 }, a], [a], stacks({ running: false }));
  menu();
  assert.deepEqual(rows(), ["menu-go"]);
});
test("the menu says what goes on at home, and leads to the other main checkouts where something does", () => {
  const open = path => {
    state.props = { path };
    const m = new Menu();
    m.init(null, cx);
    return m;
  };
  set([{ ...main, dirty: 2 }, a], [a]);
  assert.match(open(main.path).render().html(), /Go to its folder.*2 uncommitted files/s);
  const api = { path: "/api", name: "api", default: "main", worktrees: [{ ...tree("main", { main: true }), path: "/api" }] },
    shop = { path: "/shop", name: "shop", default: "develop", worktrees: [{ ...main, dirty: 1 }, a] },
    running = { "canopy.stacks": { stacks: { "/api": { set: true, running: true } } } };
  set([], [a], { "canopy.config": { repos: ["/shop", "/api"] }, "canopy.local": { repos: [shop, api] }, ...running });
  const m = open(main.path);
  assert.match(m.render().html(), /shop develop.*api main.*Its app is running/s);
  click(m, "menu-other-/api");
  assert.deepEqual([state.shared.get("canopy.menu").path, m.rows.map(r => r.id)], ["/api", ["go", "stack", "stop", `other-${main.path}`]]);
  const s = strip();
  s.menuOf = main.path;
  s.menus(cx);
  assert.equal(s.menuOf, "/api"); // so that the header notices when that one is closed
});
test("a narrow header leaves room for the cards", () => {
  const full = { "canopy.remote": { prs: [], reviews: [{ repo: "/shop", branch: "theirs", author: "ann", number: 4, title: "Theirs" }] } };
  for (const width of [760, 899, 900, 1100, 1199, 1200]) {
    set([{ ...main, dirty: 1 }, a, b], [a], { ...full, "canopy.aside": { [b.path]: { branch: "b", aside: true } } });
    const s = strip(width),
      html = s.render().html(),
      room = Number(html.match(new RegExp(`left:${s.left}px;top:0px;width:(-?[\\d.]+)px`))[1]);
    assert.ok(room >= 190, `${room} pixels for the cards of ${width}`);
    assert.equal(html.includes(">From<"), width >= 1200);
    assert.ok(html.includes("New Worktree")); // in its tooltip, where it is only a plus
  }
});
test("the brackets are around the worktrees that come from the branch at the start, and nothing else", () => {
  const BRACKET = "width:10px;height:32px;overflow:hidden",
    /** What stands in the row, from left to right. */
    row = () =>
      [...header().matchAll(/left:(-?\d+)px;top:8px;(width[^"]*)"/g)]
        .map(([, left, style]) => ({ left: Number(left), what: style === BRACKET ? "bracket" : "card" }))
        .sort((one, other) => one.left - other.left)
        .map(piece => piece.what);
  set([main], []);
  assert.deepEqual(row(), []);
  set([main, a, b], [a]);
  assert.deepEqual(row(), ["bracket", "card", "card", "bracket"]);
  const api = { path: "/api", name: "api", default: "main", worktrees: [{ ...tree("c"), path: "/api/c" }] },
    shop = { path: "/shop", name: "shop", default: "develop", worktrees: [main, a] };
  set([main, a], [a], { "canopy.config": { repos: ["/shop", "/api"] }, "canopy.local": { repos: [shop, api] } });
  assert.deepEqual(row(), ["bracket", "card", "bracket", "card"]);
  const loose = { "canopy.remote": { prs: [{ repo: "/shop", branch: "loose", number: 7, title: "Loose", state: "OPEN", needs: [] }], reviews: [] } };
  set([main, a], [a], loose);
  assert.deepEqual(row(), ["bracket", "card", "bracket", "card"]);
  set([main, a], [a], { ...loose, "canopy.job": { kind: "create", state: "running", repo: "/shop", branch: "new", steps: [], at: Date.now() } });
  assert.deepEqual(row(), ["bracket", "card", "card", "bracket", "card"]); // the one being made belongs to them, too
});
