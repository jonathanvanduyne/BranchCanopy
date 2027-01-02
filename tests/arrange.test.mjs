// Run: node --test tests/*.mjs. How the islands lie, and what moves and resizes them.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { delimiter } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
import * as lie from "../mod/arrange.js";
import { begin, herdr, lies as short } from "./islands.mjs";

const { Drag, cornerNow } = await import("../mod/seam.js"),
  { Edge } = await import("../mod/edge.js"),
  { READY, arrangement } = await import("../mod/islands.js");
state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
const own = JSON.parse(readFileSync(new URL("../layout.json", import.meta.url), "utf8")),
  W = 1420,
  H = 820,
  first = lie.arrangementOf(own);
const nodes = node => [node, ...(node.children ?? []).flatMap(nodes)],
  named = id => nodes(own).find(n => n.id === id);
const go = (arr, id, to) => lie.moved(arr, id, to, W, H);

test("the layout that comes with it is the one that Standard goes back to", () => {
  assert.equal(short(first), "summary / chat | files");
  assert.deepEqual(first.away, ["plan", "checks"]);
  assert.ok(lie.alike(first, READY[0].arr));
  assert.deepEqual(lie.sound(first), READY[0].arr, "with the same sizes");
  assert.deepEqual(READY.map(r => short(r.arr)), ["summary / chat | files", "chat | plan", "chat | files", "files | summary / chat"]); // prettier-ignore
});
test("an island goes to a side of another one, above or below it, or into its place", () => {
  assert.equal(short(go(first, "summary", { kind: "column", col: 2 })), "chat | files | summary");
  assert.equal(short(go(first, "summary", { kind: "column", col: 0 })), "summary | chat | files");
  assert.equal(short(go(first, "files", { kind: "column", col: 0 })), "files | summary / chat");
  assert.equal(short(go(first, "files", { kind: "row", col: 0, row: 1 })), "summary / files / chat");
  assert.equal(short(go(first, "chat", { kind: "row", col: 0, row: 0 })), "chat / summary | files");
  assert.equal(short(go(first, "summary", { kind: "row", col: 1, row: 1 })), "chat | files / summary");
  const both = go(first, "summary", { kind: "tab", col: 1, row: 0 });
  assert.equal(short(both), "chat | files+summary*");
  assert.equal(short(go(both, "summary", { kind: "row", col: 1, row: 0 })), "chat | summary / files");
  assert.equal(short(go(both, "files", { kind: "column", col: 1 })), "chat | files | summary");
  assert.equal(short(go(first, "plan", { kind: "column", col: 1 })), "summary / chat | plan | files", "one that was put away, too");
  for (const [id, to] of [["files", { kind: "column", col: 1 }], ["files", { kind: "column", col: 2 }], ["summary", { kind: "row", col: 0, row: 0 }], ["summary", { kind: "row", col: 0, row: 1 }]]) assert.ok(lie.alike(go(first, id, to), first), "to where it is already"); // prettier-ignore
});
test("those that stay keep their shares, and a whole column takes its width along", () => {
  const wide = arr => Object.fromEntries(lie.rectsOf(arr, W, H).flatMap(r => r.p.islands.map(id => [id, [Math.round(r.w), Math.round(r.h)]])));
  assert.deepEqual(wide(first), { summary: [564, 320], chat: [564, 490], files: [846, 820] });
  assert.deepEqual(wide(go(first, "files", { kind: "column", col: 0 })), wide(first));
  assert.deepEqual(wide(go(first, "chat", { kind: "row", col: 0, row: 0 })), wide(first));
  const three = wide(go(first, "summary", { kind: "column", col: 2 }));
  assert.deepEqual([three.summary[0], three.chat, three.files], [467, [373, 820], [560, 820]], "a new one gets a third, and the others keep their proportion");
});
test("the place under the mouse is where it lands, whatever the way there", () => {
  const at = (x, y, id = "summary", arr = first) => short(lie.nearest(lie.placesFor(arr, id, W, H), x, y).arr);
  assert.deepEqual([at(282, 160), at(282, 700)], ["summary / chat | files", "chat / summary | files"]);
  assert.deepEqual([at(1000, 100), at(1000, 440), at(1000, 700)], ["chat | summary / files", "chat | files / summary", "chat | files / summary"]);
  assert.deepEqual([at(20, 400), at(600, 400), at(1400, 400)], ["summary | chat | files", "chat | summary | files", "chat | files | summary"]);
  assert.equal(at(1400, 400, "plan"), "summary / chat | files | plan", "one that was put away, too");
  assert.equal(at(W, 0), "chat | files | summary", "into the corner");
  const [top, below] = lie.placesFor(first, "summary", W, H).filter(p => p.x > 500 && !p.tall),
    edge = (top.y + top.h / 2 + below.y + below.h / 2) / 2;
  assert.equal(lie.nearest([top, below], top.x + 400, edge + 10, top), top, "a tremble doesn't change it");
  assert.equal(lie.nearest([top, below], top.x + 400, edge + 40, top), below);
});
test("with every arrangement, each place can be reached, and lies under the mouse", () => {
  for (const { arr } of READY)
    for (const id of Object.keys(lie.ISLANDS)) {
      const places = lie.placesFor(arr, id, W, H),
        hit = new Map(places.map(p => [p, 0]));
      let under = 0,
        n = 0;
      for (let x = 5; x < W; x += 20)
        for (let y = 5; y < H; y += 20) {
          const p = lie.nearest(places, x, y);
          hit.set(p, hit.get(p) + 1);
          under += x >= p.x - 5 && x <= p.x + p.w + 5 && y >= p.y - 5 && y <= p.y + p.h + 5;
          n++;
        }
      assert.ok(under / n > 0.97, `${short(arr)}, ${id}: ${under / n}`);
      for (const [p, k] of hit) assert.ok(k / n > 0.03, `${id} to ${short(p.arr)}: ${k / n}`);
    }
});
test("where there is no room, there is no place, and sharing one is asked for", () => {
  assert.deepEqual(lie.placesFor(first, "summary", 800, H).map(p => p.arr).map(short), ["summary / chat | files", "chat / summary | files", "chat | summary / files", "chat | files / summary"]); // prettier-ignore
  assert.deepEqual(
    lie.placesFor(first, "summary", W, H, true).map(p => short(p.arr)),
    ["chat+summary* | files", "chat | files+summary*"],
  );
  const hidden = lie.hiding(first, p => p.islands.includes("files"));
  assert.ok(lie.placesFor(hidden, "files", W, H).every(p => p.w > 0 && lie.visible(p.arr, "files")));
  assert.deepEqual(lie.placesFor(lie.removed(lie.removed(first, "summary", W, H), "files", W, H), "chat", W, H, true), []);
});
test("what is put away comes back where it was, and the last one stays", () => {
  for (const id of ["summary", "chat", "files"]) {
    const spot = lie.spotOf(first, id, W, H),
      less = lie.removed(first, id, W, H),
      back = lie.added(less, id, W, H, spot);
    assert.ok(less.away.includes(id));
    assert.equal(short(back), short(first), id);
    const [was, is] = [first, back].map(arr => lie.rectsOf(arr, W, H).find(r => r.p.islands.includes(id)));
    assert.ok(Math.abs(was.w - is.w) < 3 && Math.abs(was.h - is.h) < 3, `${id} is as large as before`);
  }
  assert.equal(short(lie.added(first, "plan", W, H)), "summary / chat | files | plan");
  assert.equal(short(lie.added(first, "checks", W, H)), "summary / chat | files / checks", "the checks go below the files");
  assert.equal(short(lie.added(go(first, "files", { kind: "column", col: 0 }), "checks", W, H)), "files / checks | summary / chat");
  assert.equal(short(lie.added(lie.removed(first, "files", W, H), "checks", W, H)), "summary / chat | checks", "or where there is room");
  assert.equal(short(lie.added(first, "plan", 760, 300)), "summary / chat | files+plan*", "without any room it shares a place, and not the chat's");
  const one = ["summary", "files"].reduce((arr, id) => lie.removed(arr, id, W, H), first);
  assert.equal(short(lie.removed(one, "chat", W, H)), "chat");
});
test("arrow keys go one step", () => {
  const key = (arr, id, ...ways) => short(ways.reduce((a, way) => lie.nudged(a, id, way, W, H), arr));
  assert.equal(key(first, "summary", "down"), "chat / summary | files");
  assert.equal(key(first, "summary", "down", "down", "up"), "summary / chat | files");
  assert.equal(key(first, "summary", "right"), "chat | summary | files");
  assert.equal(key(first, "summary", "right", "right"), "chat | summary / files");
  assert.equal(key(first, "summary", "right", "right", "right"), "chat | files | summary");
  assert.equal(key(first, "summary", "left"), "summary | chat | files");
  assert.equal(key(first, "files", "right", "up", "down"), short(first), "nowhere to go");
  assert.equal(key(go(first, "summary", { kind: "tab", col: 1, row: 0 }), "summary", "up"), "chat | summary / files");
});
test("the button on a line turns the two at it around, and once more turns them back", () => {
  assert.equal(short(lie.turned(first, { col: 1 })), "files | summary / chat");
  assert.equal(short(lie.turned(first, { col: 0, row: 1 })), "chat / summary | files");
  assert.deepEqual(lie.turned(lie.turned(first, { col: 1 }), { col: 1 }), first);
});
test("a line resizes the two at it, and nobody gets smaller than their smallest size", () => {
  const across = lie.lineAt(first, { col: 1 }, W, H),
    down = lie.lineAt(first, { col: 0, row: 1 }, W, H),
    [left, right] = first.columns.map(c => c.id);
  assert.deepEqual(lie.dragged(across, 100), [{ id: left, weight: 664 }, { id: right, weight: 746 }]); // prettier-ignore
  assert.deepEqual(
    [-9999, 9999].map(by => lie.dragged(across, by)[0].weight),
    [320, 990],
  );
  assert.deepEqual([0, 50, -9999, 9999].map(by => lie.dragged(down, by)), [320, 370, 120, 650].map(px => [{ id: first.columns[0].places[0].id, px }])); // prettier-ignore
  const three = lie.arrangementOf(lie.treeWith(own, go(first, "summary", { kind: "column", col: 2 }))),
    middle = lie.dragged(lie.lineAt(three, { col: 2 }, W, H), 30).map(s => s.weight);
  assert.deepEqual(middle, [373, 590, 437], "the one that isn't at the line stays as it is");
  assert.equal(lie.lineAt(first, { col: 0 }, W, H), null);
});
test("a line stays where both sides are the same size, and where it goes on from the one beside it", () => {
  const across = lie.lineAt(first, { col: 1 }, W, H),
    { marks } = across,
    [{ by }] = marks;
  assert.deepEqual(marks, [{ by: 141, why: "even" }]);
  assert.deepEqual([by - 8, by + 8, by + 9].map(n => lie.caughtBy(across, n)), [marks[0], marks[0], { by: by + 9, why: null }]); // prettier-ignore
  const two = { marks: [{ by: 0, why: "even" }, { by: 5, why: "beside" }] }; // prettier-ignore
  assert.deepEqual(
    [0, 2, 5, 9, 1].map(n => lie.caughtBy(two, n).by),
    [0, 0, 5, 5, 0],
    "the nearest one counts, and a click is no drag",
  );
  const near = lie.lineAt(lie.resized(first, across, by - 4), { col: 1 }, W, H);
  assert.deepEqual([0, 2].map(n => lie.caughtBy(near, n)), [0, 0].map(by => ({ by, why: null })), "a click close to a mark leaves it where it is"); // prettier-ignore
  assert.deepEqual(lie.lineAt(first, { col: 1 }, 800, H).marks, [], "nobody gets too small for it");
  assert.deepEqual(lie.lineAt(first, { col: 0, row: 1 }, W, 300).marks, [], "and there is none where they don't even fit");
  assert.deepEqual(lie.rectsOf(lie.resized(first, across, by), W, H).map(r => r.w), [705, 705, 705]); // prettier-ignore

  const four = go(go(first, "plan", { kind: "column", col: 2 }), "plan", { kind: "row", col: 1, row: 1 }),
    at = { col: 1, row: 1 },
    down = lie.lineAt(four, at, W, H),
    beside = down.marks.find(m => m.why === "beside"),
    after = lie.rectsOf(lie.resized(four, down, beside.by), W, H),
    top = id => after.find(r => r.p.islands.includes(id)).y;
  assert.equal(short(four), "summary / chat | files / plan");
  assert.equal(top("plan"), top("chat"));
});
test("squeezed to less than half of what it needs, an island goes away, but never the chat", () => {
  const across = lie.lineAt(first, { col: 1 }, W, H),
    down = lie.lineAt(first, { col: 0, row: 1 }, W, H);
  assert.deepEqual([lie.squeezed(across, 600), lie.squeezed(across, 700), lie.squeezed(across, -900)], [null, ["files"], null]);
  assert.deepEqual([lie.squeezed(down, -250), lie.squeezed(down, -270), lie.squeezed(down, 900)], [null, ["summary"], null]);
});
test("the chat's corner is where two lines meet, and there is none without both", () => {
  const corner = arr => {
    const at = lie.cornerOf(arr);
    return at && [at.top, at.right, at.lines];
  };
  assert.deepEqual(corner(first), [true, true, [{ col: 1 }, { col: 0, row: 1 }]]);
  assert.deepEqual(corner(lie.turned(first, { col: 1 })), [true, false, [{ col: 1 }, { col: 1, row: 1 }]]);
  assert.deepEqual(corner(lie.turned(first, { col: 0, row: 1 })), [false, true, [{ col: 1 }, { col: 0, row: 1 }]]);
  assert.equal(corner(lie.removed(first, "summary", W, H)), null);
  assert.equal(corner(lie.removed(first, "chat", W, H)), null);
});
test("a file of somebody else can't bring anything in but islands", () => {
  const odd = { columns: [{ size: { px: 1e9 }, places: [{ islands: ["chat", "chat", "evil", 3, "__proto__", "toString"], shown: "evil" }, { islands: ["chat"] }, null] }, { places: "x" }, 7] }; // prettier-ignore
  assert.deepEqual(lie.sound(odd), { columns: [{ size: { weight: 1 }, places: [{ size: { weight: 1 }, islands: ["chat"], shown: "chat" }] }], away: ["files", "summary", "plan", "checks"] }); // prettier-ignore
  for (const bad of [null, 3, {}, { columns: [] }, { columns: [{ places: [] }] }, { columns: Array(10).fill({}) }]) assert.equal(lie.sound(bad), null);
});
test("the tree has every island once, in names of its own, with the same in them", () => {
  const all = nodes(own).map(n => n.id);
  let tree = own,
    arr = first;
  for (const [id, to] of [
    ["files", { kind: "tab", col: 0, row: 0 }],
    ["plan", { kind: "column", col: 0 }],
    ["chat", { kind: "row", col: 0, row: 0 }],
  ]) {
    arr = go(arr, id, to);
    tree = lie.treeWith(tree, arr);
    const ids = nodes(tree).map(n => n.id),
      inside = id => nodes(tree).find(n => n.id === id);
    assert.equal(new Set(ids).size, ids.length, "no name twice");
    for (const { node } of Object.values(lie.ISLANDS)) {
      const { size: _s, hidden: _h, min: _m, ...was } = named(node);
      assert.deepEqual(inside(node), was, node);
    }
    assert.ok(!ids.some(i => /^(col|place|seam|stack|tabs|rail)-/.test(i) && all.includes(i)), "Herdr would give a name that it knows its old size");
    assert.equal(short(lie.arrangementOf(tree)), short(arr));
    assert.deepEqual(lie.arrangementOf(tree).away.sort(), arr.away.sort());
  }
});
test("whatever you do, nothing gets lost, and everything has its size", () => {
  let n = 42;
  const random = most => (n = (n * 1103515245 + 12345) % 2147483648) % most;
  let arr = first,
    tree = own;
  for (let i = 0; i < 3000; i++) {
    const id = Object.keys(lie.ISLANDS)[random(4)],
      wide = 800 + random(1200),
      high = 500 + random(700);
    const what = random(6);
    if (what < 2) {
      const places = lie.placesFor(arr, id, wide, high, !random(3));
      if (places.length) arr = lie.nearest(places, random(wide), random(high)).arr;
    } else if (what === 2) arr = lie.nudged(arr, id, ["left", "right", "up", "down"][random(4)], wide, high);
    else if (what === 3) arr = lie.removed(arr, id, wide, high);
    else if (what === 4) arr = lie.added(arr, id, wide, high, { col: random(5), row: random(3), alone: Boolean(random(2)), w: random(900), h: random(900) });
    else arr = lie.turned(arr, { col: Math.min(1, arr.columns.length - 1) });
    tree = lie.treeWith(tree, arr);
    const now = lie.arrangementOf(tree),
      there = now.columns.flatMap(c => c.places.flatMap(p => p.islands));
    assert.deepEqual([...there, ...now.away].sort(), ["chat", "checks", "files", "plan", "summary"]);
    assert.ok(there.length && now.columns.every(c => c.places.every(p => p.islands.includes(p.shown))));
    for (const r of lie.rectsOf(now, wide, high)) assert.ok([r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0);
    for (const s of now.columns.flatMap(c => [c.size, ...c.places.map(p => p.size)])) assert.ok(Object.values(s)[0] > 0);
    arr = now;
  }
});

test("install.py builds the same tree, so an update changes nothing", () => {
  const random = (all, n) => all[n % all.length],
    trees = [own];
  let arr = first;
  for (let i = 0; i < 40; i++) {
    const places = lie.placesFor(arr, random(Object.keys(lie.ISLANDS), i * 7), W, H, i % 4 === 3);
    if (places.length) arr = lie.nearest(places, (i * 389) % W, (i * 211) % H).arr;
    if (i % 5 === 4) arr = lie.removed(arr, random(["files", "summary", "plan", "checks"], i), W, H);
    trees.push(lie.treeWith(trees.at(-1), i % 3 ? arr : lie.hiding(arr, p => !p.islands.includes("chat") && lie.whereIs(arr, "chat"))));
  }
  const script = `import json, sys, tempfile, pathlib
import install
new = pathlib.Path("layout.json").read_bytes()
out = []
with tempfile.TemporaryDirectory() as d:
    file = pathlib.Path(d) / "BranchCanopy.json"
    for tree in json.load(sys.stdin):
        file.write_text(json.dumps(tree), encoding="utf-8")
        out.append(json.loads(install.as_arranged(new, file)))
print(json.dumps(out))`;
  const r = spawnSync(process.env.PY ?? "python3", ["-c", script], {
    input: JSON.stringify(trees),
    encoding: "utf8",
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, PYTHONPATH: `.${delimiter}mod`, PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" },
  });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), trees);
});

