// Run: node --test tests/*.mjs. The islands that are put away, and what the bar at the edge says meanwhile, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
import { arrangementOf, foldsOf } from "../mod/arrange.js";
import { begin, find, from, herdr, lies, own, railOf, untouched } from "./islands.mjs";
const { Rail, anyFolded, crowd, focus, open } = await import("../mod/focus.js"),
  { READY, arrangement, bring, fold, nextLayout, putAway, rearrange, save, saved, forget, openArranger, startDrag, undo, undoable, turn } =
    await import("../mod/islands.js"),
  { Drag, Seam } = await import("../mod/seam.js"),
  { openFile } = await import("../mod/data.js"),
  { Explorer } = await import("../mod/explorer.js"),
  { div } = state.kit;

state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
const now = () => lies(arrangement());
function start({ wide = 1440, motion = "less", ...config } = {}) {
  begin();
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
    assert.deepEqual(foldsOf(state.layout), { files: true, summary: true, chat: false, plan: true, checks: true });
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
  await herdr();
  assert.deepEqual([now(), railOf(state.layout)], ["summary / chat | (files)", "right"]);
  bring("summary");
  assert.ok(untouched());
});
test("an island that you put away has a place on the bar, and comes back where it was", async () => {
  start();
  for (const id of ["summary", "chat", "files"]) {
    putAway([id]);
    await herdr();
    assert.ok(!now().includes(id));
    assert.equal(railOf(state.layout), "right");
    bring(id);
    await herdr();
    assert.deepEqual([now(), railOf(state.layout)], ["summary / chat | files", null], id);
  }
  putAway(["plan"]);
  assert.ok(untouched(), "it wasn't there");
  putAway(["summary", "files", "chat"]);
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
  assert.deepEqual(foldsOf(state.layout), { files: false, summary: true, chat: true, plan: true, checks: true });
});
test("a file that you open brings the files back, one that opens by itself doesn't", async () => {
  start();
  fold(p => !p.islands.includes("files"));
  await herdr();
  openFile("/w/a", "a.ts", "branch", null, false);
  assert.ok(untouched());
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
  const rail = new Rail(),
    html = rail.render().html();
  assert.match(html, />1</);
  assert.match(html, />2</);
  click(rail, "rail-changes");
  await herdr();
  assert.deepEqual([state.shared.get("canopy.tab"), now()], ["changes", "(summary) / chat | files"]);
  click(rail, "rail-summary");
  await herdr();
  assert.equal(railOf(state.layout), null);
  putAway(["chat"]);
  await herdr();
  state.agents = [{ space: "a", status: "blocked" }];
  assert.match(rail.render().html(), /It needs you[^]*>1</, "a chat that waits for you says so");
  state.agents = [];
  state.spaces = [];
});
test("dragged too small to use, an island goes when you let go, and not if you think better of it", async () => {
  start();
  const drag = new Drag([{ col: 1 }]),
    on = { ...cx, stop_propagation() {} },
    at = x => ({ position: { x, y: 0 }, pressed_button: "left" }),
    before = arrangement(),
    leaving = () => state.shared.get("canopy.leaving")?.ids ?? [];
  const share = arr => arr.columns[1].size.weight / (arr.columns[0].size.weight + arr.columns[1].size.weight);
  drag.start(at(0), on);
  for (const x of [300, 480, 700]) drag.move(at(x), on);
  assert.deepEqual([drag.on, leaving()], [true, ["files"]]);
  state.props = { part: "explorer" };
  assert.match(
    Object.assign(new Explorer(), { draw: () => div() })
      .render(cx)
      .html(),
    /Let go to put Files away/,
  );
  drag.move(at(100), on);
  assert.deepEqual(leaving(), []);
  drag.end(on);
  await herdr();
  assert.equal(now(), "summary / chat | files");
  undo();
  await herdr();
  assert.ok(Math.abs(share(arrangement()) - share(before)) < 0.01, "a size can be taken back, too");
  drag.start(at(0), on);
  drag.move(at(700), on);
  drag.end(on);
  await herdr();
  assert.deepEqual([now(), leaving()], ["summary / chat", []]);
  bring("files");
  await herdr();
  assert.ok(Math.abs(share(arrangement()) - share(before)) < 0.01, "with the size it had");
});
test("close to the same size on both sides a dragged line stays there, and shows it", () => {
  start();
  const seam = new Seam("columns", { col: 1 }),
    on = { ...cx, stop_propagation() {} },
    at = x => ({ position: { x, y: 0 }, pressed_button: "left" }),
    weights = () => state.ran.at(-1) && state.ran.slice(-2).map(([, { weight }]) => weight);
  seam.drag.start(at(0), on);
  seam.drag.move(at(0), on);
  seam.drag.move(at(2), on);
  seam.drag.end(on);
  assert.deepEqual([state.ran, undoable()], [[], false], "a click does nothing");
  seam.drag.start(at(0), on);
  seam.drag.move(at(100), on);
  const thin = seam.render().html();
  assert.notEqual(...weights());
  seam.drag.move(at(146), on);
  assert.equal(...weights());
  assert.notEqual(seam.render().html(), thin);
  seam.drag.move(at(200), on);
  assert.notEqual(...weights());
  assert.equal(seam.render().html(), thin);
  seam.drag.end(on);
});
test("a line isn't dragged while the islands are on their way", async () => {
  start();
  const drag = new Drag([{ col: 1 }]),
    at = x => ({ position: { x, y: 0 }, pressed_button: "left" }),
    on = { ...cx, stop_propagation() {} };
  rearrange(READY[3].arr);
  drag.start(at(0), on);
  assert.equal(drag.on, false);
  await herdr();
  drag.start(at(0), on);
  drag.move(at(20), on);
  rearrange(READY[2].arr);
  await herdr();
  drag.move(at(40), on);
  assert.deepEqual([drag.on, state.ran], [false, []]);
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
  putAway(["summary"]);
  await herdr();
  assert.deepEqual(state.overlays, []);
  start({ motion: "all" });
  putAway(["summary"]);
  await herdr();
  assert.deepEqual(state.overlays.map(o => [o.kind, o.props.mode]), [["window", "glide"]]); // prettier-ignore
  startDrag("chat", { x: 5, y: 5 });
  openArranger();
  assert.deepEqual(state.overlays.slice(1).map(o => [o.kind, o.props.mode]), [["window", "drag"], ["dialog", "edit"]]); // prettier-ignore
  state.shared.delete("canopy.wide");
  state.overlays = [];
  startDrag("chat", { x: 5, y: 5 });
  assert.deepEqual(state.overlays, [], "before the window was measured");
});
test("with a layout that isn't this one, nothing happens and nothing breaks", () => {
  start();
  begin({ id: "root", type: "column", children: [] });
  for (const does of [
    focus,
    crowd,
    nextLayout,
    openArranger,
    () => putAway(["chat"]),
    () => bring("files"),
    () => open("focus"),
    () => startDrag("chat", { x: 1, y: 1 }),
  ])
    does();
  new Rail().render();
  assert.deepEqual([state.ran, state.overlays, untouched()], [[], [], true]);
  assert.ok(find(own(), "islands"));
});
const go = async text => {
  rearrange(from(text), true);
  await herdr();
  assert.equal(now(), text);
};
test("what an older version hid by itself shows again", async () => {
  start();
  begin(own(), ["updates-island"]);
  assert.ok(find(state.layout, "updates-island").hidden);
  crowd();
  await herdr();
  assert.ok(!find(state.layout, "updates-island").hidden);
  crowd();
  assert.deepEqual(state.ran, [], "and that's all it does");
});
test("an island comes into sight wherever it was", async () => {
  for (const [lay, id, want] of [
    ["chat | (files*+summary)", "summary", "chat | files+summary*"],
    ["chat | (files)", "summary", "summary / chat | (files)"],
    ["(files) | chat", "summary", "summary / (files) | chat"],
    ["(files*+chat) | summary", "chat", "files+chat* | summary"],
  ]) {
    start();
    await go(lay);
    bring(id);
    await herdr();
    assert.ok(!foldsOf(state.layout)[id], `${id} in ${lay}: ${now()}`);
    if (want) assert.equal(now(), want);
  }
});
test("put away in a column that the focus hides, it still comes back into sight", async () => {
  start();
  await go("chat | summary / files");
  putAway(["summary"]);
  await herdr();
  focus();
  await herdr();
  assert.equal(now(), "chat | (files)");
  bring("summary");
  await herdr();
  assert.equal(now(), "chat | summary / (files)");
});
test("something always shows, and the focus is always on the chat", async () => {
  start();
  focus();
  await herdr();
  putAway(["chat"]);
  await herdr();
  assert.equal(now(), "summary | files", "the last one in sight is put away: the others come");
  open("focus");
  await herdr();
  assert.equal(now(), "summary | files", "without a chat there is nothing to focus on");
  await go("files*+chat | summary");
  focus();
  await herdr();
  assert.equal(now(), "files+chat* | (summary)");
});
test("two things at once: the second builds on the first, and only the newest cards stay", async () => {
  start({ motion: "all" });
  putAway(["summary"]);
  putAway(["files"]);
  await herdr();
  assert.equal(now(), "chat");
  assert.equal(state.closed, "o1", "the newer cards take the place of the older ones");
  assert.deepEqual([...new Set(state.overlays.map(o => o.key))], [undefined], "under a key, Herdr would remember where somebody dragged them");
});
test("somebody else wrote the layout in between: what they changed stays", async () => {
  start();
  const file = "/app/layouts/BranchCanopy.json",
    theirs = own();
  find(theirs, "strip").size = { px: 77 };
  state.files[file] = JSON.stringify(theirs);
  putAway(["summary"]);
  await herdr();
  assert.deepEqual([now(), find(state.layout, "strip").size], ["chat | files", { px: 77 }]);
});
/** The window gets this wide, and its columns make room or come back. */
const wide = async px => {
  if (px) state.shared.set("canopy.wide", px);
  for (let i = 0; i < 6; i++) {
    crowd();
    await herdr();
  }
  return now();
};
test("in a narrow window the one that you asked for stays, the others make room, and all of it comes back", async () => {
  start();
  const before = arrangement();
  assert.equal(await wide(740), "summary / chat | (files)");
  bring("files");
  await herdr();
  assert.equal(await wide(), "(summary) / (chat) | files");
  bring("chat");
  await herdr();
  assert.equal(await wide(), "(summary) / chat | (files)");
  assert.equal(await wide(1440), "summary / chat | files");
  assert.deepEqual(arrangement().columns[0].places[0].size, before.columns[0].places[0].size, "as high as before");
  assert.equal(await wide(740), "summary / chat | (files)", "what you asked for back then is over");
});
test("in a narrow window the focus still leaves only the chat", async () => {
  start();
  await wide(740);
  assert.ok(!anyFolded(), "there is nothing that a click could bring back");
  focus();
  await herdr();
  assert.equal(await wide(), "(summary) / chat | (files)");
  assert.ok(anyFolded());
  assert.equal(await wide(1440), "(summary) / chat | (files)", "you wanted that");
  focus();
  await herdr();
  assert.equal(now(), "summary / chat | files");
});
test("at every width it gets quiet, and something shows", async () => {
  for (const lay of ["summary / chat | files", "chat | files | plan | summary", "files | plan | chat", "chat | summary / files | plan"]) {
    start();
    rearrange(from(lay), true);
    await herdr();
    for (let px = 400; px < 2000; px += 97) {
      await wide(px);
      const name = arrangement().columns[0].id;
      await wide();
      assert.equal(arrangement().columns[0].id, name, `${lay} at ${px}`);
      assert.match(now(), /(^| )\w/);
    }
    assert.equal(await wide(2400), lay);
  }
});
test("if the layout can't be written, a narrow window tries it once, not forever", async () => {
  start({ wide: 740 });
  state.files["/app/layouts/BranchCanopy.json"] = "{";
  for (let i = 0; i < 10; i++) {
    crowd();
    await new Promise(done => setTimeout(done));
  }
  const errors = state.shared.get("canopy.errors");
  assert.deepEqual(errors.map(e => [e.title, e.n ?? e.count ?? 1]), [["Couldn't move the islands", 1]]); // prettier-ignore
});
test("a layout for a larger window fits into this one", async () => {
  start();
  const arr = { columns: [["chat", 99999], ["files", 1]].map(([id, px]) => ({ size: { px }, places: [{ size: { px: 99999 }, islands: [id] }] })) }; // prettier-ignore
  assert.ok(save("Huge", arr));
  rearrange({ ...saved()[0].arr });
  await herdr();
  assert.ok(arrangementOf(state.layout).columns.every(c => c.size.weight && c.places.every(p => p.size.weight)));
});
test("names can be read, and none is written over", () => {
  start();
  const one = READY[1].arr;
  for (const name of ["Mine", "Mine", "Standard", "a\nb\u0000\u202Egpj.exe", "\u200b", "\ud800", "x".repeat(39) + "🦦🦦"]) save(name, one);
  assert.deepEqual(saved().map(s => s.name), ["Mine", "Mine 2", "Standard 2", "a b gpj.exe", `${"x".repeat(39)}🦦`]); // prettier-ignore
  while (save("Mine", one));
  assert.equal(saved().length, 30);
  assert.match(JSON.stringify(state.told), /Forget one first/);
  assert.equal(saved()[0].name, "Mine", "the first is still there");
  for (const odd of [{}, [null], [{ name: "x" }], "x"]) {
    state.shared.set("canopy.layouts", odd);
    assert.deepEqual(saved(), []);
  }
});
test("the key for the next layout gets past two that look the same, and leaves out what is turned off", async () => {
  start({ plan_board: false });
  save("My build", READY[2].arr);
  save("Only files", from("files"));
  const seen = [];
  for (let i = 0; i < 7; i++) {
    nextLayout();
    await herdr();
    seen.push(now());
  }
  assert.deepEqual(seen, ["chat", "chat | files", "files | summary / chat", "chat | files", "files", "summary / chat | files", "chat"]);
});
test("undo goes back step by step, whatever it was, and stops at the first", async () => {
  start();
  const seen = [now()];
  for (const does of [() => putAway(["summary"]), () => turn({ col: 1 }), () => bring("summary"), () => nextLayout()]) {
    does();
    await herdr();
    seen.push(now());
  }
  focus(); // only for a while: nothing to undo
  await herdr();
  focus();
  await herdr();
  assert.ok(
    seen.every((s, i) => s !== seen[i - 1]),
    seen.join("   "),
  );
  for (const want of seen.reverse().slice(1)) {
    assert.ok(undoable());
    undo();
    await herdr();
    assert.equal(now(), want);
  }
  assert.ok(!undoable());
  undo();
  await herdr();
  assert.ok(untouched());
});
test("the handle opens once the mouse rests on it, and two quick drags are no double click", async () => {
  const { grip, holds } = await import("../mod/grip.js"),
    { theme } = await import("../mod/theme.js");
  start();
  const self = {},
    html = () => grip(self, "summary", theme()).html();
  assert.doesNotMatch(html(), /Arrange all islands/);
  self.grip.over = true;
  assert.match(html(), /Arrange all islands[^]*Put Summary away/);
  assert.doesNotMatch(html(), /Undo/);
  putAway(["files"]);
  await herdr();
  assert.match(html(), /Undo the last change/);
  const got = {},
    el = {
      on_mouse_down: (_b, fn) => ((got.down = fn), el),
      on_window_mouse_up: (_b, fn) => ((got.up = fn), el),
      on_window_mouse_move: fn => ((got.move = fn), el),
      when: (yes, fn) => (yes ? fn(el) : el),
    },
    press = click_count => got.down({ click_count, position: { x: 1, y: 1 } }, { ...cx, stop_propagation() {} });
  state.overlays = [];
  holds(self.grip, "summary", el);
  self.grip.dragged = Date.now() - 300;
  press(2);
  assert.deepEqual([state.overlays, self.grip.held.id], [[], "summary"]);
  self.grip.dragged = 0;
  press(2);
  assert.equal(state.overlays[0].props.mode, "edit");
  assert.ok(state.overlays[0].modal, "a click beside it doesn't close it");
  state.overlays = [];
  state.shared.delete("canopy.cards");
  press(1);
  holds(self.grip, "summary", el);
  got.move({ position: { x: 90, y: 90 }, pressed_button: "left" }, cx);
  assert.equal(state.overlays[0].props.mode, "drag");
  got.up({ position: { x: 700, y: 400 }, modifiers: { shift: true } }, cx);
  const { when, ...where } = state.shared.get("canopy.released");
  assert.ok(when >= state.overlays[0].props.at, "the cards hear that you let go");
  assert.deepEqual(where, { x: 700, y: 400, shift: true }, "and where");
  state.overlays = [];
  state.shared.delete("canopy.released");
  self.grip.dragged = 0;
  press(1);
  got.up({ position: { x: 700, y: 400 } }, cx);
  assert.deepEqual(
    [state.overlays[0]?.props.grab.x, state.overlays[0]?.props.hand.x, state.shared.get("canopy.released")?.x],
    [1, 700, 700],
    "a flick, before it follows the mouse",
  );
  state.overlays = [];
  press(1);
  const lit = () => grip(self, "summary", theme()).html().includes(`height:4px;border-radius:2px;background:${theme().accent}`);
  let drawn = 0;
  assert.ok(lit(), "it is lit as long as you hold it");
  got.up({ position: { x: 2, y: 2 } }, { ...cx, notify: () => drawn++ });
  assert.deepEqual([lit(), drawn], [false, 1]);
  assert.deepEqual([state.overlays, self.grip.held], [[], null], "a click takes nothing along");
});
test("what a line says goes with it, also when it never hears that it was let go", async () => {
  const { grip } = await import("../mod/grip.js"),
    { theme } = await import("../mod/theme.js"),
    html = () => grip({}, "files", theme()).html();
  start();
  const on = { ...cx, stop_propagation() {} },
    drag = new Drag([{ col: 1 }]);
  drag.start({ position: { x: 0, y: 0 } }, on);
  drag.move({ position: { x: 700, y: 0 }, pressed_button: "left" }, on);
  assert.match(html(), /Let go to put Files away/);
  nextLayout();
  await herdr();
  assert.doesNotMatch(html(), /Let go/);
});
test("what waits for room can be damaged, too", async () => {
  for (const bad of [5, {}, "files", null]) {
    start();
    state.shared.set("canopy.crowd", bad);
    putAway(["summary"]);
    await herdr();
    focus();
    await herdr();
    assert.equal(now(), "chat | (files)", JSON.stringify(bad));
    state.shared.set("canopy.crowd", bad);
    putAway(["files"]);
    await herdr();
    assert.equal(now(), "chat");
  }
});
test("what was kept can be damaged: then there is less to undo, and everything else goes on", async () => {
  const { undo, undoable, step } = await import("../mod/islands.js");
  for (const bad of [5, {}, "x", [null], [{}], [{ columns: [{ places: 3 }] }], [{ columns: [{ places: [{ islands: ["nobody"] }] }] }]]) {
    begin();
    state.shared = new Map([["canopy.steps", bad], ["canopy.going", { n: 1e9, at: Date.now(), arr: bad }]]); // prettier-ignore
    assert.equal(lies(arrangement()), "summary / chat | files");
    assert.equal(undoable(), false);
    undo();
    await herdr();
    assert.ok(untouched(), JSON.stringify(bad));
    state.shared.set("canopy.steps", bad);
    step(arrangement());
    assert.ok(undoable());
  }
  begin();
  state.shared = new Map([
    ["canopy.steps", [{ columns: [{ places: [{ islands: ["chat"], hidden: true }] }, { places: [{ islands: ["chat"] }, { islands: ["files"] }] }] }]],
  ]);
  undo();
  await herdr();
  assert.equal(lies(arrangement()), "(chat) | files", "each is there once, and what was hidden is again");
});
test("undo passes over what came to nothing, and never hides what only waited for room", async () => {
  start({ wide: 740 });
  await wide();
  turn({ col: 0, row: 1 });
  await herdr();
  assert.equal(now(), "chat / summary | (files)");
  await wide(1440);
  undo();
  await herdr();
  assert.equal(await wide(), "summary / chat | files");
  state.shared.set("canopy.steps", [arrangement(), arrangement()]);
  undo();
  await herdr();
  assert.ok(untouched() && !undoable());
});
test("while a worktree is being made, nothing moves and there is nothing to undo", async () => {
  start();
  state.shared.set("canopy.job", { state: "running" });
  for (const does of [() => putAway(["summary"]), () => turn({ col: 1 }), nextLayout]) does();
  await herdr();
  assert.deepEqual([now(), undoable()], ["summary / chat | files", false]);
});
