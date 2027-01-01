// Run: node --test tests/*.mjs. The cards that go from one arrangement of the islands to another.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
import { arrangementOf } from "../mod/arrange.js";
import { begin, herdr, lies, own, untouched } from "./islands.mjs";
const { Arranger } = await import("../mod/arranger.js"),
  { READY, arrangement, keep, save, saved } = await import("../mod/islands.js");

state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
/** Opens it, with a clock of its own: `wait` goes on until nothing is left to do. */
function opened(props, config = {}) {
  begin();
  state.zoom = 1;
  state.shared = new Map([["canopy.wide", 1440], ["canopy.high", 820], ["canopy.config", { repos: [], motion: "all", ...config }]]); // prettier-ignore
  state.props = { part: "arranger", overlay: "o1", ...props };
  const view = new Arranger(),
    todo = [],
    clock = { ...cx, stop_propagation() {}, notify() {}, spawn: fn => fn(clock), timer: { every() {}, after: (ms, fn) => todo.push([ms, fn]) } };
  let gone = false;
  view.close = () => (gone = true);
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
    move: (x, y, pressed_button = "left") => view.move({ local_position: { x, y }, position: { x, y }, pressed_button }, clock),
    /** The mouse stays where it is for a moment. */
    rest() {
      for (const [, fn] of todo.splice(0)) fn(clock);
    },
    key: key => view.key({ key }, clock),
    async wait() {
      const real = Date.now;
      let ahead = 0;
      Date.now = () => real() + ahead;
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

test("an island on the mouse makes the others give room, and gets its place in the file when it is let go", async () => {
  const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
  assert.match(o.html(), /Summary[^]*Files|Files[^]*Summary/);
  o.move(300, 90);
  assert.equal(o.now(), "summary / chat | files", "over its own place");
  o.move(700, 400);
  o.move(1100, 100);
  assert.equal(o.now(), "summary / chat | files", "nobody jumps aside when it only passes");
  o.rest();
  assert.equal(o.now(), "chat | summary / files");
  o.move(1420, 600);
  o.rest();
  assert.equal(o.now(), "chat | files | summary");
  assert.ok(untouched(), "nothing is written on the way");
  o.move(1420, 600, null);
  await o.wait();
  assert.deepEqual([o.gone, shows()], [true, "chat | files | summary"]);
});
test("let go quickly, it still goes where the mouse was", async () => {
  const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
  o.move(1420, 600);
  o.move(1420, 600, null);
  await o.wait();
  assert.equal(shows(), "chat | files | summary");
});
test("let go where it was, or with Escape, nothing is written", async () => {
  for (const end of [o => o.move(300, 90, null), o => (o.move(1100, 100), o.rest(), o.key("escape"))]) {
    const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
    end(o);
    assert.ok(untouched());
    await o.wait();
    assert.deepEqual([o.gone, shows()], [true, "summary / chat | files"]);
  }
});
test("there is no place for it where the others would get too small", () => {
  const o = opened({ mode: "drag", id: "summary", grab: { x: 290, y: 70 } });
  state.shared.set("canopy.wide", 900);
  o.move(880, 400);
  o.rest();
  assert.equal(o.now(), "summary / chat | files", "three columns don't fit");
  o.move(600, 65);
  o.rest();
  assert.equal(o.now(), "chat | summary / files");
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
  click(o.view, "add-plan");
  assert.equal(o.now(), "summary / chat | files | plan");
  click(o.view, "card-away-summary");
  assert.equal(o.now(), "chat | files | plan");
  save("Three", o.view.now);
  assert.match(o.html(), /Three/);
  click(o.view, "layout-0");
  assert.equal(o.now(), "summary / chat | files");
  click(o.view, `layout-${READY.length}`);
  assert.equal(o.now(), "chat | files | plan");
  o.view.over = "Three"; // its buttons show under the mouse
  click(o.view, `forget-${READY.length}`);
  assert.deepEqual(saved(), []);
  click(o.view, "layout-2");
  click(o.view, "arrange-cancel", o.clock);
  await o.wait();
  assert.deepEqual([o.gone, shows()], [true, "summary / chat | files"]);
});
test("without the plan board, no layout brings it", () => {
  const o = opened({ mode: "edit" }, { plan_board: false });
  assert.ok(!o.html().includes("add-plan"));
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
    // prettier-ignore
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
