// Run: node --test tests/*.mjs. The cards that go from one arrangement of the islands to another.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
import { arrangementOf, barOf, treeWith, visible } from "../mod/arrange.js";
import { begin, from, herdr, lies, own, untouched } from "./islands.mjs";
const { Arranger } = await import("../mod/arranger.js"),
  { READY, arrangement, keep, save, saved, undo, undoable } = await import("../mod/islands.js");

state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
/** Opens it, with a clock of its own: `wait` goes on until nothing is left to do. */
function opened(props, config = {}, { wide = 1440, high = 820, lay } = {}) {
  begin();
  if (lay) begin(treeWith(own(), from(lay)));
  state.zoom = 1;
  state.shared = new Map([["canopy.wide", wide], ["canopy.high", high], ["canopy.config", { repos: [], motion: "all", ...config }]]); // prettier-ignore
  state.props = { part: "arranger", overlay: "o1", ...props };
  const view = new Arranger(),
    todo = [],
    clock = { ...cx, stop_propagation() {}, notify() {}, spawn: fn => fn(clock), timer: { every() {}, after: (ms, fn) => todo.push([ms, fn]) } };
  let gone = false;
  const close = view.close.bind(view);
  view.close = () => {
    close();
    gone = true;
  };
  view.init(null, clock);
  const step = () => todo.shift()?.[1](clock);
  step();
  return {
    view,
    clock,
    took: 0,
    get gone() {
      return gone;
    },
    now: () => lies(view.now),
    html: () => view.render(cx).html(),
    move: (x, y, pressed_button = "left", shift = false) =>
      view.move({ local_position: { x, y }, position: { x, y }, pressed_button, modifiers: { shift } }, clock),
    /** The mouse stays where it is for a moment. */
    rest() {
      for (const [, fn] of todo.splice(0)) fn(clock);
    },
    key: (key, keystroke = key) => view.key({ key, keystroke }, clock),
    async wait() {
      const real = Date.now,
        began = real();
      let ahead = 0;
      Date.now = () => began + ahead;
      try {
        for (let i = 0; i < 300 && todo.length && !gone; i++) {
          await herdr();
          ahead += 40;
          this.took = ahead;
          step();
        }
      } finally {
        Date.now = real;
      }
    },
  };
}
const shows = () => lies(arrangement());

