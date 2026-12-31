// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
import { dragged, measured, orderOf, turned } from "../mods/canopy/arrange.js";

const { Drag, cornerOf } = await import("../mods/canopy/seam.js"),
  { Edge } = await import("../mods/canopy/edge.js");
state.theme = themeFrom(JSON.parse(readFileSync(new URL("../mods/canopy/theme.json", import.meta.url), "utf8")));
const own = JSON.parse(readFileSync(new URL("../layouts/BranchCanopy.json", import.meta.url), "utf8")),
  ids = (node, id) => (node.id === id ? node.children.map(c => c.id) : (node.children ?? []).map(c => ids(c, id)).find(Boolean));
const both = turned(turned(own, "columns"), "rows"),
  WIDE = 1510,
  HIGH = 910; // 1500 and 900 without the lines: the chat's column gets two fifths, 600

test("each button turns its own pair, and once more turns it back", () => {
  assert.deepEqual(orderOf(own), { swapped: false, flipped: false });
  assert.deepEqual(orderOf(turned(own, "columns")), { swapped: true, flipped: false });
  assert.deepEqual(orderOf(turned(own, "rows")), { swapped: false, flipped: true });
  assert.deepEqual(orderOf(both), { swapped: true, flipped: true });
  assert.deepEqual(turned(turned(both, "rows"), "columns"), own);
});
test("the margins stay at the edge of the window, and the explorer left of the file", () => {
  const got = turned(own, "columns");
  assert.deepEqual(
    [ids(got, "islands"), ids(got, "right-side"), ids(got, "left-side")],
    [
      ["right-side", "seam-columns", "left-side"],
      ["m2", "code-island"],
      ["left", "m1"],
    ],
  );
  assert.deepEqual(ids(got, "code-island"), ["explorer", "viewer"]);
});
test("the corner drags both lines, whichever corner it is", () => {
  const at = (tree, x, y) => dragged(measured(tree, WIDE, HIGH), x, y, ["columns", "rows"]);
  const bigger = [
    { id: "left-side", weight: 2.5 },
    { id: "right-side", weight: 2.5 },
    { id: "updates-island", px: 270 },
  ]; // 150 wider, 50 higher
  assert.deepEqual(at(own, 150, -50), bigger);
  assert.deepEqual(at(turned(own, "columns"), -150, -50), bigger);
  assert.deepEqual(at(turned(own, "rows"), 150, 50), bigger);
  assert.deepEqual(at(both, -150, 50), bigger);
  assert.deepEqual([own, turned(own, "columns"), turned(own, "rows"), both].map(cornerOf), [
    { top: true, right: true },
    { top: true, right: false },
    { top: false, right: true },
    { top: false, right: false },
  ]);
});
test("a line drags one of them, and nobody gets smaller than their smallest size", () => {
  const from = measured(own, WIDE, HIGH),
    wide = x => Math.round((dragged(from, x, 0, ["columns"])[0].weight * 1500) / 5),
    high = y => dragged(from, 0, y, ["rows"])[0].px;
  assert.deepEqual(dragged(from, 0, 0, ["rows"]), [{ id: "updates-island", px: 320 }]);
  assert.deepEqual([wide(-9999), wide(9999)], [320, 1080]);
  assert.deepEqual([high(-9999), high(9999)], [120, 740]);
  assert.equal(measured({ id: "root" }, 1, 1), null);
  assert.equal(measured(own, 0, HIGH), null); // the window wasn't measured yet
});
test("the mouse is followed until its button is up, in the pixels of the window's zoom", () => {
  const cx = { notify() {}, stop_propagation() {} },
    drag = new Drag(["rows"]),
    move = (y, pressed_button) => drag.move({ position: { x: 0, y }, pressed_button }, cx);
  state.shared = new Map([
    ["canopy.wide", WIDE * 2],
    ["canopy.high", HIGH * 2],
  ]);
  state.ran = [];
  state.zoom = 2;
  move(5, "left");
  drag.start({ position: { x: 0, y: 100 } }, cx);
  move(90, "left");
  move(90, "left");
  move(60, undefined);
  move(10, "left");
  assert.deepEqual(state.ran, [["layout.resize", { id: "updates-island", px: 315 }]]);
  assert.equal(drag.on, false);
  state.zoom = 1;
});
test("the button only shows while the mouse is on the line", () => {
  for (const side of ["columns", "rows"]) {
    state.props = { part: "edge", side };
    const edge = new Edge();
    edge.init();
    const icons = () =>
      edge
        .render(cx)
        .html()
        .match(/<svg|<img|mask/g)?.length ?? 0;
    assert.equal(icons(), 0);
    edge.seam.over = true;
    assert.ok(icons() > 0);
    assert.match(edge.render(cx).html(), /width:10px;height:10px/); // as wide as the gap in the layout file, so that it is in the middle of it
  }
});
test("a click on the button puts the other order into the layout's file", async () => {
  for (const [side, order] of [
    ["columns", { swapped: true, flipped: false }],
    ["rows", { swapped: false, flipped: true }],
  ]) {
    state.files = {};
    state.props = { part: "edge", side };
    const edge = new Edge();
    edge.init();
    click(edge, `turn-${side}`);
    await new Promise(done => setTimeout(done));
    assert.deepEqual(orderOf(JSON.parse(state.files["/app/layouts/BranchCanopy.json"])), order);
  }
});
