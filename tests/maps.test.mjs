// Run: node --test tests/*.mjs. How the files of a branch fit together: the tree, the reading order, and both drawn, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { closely, isMissed, isShared, ofPlan, readingOrder, rowsOf, sorted, walkable, Maps } = await import("../mod/maps.js"),
  { aboutFile, drawMap, viewSwitch } = await import("../mod/map-view.js"),
  { Board } = await import("../mod/board.js"),
  { theme } = await import("../mod/theme.js"),
  { kept } = await import("../mod/kept.js");

const file = (path, uses = [], more = {}) => ({ path, status: "M", test: false, uses, others: 0, some: [], also: [], tests: [], ...more });
const BRANCH = {
  files: [
    file("docs/hours.md"),
    file("src/Card.vue", ["src/penguin.ts"], { others: 2, some: ["src/Colony.vue", "src/Feeding.vue"] }),
    file("src/Disco.vue", ["src/Floor.vue", "src/Card.vue"], { others: 1, some: ["src/router.ts"] }),
    file("src/Floor.vue", ["src/useDisco.ts"], { status: "A" }),
    file("src/old.ts", [], { status: "D", others: 1, some: ["src/Colony.vue"] }),
    file("src/penguin.ts"),
    file("src/useDisco.ts", ["src/penguin.ts"], { status: "A", tests: ["tests/disco.test.ts"] }),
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
      ...(map ? { "canopy.map": { root: "/w/a", at: Math.random(), limited: false, ...map } } : {}),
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
  click(page, "map--0-src/Disco.vue");
  assert.deepEqual([opened().path, opened().mode], ["src/Disco.vue", "branch"]);
  click(page, "map--1-src/Card.vue");
  assert.equal(opened().mode, "diff");
  click(page, "map-to-src/Colony.vue");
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
  state.layout.children.find(c => c.id === "desk").children.find(c => c.id === "board").hidden = false;
  const board = new Board();
  board.init(null, cx);
  const page = () => board.render(cx).html();
  assert.match(page(), /Show folders[^]*Disco\.vue[^]*Floor\.vue/);
  assert.ok(!page().includes("src/<"));
  click(board, "board-ways");
  assert.match(page(), /Show how they fit[^]*src\//);
});
test("it is read while somebody looks, and again only when files changed", async () => {
  const look = async maps => {
    let done;
    maps.look({ spawn: fn => (done = fn()) });
    await done;
  };
  let read = 0;
  set({ map: null });
  state.exec = () => (read++, { code: 0, stdout: JSON.stringify(BRANCH), stderr: "" });
  const maps = new Maps();
  await look(maps);
  await look(maps);
  assert.deepEqual([read, kept.map.get().root], [1, "/w/a"]);
  maps.due = 0;
  await look(maps);
  assert.equal(read, 1, "nothing changed");
  state.shared.set("canopy.git", { ...kept.git.get(), files: [] });
  await look(maps);
  assert.equal(read, 2);
  for (const change of [
    ["canopy.view", "files"],
    ["canopy.tab", "files"],
  ]) {
    // prettier-ignore
    set({ map: null });
    state.shared.set(...change);
    await look(new Maps());
  }
  assert.equal(read, 2, "nobody looks at it");
  set({ map: null });
  state.exec = () => ({ code: 1, stdout: "", stderr: "ValueError: nope" });
  await look(new Maps());
  assert.equal(kept.map.get().error, "nope");
  state.exec = null;
});