test("the others lie around the island on the mouse, and it lands where it is when it is let go", async () => {
  const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
  assert.match(o.html(), /Hold Shift to share a place/);
  for (const [x, y, want] of [
    [300, 90, "summary / chat | files"],
    [1100, 160, "chat | summary / files"],
    [1100, 700, "chat | files / summary"],
    [1420, 500, "chat | files | summary"],
    [300, 90, "summary / chat | files"],
    [1420, 500, "chat | files | summary"],
  ]) {
    o.move(x, y);
    assert.equal(o.now(), want, `${x}, ${y}`);
  }
  assert.ok(untouched(), "nothing is written on the way");
  o.move(1420, 500, null);
  await o.wait();
  assert.deepEqual([o.gone, shows(), undoable()], [true, "chat | files | summary", true]);
  undo();
  await herdr();
  assert.equal(shows(), "summary / chat | files");
});
test("taken up at its top, it stays where it is until the mouse has gone some way", () => {
  for (const [id, x, y] of [
    ["chat", 290, 400],
    ["files", 1008, 70],
    ["summary", 290, 70],
  ]) {
    // prettier-ignore
    const o = opened({ mode: "drag", id, grab: { x, y } });
    for (const [dx, dy] of [
      [0, 0],
      [10, 6],
      [-20, 10],
      [5, 25],
    ]) {
      // prettier-ignore
      o.move(x + dx, y + dy);
      assert.equal(o.now(), "summary / chat | files", `${id} ${dx} ${dy}`);
    }
  }
});
test("with Shift it shares a place, and without it again it doesn't", async () => {
  const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
  o.move(1100, 500, "left", true);
  assert.equal(o.now(), "chat | files+summary*");
  assert.match(o.html(), /Let go to share this place/);
  o.move(1100, 700);
  assert.equal(o.now(), "chat | files / summary");
  o.move(1100, 500, "left", true);
  o.move(1100, 500, null);
  await o.wait();
  assert.equal(shows(), "chat | files+summary*");
});
test("let go where it was, or with Escape, nothing is written", async () => {
  for (const end of [o => o.move(300, 90, null), o => (o.move(1100, 100), o.key("escape"))]) {
    const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
    end(o);
    assert.ok(untouched());
    await o.wait();
    assert.deepEqual([o.gone, shows(), undoable()], [true, "summary / chat | files", false]);
  }
});
test("there is no place for it where the others would get too small, and it says so when there is none at all", () => {
  let o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } }, {}, { wide: 820 });
  o.move(800, 400);
  assert.match(o.now(), /^chat \| (summary \/ files|files \/ summary)$/, "three columns don't fit");
  o = opened({ mode: "drag", id: "files", grab: { x: 290, y: 70 } }, {}, { wide: 760, high: 250, lay: "chat | files" });
  o.move(200, 150);
  assert.match(o.html(), /There is no room for it anywhere else/);
});
test("an island comes out of the bar, and goes onto it", async () => {
  let o = opened({ mode: "drag", id: "files", grab: { x: 1420, y: 100 } }, {}, { lay: "summary / chat" });
  assert.match(o.html(), /Let go to leave it as it was/);
  o.move(1200, 400);
  assert.equal(o.now(), "summary / chat | files");
  o.move(1200, 400, null);
  await o.wait();
  assert.equal(shows(), "summary / chat | files");
  o = opened({ mode: "drag", id: "summary", grab: { x: 700, y: 70 } }, {}, { lay: "summary / chat" });
  o.move(1425, 300);
  assert.equal(o.now(), "chat");
  assert.match(o.html(), /Let go to put Summary away/);
  o.move(1425, 300, null);
  await o.wait();
  assert.equal(shows(), "chat");
});
test("it goes away only when Herdr shows the new places, or when that takes too long", async () => {
  const o = opened({ mode: "glide", to: READY[3].arr, n: 2 });
  assert.match(o.html(), /opacity:1/);
  keep(READY[3].arr);
  await o.wait();
  assert.deepEqual([o.gone, shows(), o.took < 1000], [true, "files | summary / chat", true]);
  const late = opened({ mode: "glide", to: READY[3].arr, n: 2 });
  await late.wait();
  assert.ok(late.gone && late.took > 2900, "nobody is left in front of cards");
});
test("if the file can't be written, the cards go back at once, and it says so", async () => {
  for (const broken of [undefined, "{", JSON.stringify({ id: "root", children: [] })]) {
    const o = opened({ mode: "edit" });
    o.key("4");
    state.files["/app/layouts/BranchCanopy.json"] = broken;
    o.key("enter");
    await new Promise(done => setTimeout(done, 5));
    o.rest();
    assert.equal(o.now(), "summary / chat | files");
    assert.match(JSON.stringify(state.shared.get("canopy.errors")), /Couldn't move the islands/);
    assert.equal(state.files["/app/layouts/BranchCanopy.json"], broken, "nothing is written over");
  }
});
test("all of them can be arranged by keyboard", async () => {
  const o = opened({ mode: "edit" });
  o.key("right");
  assert.equal(o.now(), "summary / chat | files", "nothing is chosen");
  o.view.picked = "summary";
  o.key("right");
  assert.equal(o.now(), "chat | summary | files");
  o.key("delete");
  assert.equal(o.now(), "chat | files");
  o.key("4");
  assert.equal(o.now(), "files | summary / chat");
  o.key("9");
  assert.equal(o.now(), "files | summary / chat", "there is no ninth");
  o.key("enter");
  await o.wait();
  assert.deepEqual([o.gone, shows()], [true, "files | summary / chat"]);
});
test("adding, putting away, saving and going back are a click each", async () => {
  const o = opened({ mode: "edit" });
  click(o.view, "island-plan");
  assert.equal(o.now(), "summary / chat | files | plan");
  click(o.view, "card-away-summary");
  assert.equal(o.now(), "chat | files | plan");
  click(o.view, "island-files");
  assert.equal(o.now(), "chat | plan");
  for (const want of ["chat | files | plan", "summary / chat | files | plan"]) {
    click(o.view, "arrange-undo");
    assert.equal(o.now(), want);
  }
  click(o.view, "card-away-summary");
  save("Three", o.view.now);
  assert.match(o.html(), /Three/);
  click(o.view, "layout-0");
  assert.equal(o.now(), "summary / chat | files");
  click(o.view, `layout-${READY.length}`);
  assert.equal(o.now(), "chat | files | plan");
  o.view.over = "Three"; // its buttons show under the mouse
  click(o.view, `forget-${READY.length}`);
  assert.deepEqual(saved(), []);
  click(o.view, "layout-back");
  assert.deepEqual(saved().map(s => s.name), ["Three"]); // prettier-ignore
  click(o.view, "layout-2");
  click(o.view, "arrange-cancel", o.clock);
  await o.wait();
  assert.deepEqual([o.gone, shows(), undoable()], [true, "summary / chat | files", false]);
});
test("of two that share a place you take the one that you see, and a name brings the other one to the front", () => {
  const o = opened({ mode: "edit" }, {}, { lay: "chat | files*+summary" });
  state.clicks = new Map();
  o.view.render(cx);
  assert.ok(state.clicks.has("card-away-files") && !state.clicks.has("card-away-summary"), "nothing of the one behind can be used");
  o.view.front("summary");
  assert.equal(o.now(), "chat | files+summary*");
  o.view.lift("summary", 1100, 90);
  o.move(290, 700);
  assert.equal(o.now(), "chat / summary | files");
  o.move(290, 700, null);
  o.key("z", "ctrl-z");
  assert.equal(o.now(), "chat | files+summary*");
});
test("dragged below the cards, an island is put away", () => {
  const o = opened({ mode: "edit" });
  o.view.lift("summary", 290, 90);
  o.move(290, 810);
  assert.match(o.html(), /Let go to put Summary away/);
  o.move(290, 810, null);
  assert.equal(o.now(), "chat | files");
  o.view.toggle("summary");
  assert.equal(o.now(), "summary / chat | files", "and comes back to its place");
});
test("Tab goes from the view to its buttons: what keeps the keyboard there comes before the first and after the last", () => {
  const ids = opened({ mode: "edit" }).view.render(cx).ids(),
    at = id => ids.indexOf(id);
  assert.ok(at("keys-before") >= 0 && at("keys-before") < at("card-away-files") && at("card-away-files") < at("island-files"));
  assert.equal(ids.at(-1), "keys-behind");
});
test("the cards show what is in the islands", () => {
  const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
  state.spaces = [{ id: "a", name: "a", folder: "/w/a", active: true, tabs: [{ id: "t", name: "Claude", active: true }] }];
  state.panes = [{ tab: "t", terminal: "t1" }];
  state.rows = { total: 2, rows: ["Shall I add it?", "", ...Array(40).fill(" ")].map(text => ({ cells: [...text].map(text => ({ text })) })) };
  const again = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
  assert.match(again.html(), /Shall I add it\?/);
  assert.deepEqual(again.view.copies.chat.said, ["Shall I add it?"]);
  assert.match(o.html(), /Source Control/);
  state.spaces = state.panes = [];
  state.rows = null;
});
test("without the plan board, no layout brings it", () => {
  const o = opened({ mode: "edit" }, { plan_board: false });
  state.clicks = new Map();
  o.html();
  assert.ok(state.clicks.has("island-files") && !state.clicks.has("island-plan"));
  o.key("2");
  assert.equal(o.now(), "chat");
});
test("a layout goes into a file, and comes out of one only if it is one", async () => {
  const o = opened({ mode: "edit" }),
    later = () => new Promise(done => setTimeout(done, 5));
  state.folder = "/home/me";
  o.view.share({ name: "../My / one", arr: READY[1].arr }, o.clock);
  await later();
  o.view.share({ name: "../My / one", arr: READY[1].arr }, o.clock);
  await later();
  assert.deepEqual(Object.keys(state.files).slice(1), ["/home/me/My  one.canopy-layout.json", "/home/me/My  one 2.canopy-layout.json"]);
  const text = Object.values(state.files)[1];
  state.picked = ["/x/a.json"];
  for (const [file, want] of [
    [text, "chat | plan"],
    ["{}", "summary / chat | files"],
    ["nonsense", "summary / chat | files"],
  ]) {
    const o = opened({ mode: "edit" });
    state.files["/x/a.json"] = file;
    o.view.take(o.clock);
    await later();
    assert.equal(o.now(), want);
    assert.deepEqual(saved(), [], "looking at one keeps nothing");
  }
  state.picked = null;
});
test("who wants less movement gets the change at once", async () => {
  const o = opened({ mode: "edit" }, { motion: "less" });
  o.key("3");
  o.key("enter");
  await o.wait();
  assert.equal(shows(), "chat | files");
  assert.equal(lies(arrangementOf(own())), "summary / chat | files");
});
test("a key on a button is the button's", async () => {
  const o = opened({ mode: "edit" });
  o.view.picked = "summary";
  state.rest = false;
  for (const key of ["enter", "delete", "right", "4"]) o.key(key);
  assert.deepEqual([o.now(), o.view.landing], ["summary / chat | files", undefined]);
  state.rest = true;
  o.key("delete");
  assert.deepEqual([o.now(), o.view.picked], ["chat | files", null]);
});
test("a layout gets its name in the view, and the keys are the view's again", async () => {
  const o = opened({ mode: "edit" });
  o.key("3");
  click(o.view, "layout-save", o.clock);
  o.view.naming.value = () => "Mine";
  o.key("4");
  assert.equal(o.now(), "chat | files", "the keys write the name");
  o.key("enter");
  assert.deepEqual([saved().map(s => s.name), o.view.naming], [["Mine"], null]);
  o.key("4");
  assert.equal(o.now(), "files | summary / chat");
});
test("let go before the cards were there, it lands where the mouse was let go", async () => {
  const o = opened({ mode: "drag", id: "summary", grab: { x: 1100, y: 700 }, at: 1000 });
  state.shared.set("canopy.released", { when: 999, x: 1100, y: 700, shift: false });
  o.rest();
  assert.ok(o.view.held, "that was the one before");
  const late = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 }, at: 1000 });
  state.shared.set("canopy.released", { when: 1001, x: 1100, y: 700, shift: false }); // the cards never saw the mouse move
  late.rest();
  assert.equal(late.view.held, null);
  await late.wait();
  assert.equal(shows(), "chat | files / summary");
  const quick = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 }, hand: { x: 1100, y: 700 }, at: 1000 });
  assert.equal(quick.now(), "chat | files / summary", "already there when the cards come");
});
test("nothing on a card is alive: no click, no key, no field", async () => {
  const { Copy } = await import("../mod/copies.js"),
    { InputState } = state.base,
    made = [],
    make = InputState.new;
  state.spaces = [{ id: "a", name: "a", folder: "/w/a", active: true, tabs: [] }];
  state.exec = () => assert.fail("nothing is run");
  InputState.new = (...given) => (made.push(given), make(...given));
  try {
    for (const id of ["files", "summary", "plan", "chat"]) {
      opened({ mode: "edit" });
      for (const [key, value] of Object.entries({
        "canopy.tab": "files",
        "canopy.config": { repos: ["/shop"] },
        "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", worktrees: [{ path: "/w/a", branch: "a", tickets: ["#1"], dirty: 1 }] }] },
        "canopy.git": { root: "/w/a", repo: true, files: [{ path: "a.js", status: "M" }], all: [] },
      }))
        state.shared.set(key, value);
      const before = new Map(state.shared),
        view = new Copy();
      view.init({ id }, { ...cx, spawn() {} });
      made.length = 0;
      state.clicks = new Map();
      assert.ok(view.render(cx).html().length > 200, id);
      assert.deepEqual([[...state.clicks.keys()], made], [[], []], id);
      assert.deepEqual(state.shared, before, id);
    }
  } finally {
    InputState.new = make;
    state.exec = null;
    state.spaces = [];
  }
  const again = state.base.InputState.new({ value: "x" });
  assert.equal(again.value(), "x", "and everywhere else all is as it was");
});
test("Escape puts back the island on the mouse, and not what you did before", () => {
  const o = opened({ mode: "edit" });
  o.view.toggle("plan");
  const lay = o.now();
  o.view.lift("summary", 290, 90);
  o.move(290, 700);
  assert.notEqual(o.now(), lay);
  o.key("escape");
  assert.deepEqual([o.now(), o.view.held, o.view.landing], [lay, null, undefined]);
  o.move(290, 700, null);
  assert.equal(o.now(), lay);
});
test("one that waits for room, or that the focus hides, can be dragged out", async () => {
  for (const [lay, wide] of [
    ["summary / chat | (files)", 760],
    ["chat | (files)", 1000],
    ["(files*+summary) | chat", 1200],
    ["chat | (files)", 420],
  ]) {
    // prettier-ignore
    const o = opened({ mode: "drag", id: "files", grab: { x: wide - 20, y: 100 } }, {}, { lay, wide });
    o.move(wide / 2, 400);
    o.html();
    assert.ok(visible(o.view.now, "files"), `${lay} at ${wide}: ${o.now()}`);
    o.move(wide / 2, 400, null);
    await o.wait();
    assert.ok(visible(arrangement(), "files"), `${lay} at ${wide}: ${shows()}`);
  }
});
test("the last island can't be put away, and it doesn't say so", () => {
  const o = opened({ mode: "edit" }, {}, { lay: "chat" });
  o.view.lift("chat", 500, 90);
  o.move(500, 810);
  assert.match(o.html(), /Let go to leave it as it was/);
});
test("when Herdr stops a drawing halfway, what was read for it is soon forgotten, and a name can still be written", async () => {
  const { drawing, kept } = await import("../mod/kept.js"),
    { quietly } = await import("../mod/keys.js"),
    { now } = Date;
  state.shared = new Map([["canopy.tab", "files"]]);
  drawing(() => {
    assert.equal(kept.tab.get(), "files");
    state.shared.set("canopy.tab", "search"); // by another part
    assert.equal(kept.tab.get(), "files");
    Date.now = () => now() + 200;
    assert.equal(kept.tab.get(), "search");
    Date.now = now;
  });
  const o = opened({ mode: "edit" });
  await o.wait();
  state.clicks = new Map();
  o.view.render(cx);
  const save = state.clicks.get("layout-save");
  quietly(() => save({}, o.clock));
  o.view.naming.set_value("Mine");
  assert.ok(state.writes === o.view.naming);
  state.writes = null;
});
test("when Herdr stops a drawing halfway, the view still answers, and what took too long isn't drawn again", async () => {
  const { aloud, isQuiet, quietly } = await import("../mod/keys.js"),
    { Copy } = await import("../mod/copies.js"),
    o = opened({ mode: "edit" });
  quietly(() => {
    // as it is left when nothing after it runs
    state.clicks = new Map();
    o.view.render(cx);
    assert.ok(state.clicks.has("arrange-done") && state.clicks.has("arrange-cancel"), [...state.clicks.keys()].join());
    assert.equal(isQuiet(), false);
  });
  aloud();
  const picture = new Copy();
  picture.init({ id: "summary" }, { ...cx, spawn() {} });
  assert.ok(picture.render(cx).html().length > 200);
  picture.trying = true;
  assert.ok(picture.render(cx).html().length < 60);
});
test("a file on a card: only as much of it as can be seen, and nothing that isn't text", async () => {
  const { Copy } = await import("../mod/copies.js"),
    read = async text => {
      opened({ mode: "edit" });
      state.spaces = [{ id: "a", name: "a", folder: "/w/a", active: true, tabs: [] }];
      state.shared.set("canopy.git", { root: "/w/a", repo: true, files: [], all: [] });
      state.shared.set("canopy.open", { "/w/a": { path: "a.js", mode: "file", at: 1 } });
      state.files["/w/a/a.js"] = text;
      const view = new Copy();
      view.init({ id: "files" }, { ...cx, spawn() {} });
      await view.read({ ...cx, notify() {}, spawn() {}, timer: { every() {}, after() {} } });
      return view.lines;
    };
  assert.deepEqual(
    (await read(`${"x".repeat(5000)}\n`.repeat(200))).map(line => line.length),
    Array(64).fill(300),
  );
  assert.equal(await read("PNG\0\0"), undefined);
  state.spaces = [];
});
test("Escape goes back one step at a time, and a second one is not for the chat", async () => {
  const o = opened({ mode: "edit" }),
    escape = () => {
      state.actions = new Map();
      o.view.render(cx);
      state.actions.get("overlay.close")({}, o.clock);
    },
    was = o.now();
  await o.wait();
  state.closed = null;
  o.view.lift("summary", 290, 70);
  o.move(1420, 500);
  assert.notEqual(o.now(), was);
  escape();
  assert.deepEqual([o.now(), o.view.held, o.view.landing], [was, null, undefined]);
  o.view.naming = { release() {}, value: () => "", focus() {} };
  escape();
  assert.deepEqual([o.view.naming, o.view.landing], [null, undefined]);
  escape();
  assert.ok(o.view.landing);
  escape(); // while the cards go back
  assert.equal(state.closed, null, "it has the keyboard until they are there");
  await o.wait();
  assert.equal(state.closed, "o1");
});
test("the keyboard goes back to the field that you were writing in, not to the chat", async () => {
  const { Explorer } = await import("../mod/explorer.js"),
    { Viewer } = await import("../mod/viewer.js"),
    { Copy } = await import("../mod/copies.js"),
    { putAway, startDrag, openArranger } = await import("../mod/islands.js");
  opened({ mode: "edit" });
  state.spaces = [{ id: "a", name: "a", folder: "/w/a", active: true, tabs: [] }];
  const looks = [],
    some = { ...cx, notify() {}, spawn() {}, timer: { after() {}, every: (ms, fn) => ms === 40 && looks.push(fn) } },
    look = () => looks.forEach(fn => fn(some)),
    [explorer, viewer] = [new Explorer(), new Viewer()],
    kept = name => state.shared.get(`canopy.${name}`);
  state.shared.set("canopy.writing", "editor");
  explorer.init(null, some);
  assert.equal(looks.length, 1, "each island listens for its own fields");
  viewer.init(null, some);
  assert.equal(looks.length, 3, "and the viewer follows its cursor, too");
  assert.equal(kept("writing"), null, "that was before a restart");
  viewer.editor.open("let a;", "js", "js", false, some);
  /** The cards that were opened last, and what Herdr does when they take the keyboard. */
  const cards = () => {
    const view = new Arranger();
    state.props = { overlay: `o${state.overlays.length}`, ...state.overlays.at(-1).props };
    view.init(null, { ...some, focus_handle: () => ({ focus: () => state.writes?.blur(), is_focused: () => false }) });
    return view;
  };
  for (const [name, field] of Object.entries({
    editor: viewer.editor.code,
    message: explorer.source.message,
    search: explorer.search.input,
    filtering: explorer.filter,
  })) {
    for (const open of [() => startDrag("summary", { x: 290, y: 70 }), openArranger]) {
      begin();
      state.shared.delete("canopy.going");
      field.focus();
      assert.equal(kept("writing"), name);
      new Copy().init({ id: "files" }, some); // the picture of the same fields
      assert.equal(kept("writing"), name, "a picture doesn't write");
      open();
      const view = cards();
      assert.deepEqual([state.writes, kept("writing")], [null, null], name);
      state.ran = [];
      view.close();
      look();
      assert.ok(state.writes === field, name);
      assert.deepEqual(
        state.ran.filter(([command]) => command === "pane.focus"),
        [],
      );
      field.blur(); // Herdr gives it to the chat after that
      look();
      assert.ok(state.writes === field, name);
    }
  }
  explorer.filter.focus();
  begin();
  startDrag("summary", { x: 290, y: 70 });
  cards();
  const going = state.shared.get("canopy.cards");
  putAway(["files"]); // something else moves before those cards are gone
  assert.deepEqual([state.closed, state.overlays.at(-1).props.field], [going.id, null]);
  look();
  assert.ok(state.writes === explorer.filter, "the cards that only glide don't keep it");
  explorer.filter.blur();
  explorer.search.input.focus();
  look();
  assert.ok(state.writes === explorer.search.input, "you write somewhere else by now");
  state.writes.blur();
  look();
  assert.equal(state.writes, null, "and then nobody asks anymore");
  const { now } = Date;
  Date.now = () => now() + 1000;
  look();
  Date.now = now;
  assert.equal(state.writes, null, "later it is yours to take anywhere");
  state.spaces = [];
});
test("the view to arrange in is open once, and cards from before a crash are nobody's", async () => {
  const { openArranger, startDrag, stillThere } = await import("../mod/islands.js");
  opened({ mode: "edit" });
  openArranger();
  const { id } = state.shared.get("canopy.cards");
  openArranger();
  startDrag("summary", { x: 290, y: 70 });
  assert.equal(state.overlays.length, 1);
  const { now } = Date;
  Date.now = () => now() + 4000;
  stillThere(id);
  Date.now = () => now() + 8000;
  openArranger();
  assert.equal(state.overlays.length, 1, "it said that it is still there");
  stillThere(id, false);
  state.closed = null;
  for (const cards of [5, {}, { id: 3, at: now() }, { id: "o1", at: now() + 1e9 }, { id: "o1", at: now() }]) {
    state.shared.set("canopy.cards", cards);
    openArranger();
  }
  Date.now = now;
  assert.deepEqual([state.overlays.length, state.closed], [6, null]);
});
test("the keyboard goes back to the chat, but doesn't take you back to another worktree", async () => {
  for (const [later, want] of [
    ["t1", 1],
    ["t2", 0],
  ]) {
    // prettier-ignore
    state.focused = { terminal: "t1" };
    const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
    state.focused = { terminal: later };
    o.key("escape");
    await o.wait();
    assert.equal([...state.asked, ...state.ran].filter(([command]) => command === "pane.focus").length, want);
    assert.equal(state.closed, "o1");
    state.closed = null;
  }
  state.focused = null;
});
test("last, as it can't be taken back here: if something on a card can't be taken out of use, there is no picture", async () => {
  const { quietly, isQuiet } = await import("../mod/keys.js"),
    { Input } = state.base,
    was = Object.getOwnPropertyDescriptor(Input, "new");
  Object.defineProperty(Input, "new", { value: was.value, configurable: false, writable: false });
  assert.throws(() => quietly(() => assert.fail("drawn")));
  assert.equal(isQuiet(), false);
  const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
  o.move(1420, 500);
  assert.equal(o.now(), "chat | files | summary", "and the card moves all the same");
});
/** Where something of it is drawn: { left, top, width, height }. */
const boxOf = (o, id) => {
  const style = o.view.render(cx).styleOf(id);
  return style && Object.fromEntries(["left", "top", "width", "height"].map(what => [what, parseFloat(style[what])]));
};
test("the island on the mouse goes along with every move, and the dotted place below it says where it lands", () => {
  const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } }),
    middle = ({ left, top, width, height }) => [left + width / 2, top + height / 2],
    near = (a, b, far) => a.every((n, i) => Math.abs(n - b[i]) < far),
    taken = middle(boxOf(o, "card-summary"));
  assert.ok(near(taken, middle(boxOf(o, "landing")), 1), "taken up, it doesn't jump");
  let last = null;
  for (const at of [800, 900, 1000, 1100, 1200]) {
    o.move(at, 160);
    const card = boxOf(o, "card-summary"),
      place = boxOf(o, "landing");
    assert.equal(o.now(), "chat | summary / files");
    if (last) assert.ok(card.left > last.card.left && place.left === last.place.left, "the card moves, its place doesn't");
    last = { card, place };
  }
  o.move(1100, -4000);
  const [out, place] = [boxOf(o, "card-summary"), boxOf(o, "landing")];
  assert.ok(out.top < place.top && out.top > place.top - 30, "over the edge it only goes a little");
  o.move(1100, 160);
  const want = boxOf(o, "landing");
  o.move(1100, 160, null);
  assert.deepEqual([boxOf(o, "card-summary"), boxOf(o, "landing")], [want, undefined], "and there it lands");
});
test("pulled down by its top, the island goes down, from the very start", () => {
  for (const [id, x, y] of [
    ["summary", 290, 70],
    ["chat", 290, 400],
    ["files", 1008, 70],
  ]) {
    const o = opened({ mode: "drag", id, grab: { x, y } });
    let low = boxOf(o, `card-${id}`).top;
    for (const by of [10, 20, 40, 70]) {
      o.move(x, y + by);
      const { top } = boxOf(o, `card-${id}`);
      assert.ok(top > low + 0.5, `${id} ${by}`);
      low = top;
    }
  }
});
test("in the view to arrange in, the line between two cards resizes them, in one step that can be undone", () => {
  const o = opened({ mode: "edit" }),
    sizes = () => JSON.stringify(o.view.now.columns.map(c => [c.size, c.places.map(p => p.size)])),
    before = sizes(),
    mouse = (x, y, pressed_button = "left") => ({ position: { x, y }, pressed_button, modifiers: {} }),
    take = (name, at) => o.view.grasp(name, at, mouse(500, 400), o.clock);
  assert.deepEqual(o.view.render(cx).ids().filter(id => id.startsWith("line-")), ["line-0-1", "line-1-"]); // prettier-ignore
  take("line-1-", { col: 1 });
  o.view.pull(mouse(530, 400), o.clock);
  o.view.pull(mouse(560, 400), o.clock);
  assert.notEqual(sizes(), before);
  assert.match(o.html(), /Escape puts the line back/);
  o.key("escape");
  assert.deepEqual([sizes(), o.view.line, o.view.steps.length], [before, null, 0]);
  take("line-1-", { col: 1 });
  o.view.pull(mouse(500 + 141 * o.view.frame().scale + 3, 400), o.clock);
  assert.match(o.html(), /Both the same size/);
  assert.equal(new Set(o.view.now.columns.map(c => c.size.weight)).size, 1);
  o.view.release(o.clock);
  assert.equal(o.view.steps.length, 1);
  take("line-1-", { col: 1 });
  o.view.pull(mouse(504, 400), o.clock);
  assert.match(o.html(), /Both the same size/, "also when it was there already");
  o.view.release(o.clock);
  take("line-0-1", { col: 0, row: 1 });
  o.view.pull(mouse(500, 440), o.clock);
  o.view.pull(mouse(500, 470, null), o.clock); // let go outside of the window
  assert.deepEqual([o.view.line, o.view.steps.length], [null, 2]);
  take("line-0-1", { col: 0, row: 1 });
  o.view.release(o.clock);
  assert.equal(o.view.steps.length, 2, "a click on a line changes nothing");
  o.view.undo();
  o.view.undo();
  assert.equal(sizes(), before);
});
test("while a line is on the mouse the keys wait, and every way out of it leaves nothing behind", async () => {
  const mouse = (x, pressed_button = "left") => ({ position: { x, y: 400 }, pressed_button, modifiers: {} }),
    take = o => o.view.grasp("line-1-", { col: 1 }, mouse(500), o.clock);
  const o = opened({ mode: "edit" }),
    before = JSON.stringify(o.view.now);
  // As Herdr says it: to whoever is drawn.
  const says = (what, e) => {
    state.mouse = [];
    o.view.render(cx);
    state.mouse.find(([name]) => name === `on_window_mouse_${what}`)[1](e, o.clock);
    state.mouse = null;
  };
  take(o);
  says("move", mouse(530));
  says("move", mouse(500));
  says("up", mouse(500));
  assert.deepEqual([JSON.stringify(o.view.now), o.view.steps.length], [before, 0], "back where it was, there is nothing to undo");
  o.view.picked = "summary";
  take(o);
  says("move", mouse(540));
  for (const key of ["right", "delete", "3", "enter"]) o.key(key);
  o.key("z", "ctrl-z");
  assert.deepEqual([o.now(), o.view.landing], ["summary / chat | files", undefined]);
  says("up", mouse(540));
  assert.deepEqual([o.view.line, o.view.steps.length], [null, 1]);
  click(o.view, "layout-save");
  take(o);
  says("move", mouse(560));
  o.key("escape");
  assert.ok(o.view.line === null && o.view.naming, "Escape is for the line, and not for the name");
  take(o);
  o.view.finish(o.clock);
  assert.equal(o.view.line, null);
  await o.wait();
});
test("a line is lit under the mouse, and not anymore when it went from under it", () => {
  const o = opened({ mode: "edit" }),
    blue = () => o.html().split(`border-radius:3px;background:${state.theme.accent}`).length - 1;
  const rest = blue();
  o.view.near = "line-0-1";
  assert.equal(blue(), rest + 1);
  o.key("3");
  o.html();
  o.view.undo();
  assert.equal(blue(), rest);
});
test("what just moved, or came back, has a colored frame until it has landed", async () => {
  const framed = o => ["files", "summary", "chat"].filter(id => o.view.render(cx).styleOf(`card-${id}`)?.["border-color"] === state.theme.accent);
  const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
  o.move(1100, 160);
  o.move(1100, 160, null);
  assert.deepEqual(framed(o), ["summary"]);
  await o.wait();
  const back = opened({ mode: "glide", n: 1, from: from("(summary) / chat | (files)"), to: from("summary / chat | files") });
  assert.deepEqual(framed(back), ["files", "summary"]);
});
test("whether a layout fits depends on the bar that it has itself", () => {
  const o = opened({ mode: "edit" }),
    arr = from("chat | files");
  [400, 986].forEach((px, i) => (arr.columns[i].size = { px }));
  o.view.choose({ arr });
  assert.deepEqual([barOf(o.view.now), o.view.now.columns.some(c => c.size.px)], ["right", false]);
});
test("a layout from a larger window fits before it is shown, so that no line jumps when it is taken", () => {
  const o = opened({ mode: "edit" }),
    arr = from("summary / chat | files");
  for (const c of arr.columns) c.size = { px: 1300 };
  o.view.choose({ arr });
  const f = o.view.frame(),
    wide = () => boxOf(o, "card-files").width / f.scale,
    was = wide();
  assert.ok(was < 1000);
  o.view.grasp("line-1-", { col: 1 }, { position: { x: 500, y: 400 } }, o.clock);
  o.view.pull({ position: { x: 480, y: 400 }, pressed_button: "left" }, o.clock);
  assert.ok(Math.abs(wide() - was) < 30);
});

