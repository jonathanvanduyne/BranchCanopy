// Run: node --test tests/*.mjs. The islands that are put away, and what the bar at the edge says meanwhile, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
import { foldsOf, railOf } from "../mod/arrange.js";
import { find, herdr, lies, own } from "./islands.mjs";
const { Rail, anyFolded, crowd, focus, open } = await import("../mod/focus.js"),
  { READY, arrangement, bring, fold, nextLayout, putAway, rearrange, save, saved, forget, openArranger, startDrag } = await import("../mod/islands.js"),
  { Drag } = await import("../mod/seam.js"),
  { openFile } = await import("../mod/data.js");

state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
const now = () => lies(arrangement());
function start({ wide = 1440, motion = "less", ...config } = {}) {
  state.layout = own();
  state.ran = [];
  state.files = {};
  state.overlays = [];
  state.shared = new Map([["canopy.wide", wide], ["canopy.high", 820], ["canopy.config", { repos: [], motion, ...config }]]); // prettier-ignore
}

test("focus leaves only the chat, and once more brings everything back as it was", async () => {
  for (const turned of [false, true]) {
    start();
    if (turned) await rearrange(READY[3].arr);
    await herdr();
    const before = arrangement(),
      was = now();
    focus();
    await herdr();
    assert.equal(now(), turned ? "(files) | (summary) / chat" : "(summary) / chat | (files)");
    assert.deepEqual(foldsOf(state.layout), { files: true, summary: true, chat: false, plan: true });
    assert.equal(railOf(state.layout), turned ? "left" : "right", "the bar is where the chat isn't");
    assert.ok(anyFolded());
    focus();
    await herdr();
    assert.deepEqual([now(), railOf(state.layout), anyFolded()], [was, null, false]);
    const size = arr => arr.columns.map(c => [c.size, c.places.map(p => p.size)]);
    assert.deepEqual(size(arrangement()), size(before), "all as large as before");
  }
});
test("one island comes back by itself, and nothing is asked for twice", async () => {
  start();
  focus();
  await herdr();
  bring("summary");
  assert.deepEqual(state.ran.map(([command, { id }]) => [command, id.replace(/-.*/, "")]), [["layout.show", "place"], ["layout.show", "seam"]]); // prettier-ignore
  await herdr();
  assert.deepEqual([now(), railOf(state.layout)], ["summary / chat | (files)", "right"]);
  bring("summary");
  assert.deepEqual(state.ran, []);
});
test("an island that you put away has a place on the bar, and comes back where it was", async () => {
  start();
  for (const id of ["summary", "chat", "files"]) {
    putAway(id);
    await herdr();
    assert.ok(!now().includes(id));
    assert.equal(railOf(state.layout), "right");
    bring(id);
    await herdr();
    assert.deepEqual([now(), railOf(state.layout)], ["summary / chat | files", null], id);
  }
  putAway("plan");
  assert.deepEqual(state.files, {}, "it wasn't there");
  putAway("summary", "files", "chat");
  await herdr();
  assert.equal(now(), "chat", "one always stays");
});
test("of two that share a place, the other one comes to the front", async () => {
  start();
  await rearrange({
    columns: [{ size: { weight: 1 }, places: [{ size: { weight: 1 }, islands: ["chat", "files"], shown: "chat" }] }],
    away: ["plan", "summary"],
  });
  await herdr();
  assert.equal(now(), "chat*+files");
  bring("files");
  await herdr();
  assert.equal(now(), "chat+files*");
  assert.deepEqual(foldsOf(state.layout), { files: false, summary: true, chat: true, plan: true });
});
test("a file that you open brings the files back, one that opens by itself doesn't", async () => {
  start();
  fold(p => !p.islands.includes("files"));
  await herdr();
  openFile("/w/a", "a.ts", "branch", null, false);
  assert.deepEqual(state.ran, []);
  openFile("/w/a", "a.ts");
  await herdr();
  assert.equal(foldsOf(state.layout).files, false);
});
test("the bar says what waits, and leads there", async () => {
  start();
  focus();
  await herdr();
  const waits = { id: "c1", kind: "thread", author: "ann", text: "Rename it", url: "u", at: "2026-12-28T10:00:00Z", path: "a.ts", line: 3 },
    pull = { repo: "/shop", branch: "a", number: 6, title: "Mine", url: "u6", mine: true, tickets: [], unresolved: [], reviewers: [], checks: {}, needs: [waits] }; // prettier-ignore
  for (const [key, value] of Object.entries({
    "canopy.config": { repos: ["/shop"], motion: "less" },
    "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", worktrees: [{ path: "/w/a", branch: "a", tickets: [], dirty: 2 }] }] },
    "canopy.remote": { prs: [pull], reviews: [], ended: [] },
    "canopy.git": { root: "/w/a", files: [{ path: "a" }, { path: "b" }] },
  }))
    state.shared.set(key, value);
  state.spaces = [{ id: "a", name: "a", folder: "/w/a", active: true, tabs: [] }];
  const rail = new Rail();
  state.props = { side: "left" };
  assert.doesNotMatch(rail.render().html(), /Source Control/, "the other one is empty");
  state.props = { side: "right" };
  const html = rail.render().html();
  assert.match(html, />1</);
  assert.match(html, />2</);
  click(rail, "rail-changes");
  await herdr();
  assert.deepEqual([state.shared.get("canopy.tab"), now()], ["changes", "(summary) / chat | files"]);
  click(rail, "rail-summary");
  await herdr();
  assert.equal(railOf(state.layout), null);
  putAway("chat");
  await herdr();
  state.agents = [{ space: "a", status: "blocked" }];
  assert.match(rail.render().html(), /It needs you[^]*>1</, "a chat that waits for you says so");
  state.agents = [];
  state.spaces = [];
});
test("an island that is dragged too small to use is put away, with the size it had", async () => {
  start();
  const drag = new Drag([{ col: 1 }]),
    at = x => ({ position: { x, y: 0 }, pressed_button: "left" }),
    before = arrangement();
  drag.start(at(0), { ...cx, stop_propagation() {} });
  for (const x of [300, 480, 520, 560, 700]) if (drag.on) drag.move(at(x), cx);
  assert.equal(drag.on, false);
  await herdr();
  assert.equal(now(), "summary / chat");
  bring("files");
  await herdr();
  const share = arr => arr.columns[1].size.weight / (arr.columns[0].size.weight + arr.columns[1].size.weight);
  assert.ok(Math.abs(share(arrangement()) - share(before)) < 0.01);
});
test("in a window that gets too narrow the one furthest from the chat makes room, and comes back with it", async () => {
  start();
  await rearrange({
    columns: [["chat"], ["files"], ["plan"]].map(islands => ({ size: { weight: 1 }, places: [{ size: { weight: 1 }, islands, shown: islands[0] }] })),
    away: ["summary"],
  });
  await herdr();
  const at = async wide => {
    state.shared.set("canopy.wide", wide);
    for (let i = 0; i < 4; i++) {
      crowd();
      await herdr();
    }
    return now();
  };
  assert.equal(await at(1440), "chat | files | plan");
  assert.equal(await at(1000), "chat | files | (plan)");
  assert.equal(await at(700), "chat | (files) | (plan)");
  assert.equal(await at(1440), "chat | files | plan");
  focus();
  await herdr();
  assert.equal(await at(1440), "chat | (files) | (plan)", "what you put away yourself stays away");
});
test("what the settings say shows when the window opens", async () => {
  for (const [how, want] of [
    ["focus", "(summary) / chat | (files)"],
    ["all", "summary / chat | files"],
  ]) {
    // prettier-ignore
    start({ motion: "system" });
    if (how === "all") focus();
    await herdr();
    state.overlays = [];
    open(how);
    await herdr();
    assert.deepEqual([now(), state.overlays], [want, []]);
  }
});
test("layouts are kept under their names, and a key goes from one to the next", async () => {
  start();
  save("  Mine  ", { columns: [{ places: [{ islands: ["files"] }] }], away: [] });
  save("", READY[0].arr);
  save("Bad", { columns: [] });
  assert.deepEqual(saved().map(s => s.name), ["Mine"]); // prettier-ignore
  const seen = [];
  for (let i = 0; i < 5; i++) {
    nextLayout();
    await herdr();
    seen.push(now());
  }
  assert.deepEqual(seen, ["chat | plan", "chat | files", "files | summary / chat", "files", "summary / chat | files"]);
  forget("Mine");
  assert.deepEqual(saved(), []);
});
test("things move over the islands only when they may move at all", async () => {
  start({ motion: "less" });
  putAway("summary");
  await herdr();
  assert.deepEqual(state.overlays, []);
  start({ motion: "all" });
  putAway("summary");
  await herdr();
  assert.deepEqual(state.overlays.map(o => [o.kind, o.props.mode]), [["window", "glide"]]); // prettier-ignore
  startDrag("chat", { x: 5, y: 5 });
  openArranger();
  assert.deepEqual(state.overlays.slice(1).map(o => [o.kind, o.props.mode]), [["dialog", "drag"], ["dialog", "edit"]]); // prettier-ignore
  state.shared.delete("canopy.wide");
  state.overlays = [];
  startDrag("chat", { x: 5, y: 5 });
  assert.deepEqual(state.overlays, [], "before the window was measured");
});
test("with a layout that isn't this one, nothing happens and nothing breaks", () => {
  start();
  state.layout = { id: "root", type: "column", children: [] };
  for (const does of [
    focus,
    crowd,
    nextLayout,
    openArranger,
    () => putAway("chat"),
    () => bring("files"),
    () => open("focus"),
    () => startDrag("chat", { x: 1, y: 1 }),
  ])
    does();
  state.props = { side: "right" };
  new Rail().render();
  assert.deepEqual([state.ran, state.overlays, state.files], [[], [], {}]);
  assert.ok(find(own(), "islands"));
});
