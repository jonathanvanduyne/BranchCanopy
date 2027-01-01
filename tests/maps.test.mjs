// Run: node --test tests/*.mjs. How the files of a branch fit together: the tree, the reading order, and both drawn, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
import { treeWith } from "../mod/arrange.js";
const { closely, isMissed, isShared, ofPlan, readingOrder, rowsOf, sorted, walkable, laidOut, Maps } = await import("../mod/maps.js"),
  { aboutFile, drawMap, viewSwitch } = await import("../mod/map-view.js"),
  { Board } = await import("../mod/board.js"),
  { theme } = await import("../mod/theme.js"),
  { kept } = await import("../mod/kept.js");
const { READY } = await import("../mod/islands.js");

const file = (path, uses = [], more = {}) => ({ path, status: "M", test: false, uses, others: 0, some: [], also: [], alsos: 0, tests: [], tested: 0, ...more });
const BRANCH = {
  files: [
    file("docs/hours.md"),
    file("src/Card.vue", ["src/penguin.ts"], { others: 2, some: ["src/Colony.vue", "src/Feeding.vue"] }),
    file("src/Disco.vue", ["src/Floor.vue", "src/Card.vue"], { others: 1, some: ["src/router.ts"] }),
    file("src/Floor.vue", ["src/useDisco.ts"], { status: "A" }),
    file("src/old.ts", [], { status: "D", others: 1, some: ["src/Colony.vue"] }),
    file("src/penguin.ts"),
    file("src/useDisco.ts", ["src/penguin.ts"], { status: "A", tests: ["tests/disco.test.ts"], tested: 1 }),
    file("tests/disco.test.ts", ["src/useDisco.ts"], { test: true }),
  ],
  between: [],
};
const shape = (map, closed) => rowsOf(map, sorted(map).starts, closed).map(r => `${"  ".repeat(r.depth)}${r.file.path}${r.again ? " again" : ""}`);

test("the tree begins at what nothing uses, and a file opens only once", () => {
  const map = walkable(BRANCH);
  assert.deepEqual(shape(map), ["src/Disco.vue", "  src/Floor.vue", "    src/useDisco.ts", "      src/penguin.ts", "  src/Card.vue", "    src/penguin.ts"]);
  assert.deepEqual(
    shape(map, path => path === "src/Floor.vue"),
    ["src/Disco.vue", "  src/Floor.vue", "  src/Card.vue", "    src/penguin.ts"],
  );
  assert.deepEqual(
    sorted(map).alone.map(f => f.path),
    ["docs/hours.md", "src/old.ts"],
  );
});
test("files that use each other don't go round in circles, and each one shows", () => {
  const map = walkable({ files: [file("a", ["b"]), file("b", ["c"]), file("c", ["a"]), file("d", ["d2"]), file("d2", ["d"])] });
  assert.deepEqual(shape(map), ["a", "  b", "    c", "      a again", "d", "  d2", "    d again"]);
  assert.equal(readingOrder(map).order.length, 5);
});
test("what didn't change shows the way, and isn't there to be read", () => {
  const map = walkable({ files: [file("page", ["mid"]), file("deep")], between: [{ path: "mid", uses: ["deep"] }] });
  assert.deepEqual(shape(map), ["page", "  mid", "    deep"]);
  assert.deepEqual(
    readingOrder(map).order.map(f => f.path),
    ["deep", "page"],
  );
});
test("the reading order: the smallest pieces first, and a test after what it tests", () => {
  const { order, rest } = readingOrder(walkable(BRANCH));
  assert.deepEqual(
    order.map(f => f.path),
    ["src/penguin.ts", "src/useDisco.ts", "tests/disco.test.ts", "src/Floor.vue", "src/Card.vue", "src/Disco.vue"],
  );
  assert.deepEqual(
    rest.map(f => f.path),
    ["docs/hours.md", "src/old.ts"],
  );
});
test("what to look at closely", () => {
  const map = walkable(BRANCH),
    which = is => BRANCH.files.filter(f => is(f, map)).map(f => f.path);
  assert.deepEqual(which(isShared), ["src/Card.vue"], "a page that only the router opens isn't shared");
  assert.deepEqual(which(isMissed), ["src/old.ts"]);
  assert.ok(isMissed(file("gone", [], { status: "D", tests: ["a.test.ts"], tested: 1 }), map), "a test that wants it breaks too");
  assert.deepEqual(
    closely(walkable({ files: [file("a", [], { others: 2 }), file("b", [], { others: 9 }), file("c")] })).shared.map(f => f.path),
    ["b", "a"],
    "the one that reaches most comes first",
  );
});
test("a plan has a tree before there is any code", () => {
  const plan = { files: [{ path: "page.vue", change: "edit", uses: ["floor.vue", "gone.ts"] }, { path: "floor.vue", change: "add" }, { path: "tile.vue", change: "add" }] }; // prettier-ignore
  assert.deepEqual(shape(ofPlan(plan, null)), ["page.vue", "  floor.vue"]);
  assert.deepEqual(shape(ofPlan(plan, { files: [file("floor.vue", ["tile.vue", "other.ts"])] })), ["page.vue", "  floor.vue", "    tile.vue"]);
});

