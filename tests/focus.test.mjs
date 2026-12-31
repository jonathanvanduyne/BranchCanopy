// Run: node --test tests/*.mjs. The islands that are put away, and what the bar at the edge says meanwhile, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
import { folding, foldsOf, measured, railOf, squeezed, turned } from "../mod/arrange.js";
const { Rail, focus, fold } = await import("../mod/focus.js"),
  { Drag } = await import("../mod/seam.js"),
  { openFile } = await import("../mod/data.js");

state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
const own = () => JSON.parse(readFileSync(new URL("../layout.json", import.meta.url), "utf8")),
  find = (node, id) => (node.id === id ? node : (node.children ?? []).map(c => find(c, id)).find(Boolean));
/** Does to the layout what Herdr would. */
function herdr() {
  for (const [command, { id, ...size }] of state.ran.splice(0)) {
    const node = find(state.layout, id);
    if (command === "layout.resize") node.size = size;
    else node.hidden = command === "layout.hide";
  }
}
const away = () => ["left", "right"].filter(s => !find(state.layout, `rail-${s}`).hidden);

test("focus leaves only the chat, and once more brings everything back as it was", () => {
  for (const tree of [own(), turned(own(), "columns"), turned(own(), "rows")]) {
    state.layout = JSON.parse(JSON.stringify(tree));
    const side = tree.children.find(c => c.id === "desk").children[1].children[0].id === "right-side" ? "left" : "right";
    focus();
    herdr();
    assert.deepEqual(foldsOf(state.layout), { files: true, summary: true });
    assert.deepEqual(away(), [side], "the bar is where the files were");
    assert.ok(!find(state.layout, "chat-column").hidden && !find(state.layout, "left-side").hidden);
    focus();
    herdr();
    assert.deepEqual(foldsOf(state.layout), { files: false, summary: false });
    assert.deepEqual(away(), []);
    for (const id of ["right-side", "updates-island"]) assert.deepEqual(find(state.layout, id).size, find(tree, id).size, `${id} is as large as before`);
  }
});
test("with one island put away, the bar goes along when the columns swap", () => {
  state.layout = own();
  fold({ summary: true });
  herdr();
  state.layout = turned(state.layout, "columns");
  assert.deepEqual([railOf(state.layout), away()], ["left", ["left"]]);
  state.layout = turned(state.layout, "columns");
  assert.deepEqual([railOf(state.layout), away()], ["right", ["right"]]);
});
test("one island comes back by itself, and nothing is asked for twice", () => {
  state.layout = own();
  focus();
  herdr();
  fold({ summary: false });
  assert.deepEqual(
    state.ran.map(([command, { id }]) => [command, id]),
    [
      ["layout.show", "updates-island"],
      ["layout.show", "seam-rows"],
    ],
  );
  herdr();
  assert.deepEqual([foldsOf(state.layout), railOf(state.layout)], [{ files: true, summary: false }, "right"]);
  assert.deepEqual(folding(state.layout, foldsOf(state.layout)), []);
});
test("a file that you open brings the files back, one that opens by itself doesn't", () => {
  state.layout = own();
  fold({ files: true });
  herdr();
  openFile("/w/a", "a.ts", "branch", null, false);
  assert.deepEqual(state.ran, []);
  openFile("/w/a", "a.ts");
  herdr();
  assert.equal(foldsOf(state.layout).files, false);
});
test("the bar says what waits, and leads there", () => {
  state.layout = own();
  focus();
  herdr();
  const waits = { id: "c1", kind: "thread", author: "ann", text: "Rename it", url: "u", at: "2026-12-28T10:00:00Z", path: "a.ts", line: 3 },
    pull = {
      repo: "/shop",
      branch: "a",
      number: 6,
      title: "Mine",
      url: "u6",
      mine: true,
      tickets: [],
      unresolved: [],
      reviewers: [],
      checks: {},
      needs: [waits],
    };
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"] },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", worktrees: [{ path: "/w/a", branch: "a", tickets: [], dirty: 2 }] }] },
      "canopy.remote": { prs: [pull], reviews: [], ended: [] },
      "canopy.git": { root: "/w/a", files: [{ path: "a" }, { path: "b" }] },
    }),
  );
  state.spaces = [{ id: "a", name: "a", folder: "/w/a", active: true, tabs: [] }];
  const rail = new Rail();
  state.props = { side: "left" };
  assert.doesNotMatch(rail.render().html(), /Source Control/, "the other one is empty");
  state.props = { side: "right" };
  const html = rail.render().html();
  assert.match(html, />1</);
  assert.match(html, />2</);
  click(rail, "rail-changes");
  herdr();
  assert.deepEqual([state.shared.get("canopy.tab"), foldsOf(state.layout)], ["changes", { files: false, summary: true }]);
  click(rail, "rail-summary");
  herdr();
  assert.equal(railOf(state.layout), null);
});
test("an island that is dragged too small to use is put away, with the size it had", () => {
  const wide = 1510,
    high = 910;
  const from = measured(own(), wide, high);
  assert.equal(squeezed(from, 100, 0, ["columns"]), null);
  assert.equal(squeezed(from, 480, 0, ["columns"]), null, "at its smallest it stays");
  assert.equal(squeezed(from, 700, 0, ["columns"]), "files");
  assert.equal(squeezed(from, 0, -300, ["columns", "rows"]), "summary");
  assert.equal(squeezed(from, 0, -300, ["columns"]), null, "only what is dragged");
  state.layout = own();
  state.shared.set("canopy.wide", wide).set("canopy.high", high);
  const drag = new Drag(["columns"]),
    at = (x, more) => ({ position: { x, y: 0 }, pressed_button: "left", ...more });
  drag.start(at(0), { ...cx, stop_propagation() {} });
  for (const x of [300, 480, 520, 560, 700]) if (drag.on) drag.move(at(x), cx); // from 480 on the sizes stay as they are
  assert.equal(drag.on, false);
  herdr();
  assert.equal(foldsOf(state.layout).files, true);
  assert.equal(find(state.layout, "right-side").size.weight, 3);
});