test("the names over a shared place: what waits in the other one is a number, and only what shows can be put away", async () => {
  const { Tabs } = await import("../mod/grip.js");
  begin(treeWith(own(), from("summary+files* / chat")));
  const worktree = { path: "/w/a", branch: "a", tickets: [] },
    comment = { from: "pr", id: 1, author: "ann", text: "?", path: "a.js", line: 1 },
    pr = { repo: "/a", branch: "a", number: 1, mine: true, needs: [comment], unresolved: [comment], threads: {}, tickets: [], reviewers: [], checks: {} };
  state.shared = new Map(Object.entries({ "canopy.config": { repos: ["/a"] }, "canopy.local": { repos: [{ path: "/a", name: "a", worktrees: [worktree] }] }, "canopy.remote": { prs: [pr], reviews: [] } })); // prettier-ignore
  state.spaces = [{ id: "s1", active: true, folder: "/w/a", tabs: [] }];
  state.props = { stack: arrangement().columns[0].places[0].id.replace("place", "stack") };
  const tabs = new Tabs(),
    html = tabs.render(cx).html();
  assert.match(html, /Summary[^]*>1<[^]*Files/);
  assert.deepEqual(html.match(/title="Put \w+ away"/g), ['title="Put Files away"']);
  tabs.came = Date.now(); // this one was only just clicked: the second click of two isn't meant for the button that came under the mouse
  state.ran = [];
  click(tabs, "tab-away-files");
  await herdr();
  assert.equal(shows(), "summary+files* / chat");
  tabs.came = 1;
  click(tabs, "tab-away-files");
  await herdr();
  assert.equal(shows(), "summary / chat");
  state.spaces = [];
});
test("the handle says what it is for, in place of what is below it", async () => {
  const { grip } = await import("../mod/grip.js"),
    { theme } = await import("../mod/theme.js");
  begin();
  const html = grip({ grip: { over: true } }, "files", theme()).html();
  assert.match(html, /title="Drag Files to another place\nClick twice to arrange all islands"/);
});