function set({ view = "fits", map = BRANCH, all = [], plan = null } = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
  state.layout = JSON.parse(readFileSync(new URL("../layout.json", import.meta.url), "utf8"));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"] },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", worktrees: [{ path: "/w/a", branch: "a", tickets: [], dirty: 0 }] }] },
      "canopy.view": view,
      "canopy.tab": "changes",
      "canopy.git": { root: "/w/a", repo: true, files: [{ path: "src/Card.vue", status: "M", add: 1, del: 0 }], all },
      "canopy.plans": plan ? { "/w/a": plan } : {},
      ...(map ? { "canopy.map": { root: "/w/a", at: Math.random(), limited: false, ...map, laid: laidOut(map) } } : {}),
    }),
  );
  state.spaces = [{ id: "a", name: "a", folder: "/w/a", active: true, tabs: [] }];
}
const self = () => ({ open: new Set() });
const html = (who = self(), shown = null) => [...drawMap(who, "/w/a", shown, theme()), ...aboutFile("/w/a", shown, theme())].map(el => el.html()).join("");
const part = draw => ({ render: () => state.base.v_flex().children(draw()) });

test("both views draw every file of the branch, and say what is to know about the open one", () => {
  for (const view of ["fits", "order"]) {
    set({ view });
    const page = html(self(), "src/Card.vue");
    for (const f of BRANCH.files) assert.ok(page.includes(f.path.split("/").pop()), `${view}: ${f.path}`);
    for (const words of ["1 change reaches beyond this branch", "1 deleted file still used", "also in 2", "Used by", "Colony.vue", "penguin.ts"])
      assert.ok(page.includes(words), `${view}: ${words}`);
  }
  set({ map: null });
  assert.match(html(), /Looking how the files fit together/);
  set({ map: { files: [], between: [], error: "No such luck" } });
  assert.match(html(), /No such luck/);
  set({ view: "files" });
  assert.deepEqual(aboutFile("/w/a", "src/Card.vue", theme()), []);
});
test("a click opens what the branch changed, what isn't committed, or the file itself", () => {
  set({ all: [{ path: "src/Disco.vue" }], map: { ...BRANCH, between: [] } });
  const page = part(() => [...drawMap(self(), "/w/a", null, theme()), ...aboutFile("/w/a", "src/Card.vue", theme())]),
    opened = () => kept.open.get()["/w/a"];
  click(page, "map/src/Disco.vue");
  assert.deepEqual([opened().path, opened().mode], ["src/Disco.vue", "branch"]);
  click(page, "map/src/Disco.vue>src/Card.vue");
  assert.equal(opened().mode, "diff");
  click(page, "map-by-src/Colony.vue");
  assert.deepEqual([opened().path, opened().mode], ["src/Colony.vue", "file"]);
});
test("a large branch is folded at first, and a click unfolds", () => {
  const files = Array.from({ length: 90 }, (_, i) => file(`f${i}`, i < 30 ? [`f${i * 3 + 1}`, `f${i * 3 + 2}`] : []));
  set({ map: { files, between: [] } });
  const who = self(),
    page = part(() => drawMap(who, "/w/a", null, theme()));
  assert.ok(page.render().html().includes("2 inside"));
  const before = page.render().html().length;
  click(page, "map-fold-f1");
  assert.ok(page.render().html().length > before);
});
test("a click on what to look at closely shows only that, and another one all of it again", () => {
  set();
  const who = self(),
    page = part(() => drawMap(who, "/w/a", null, theme())),
    shows = name => page.render().html().includes(name);
  click(page, "map-only-shared");
  assert.deepEqual([shows("Card.vue"), shows("Floor.vue"), shows("Show all")], [true, false, true]);
  click(page, "map-only-shared");
  assert.ok(shows("Floor.vue"));
});
test("the switch goes from one view to the next", () => {
  set({ view: "files" });
  click(part(() => [viewSwitch(theme())]), "view-order"); // prettier-ignore
  assert.equal(kept.view.get(), "order");
});
test("the plan board draws the same tree, and its folders with a click", () => {
  const plan = { title: "Disco", files: [{ path: "src/Disco.vue", change: "edit", uses: ["src/Floor.vue"] }, { path: "src/Floor.vue", change: "add" }], steps: [], tables: [], links: [], questions: [], decisions: [], risks: [] }; // prettier-ignore
  set({ plan, map: null });
  state.layout = treeWith(state.layout, READY[1].arr);
  const board = new Board();
  board.init(null, cx);
  const page = () => board.render(cx).html();
  assert.match(page(), /Show folders[^]*Disco\.vue[^]*Floor\.vue/);
  assert.ok(!page().includes("src/<"));
  click(board, "board-ways");
  assert.match(page(), /Show how they fit[^]*src\//);
});
test("no two elements have the same id, however often a file is used", () => {
  const files = [file("top", ["a", "b", "c"]), ...["a", "b", "c"].map(n => file(n, ["deep", "leaf"])), file("deep", ["leaf"]), file("leaf", ["a"])];
  for (const view of ["fits", "order"]) {
    set({ view, map: { files, between: [] } });
    const found = [];
    state.clicks = { set: id => found.push(id) };
    html(self(), "deep");
    state.clicks = new Map();
    assert.ok(found.length > files.length);
    assert.deepEqual(
      found.filter((id, i) => found.indexOf(id) !== i),
      [],
      view,
    );
  }
});
test("a chain of a thousand files isn't too deep", () => {
  const files = Array.from({ length: 20000 }, (_, i) => file(`f${i}`, i < 19999 ? [`f${i + 1}`] : [])),
    { order, starts } = laidOut({ files });
  assert.deepEqual([order.length, order[0], starts], [20000, "f19999", ["f0"]]);
  assert.equal(rowsOf(walkable({ files }), [files[0]]).length, 20000);
});
test("a plan that takes a file away says who still wants it", () => {
  const plan = { files: [{ path: "page.vue", change: "edit", uses: ["old.ts"] }, { path: "old.ts", change: "remove" }] }, // prettier-ignore
    map = ofPlan(plan, null);
  assert.ok(isMissed(map.at.get("old.ts"), map));
});
test("the largest branch is drawn in time", () => {
  const files = Array.from({ length: 1000 }, (_, i) => file(`src/f${i}.ts`, [1, 2, 3, 4].map(n => i + n * n).filter(n => n < 1000).map(n => `src/f${n}.ts`), { others: i % 3 })); // prettier-ignore
  set({ map: { files, between: [] } });
  const began = Date.now();
  html(self(), "src/f500.ts");
  const took = Date.now() - began;
  assert.ok(took < 200, `${took} ms`); // in Herdr it has 50, on a computer that isn't running all the tests at once
  const all = rowsOf(walkable({ files }), [files[0]], () => false, 301);
  assert.equal(all.length, 301, "no more is walked than is drawn");
});
test("it is read while somebody looks, and again when anything in the worktree changed", async () => {
  const look = async (maps, more = {}) => {
    let done;
    if (Object.keys(more).length) state.shared.set("canopy.git", { ...kept.git.get(), ...more });
    maps.look({ spawn: fn => (done = fn()) });
    await done;
  };
  let read = 0,
    answer = { code: 0, stdout: JSON.stringify(BRANCH), stderr: "" };
  const fresh = () => (set({ map: null }), state.shared.set("canopy.git", { ...kept.git.get(), stamp: 1 }), new Maps());
  let maps = fresh();
  state.exec = () => (read++, answer);
  await look(maps);
  assert.deepEqual([read, kept.map.get().root], [1, "/w/a"]);
  await look(maps, { stamp: 2 });
  assert.equal(read, 1, "not all the time");
  maps.due = 0;
  await look(maps);
  const at = kept.map.get().at;
  assert.equal(read, 2, "the same files and counts can have other imports");
  maps.due = 0;
  await look(maps);
  assert.deepEqual([read, kept.map.get().at], [2, at], "nothing changed, and nothing is drawn again");
  maps.due = Infinity;
  await look(maps, { root: "/w/b", stamp: 3 });
  assert.equal(read, 3, "another worktree doesn't wait for the pause of this one");
  for (const change of [
    ["canopy.view", "files"],
    ["canopy.tab", "files"],
  ]) {
    // prettier-ignore
    maps = fresh();
    state.shared.set(...change);
    await look(maps);
  }
  assert.equal(read, 3, "nobody looks at it");
  maps = fresh();
  answer = { code: 1, stdout: "", stderr: "ValueError: nope" };
  await look(maps);
  assert.equal(kept.map.get().error, "nope");
  await look(maps);
  assert.equal(read, 4);
  maps.due = 0;
  answer = { code: 0, stdout: JSON.stringify({ ...BRANCH, late: true }), stderr: "" };
  await look(maps);
  assert.deepEqual([read, kept.map.get().error], [5, undefined], "an error isn't the last word");
  maps.due = 0;
  await look(maps);
  assert.equal(read, 6, "what was late has more the next time");
  state.exec = null;
});
