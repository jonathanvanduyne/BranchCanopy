// Run: node --test tests/*.mjs. The cards that go from one arrangement of the islands to another.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
import { arrangementOf, treeWith, visible } from "../mod/arrange.js";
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
  const { takesBack, writes } = await import("../mod/keys.js"),
    o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
  let every, got;
  takesBack({ timer: { every: (_ms, fn) => (every = fn) } });
  writes("message", { focus: () => (got = "message") }, true);
  const again = new Arranger();
  again.init(null, o.clock);
  writes("message", { focus: () => (got = "message") }, false);
  assert.equal(state.shared.get("canopy.writing"), null);
  state.ran = [];
  again.close();
  every();
  assert.deepEqual([got, state.ran.filter(([command]) => command === "pane.focus")], ["message", []]);
  got = null;
  every();
  assert.equal(got, "message", "Herdr may have taken it in between");
  got = null;
  state.shared.set("canopy.writing", "message");
  every();
  assert.equal(got, null, "it has it");
  state.shared.set("canopy.writing", null);
  const { now } = Date;
  Date.now = () => now() + 1000;
  every();
  Date.now = now;
  every();
  assert.equal(got, null, "later the keyboard is yours to take elsewhere");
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