// --- in the window -------------------------------------------------------------------------

const still = { notify() {}, stop_propagation() {} };
function opened() {
  begin();
  state.shared = new Map([
    ["canopy.wide", (W + 20) * 2],
    ["canopy.high", H * 2],
    ["canopy.config", { repos: [], motion: "less" }],
  ]);
  state.zoom = 2;
}
test("the mouse is followed until its button is up, in the pixels of the window's zoom", () => {
  opened();
  const drag = new Drag([{ col: 0, row: 1 }]),
    move = (y, pressed_button) => drag.move({ position: { x: 0, y }, pressed_button }, still);
  move(5, "left");
  drag.start({ position: { x: 0, y: 100 } }, still);
  move(90, "left");
  move(90, "left");
  move(60, undefined);
  move(10, "left");
  assert.deepEqual(state.ran, [["layout.resize", { id: first.columns[0].places[0].id, px: 315 }]]);
  assert.equal(drag.on, false);
});
test("the corner drags both lines", () => {
  opened();
  const drag = new Drag([]);
  cornerNow(drag);
  drag.start({ position: { x: 0, y: 0 } }, still);
  drag.move({ position: { x: 200, y: 40 }, pressed_button: "left" }, still);
  assert.deepEqual(state.ran.map(([, { id: _id, ...size }]) => size), [{ weight: 664 }, { weight: 746 }, { px: 340 }]); // prettier-ignore
});
test("the button only shows while the mouse is on the line", () => {
  opened();
  for (const line of [
    { side: "columns", col: 1 },
    { side: "rows", col: 0, row: 1 },
  ]) {
    state.props = { part: "edge", ...line };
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
    assert.match(edge.render(cx).html(), /width:10px;height:10px/); // as wide as the gap, so that it is in the middle of it
  }
});
test("a click on the button puts the other order into the layout's file", async () => {
  for (const [line, want] of [
    [{ side: "columns", col: 1 }, "files | summary / chat"],
    [{ side: "rows", col: 0, row: 1 }, "chat / summary | files"],
  ]) {
    opened();
    state.props = { part: "edge", ...line };
    const edge = new Edge();
    edge.init();
    click(edge, `turn-${line.side}-${line.col}-${line.row ?? ""}`);
    await herdr();
    assert.equal(short(arrangement()), want);
  }
  state.zoom = 1;
});
