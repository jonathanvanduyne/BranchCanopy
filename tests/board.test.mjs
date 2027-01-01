// Run: node --test tests/*.mjs. The plan board, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
import { boardOf, foldsOf, measured } from "../mod/arrange.js";
const { Board, placed, showBoard, DIAGRAM } = await import("../mod/board.js"),
  { Plans, against, asText, byFolder, changedIn, planOf } = await import("../mod/plans.js"),
  { current } = await import("../mod/data.js"),
  { fold } = await import("../mod/focus.js");

const find = (node, id) => (node.id === id ? node : (node.children ?? []).map(c => find(c, id)).find(Boolean));
function herdr() {
  for (const [command, { id }] of state.ran.splice(0)) if (command.startsWith("layout.")) find(state.layout, id).hidden = command === "layout.hide";
}
const PLAN = {
  title: "Sleepy penguins",
  files: [
    { path: "src/worm.ts", change: "add", why: "The worm" },
    { path: "src/disco.ts", change: "edit" },
    { path: "src/moves.ts", change: "rename", from: "src/dance.ts" },
    { path: "old.ts", change: "remove" },
  ],
  steps: [
    { text: "Add it", state: "done" },
    { text: "Test it", state: "doing" },
  ],
  tables: [
    { name: "Penguin", columns: [{ name: "id", key: "primary", type: "int" }] },
    { name: "Move", change: "add", columns: [{ name: "id" }, { name: "penguin_id", key: "foreign", change: "add" }] },
  ],
  links: [
    { from: "Penguin", to: "Move", kind: "1-n" },
    { from: "Move", to: "Move", kind: "1-1" },
  ],
  questions: ["Alone?"],
  decisions: [],
  risks: ["Too small a floor"],
};
function set({ plan = PLAN, files = [], all = [], wide = 1600, config = {} } = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
  state.layout = JSON.parse(readFileSync(new URL("../layout.json", import.meta.url), "utf8"));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"], ...config },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", worktrees: [{ path: "/w/a", branch: "a", tickets: [], dirty: 0 }] }] },
      "canopy.remote": { prs: [], reviews: [], ended: [] },
      "canopy.plans": plan ? { "/w/a": plan } : {},
      "canopy.git": { root: "/w/a", files, all },
      "canopy.wide": wide,
    }),
  );
  state.spaces = [{ id: "a", name: "a", folder: "/w/a", active: true, tabs: [] }];
  state.agents = [];
  state.ran = [];
}
const board = () => {
  const b = new Board();
  b.init(null, cx);
  return b;
};

test("the plan next to what git says", () => {
  const got = against(PLAN.files, [
    { path: "src/worm.ts", status: "A" },
    { path: "src/moves.ts", status: "A" },
    { path: "src/dance.ts", status: "D" },
    { path: "old.ts", status: "M" },
    { path: "else.ts", status: "M" },
  ]);
  assert.deepEqual(
    got.files.map(f => [f.path, f.done]),
    [
      ["src/worm.ts", true],
      ["src/disco.ts", false],
      ["src/moves.ts", true],
      ["old.ts", false],
    ],
  );
  assert.deepEqual(got.extra, [{ path: "else.ts", status: "M" }], "the old name of a renamed file belongs to the plan");
  assert.equal(against(PLAN.files, [{ path: "src/moves.ts", status: "A" }]).files[2].done, false, "the old one is still there");
});
test("what isn't committed counts over what the branch did, and only for the worktree that shows", () => {
  set({ files: [{ path: "a", status: "D" }], all: [{ path: "a", status: "A" }, { path: "b", status: "M" }] }); // prettier-ignore
  assert.deepEqual(changedIn({ path: "/w/a" }), [
    { path: "a", status: "D" },
    { path: "b", status: "M" },
  ]);
  assert.equal(changedIn({ path: "/w/b" }), null);
});
test("files stand in their folders, the ones at the top first", () => {
  assert.deepEqual(
    byFolder(PLAN.files).map(({ folder, files }) => [folder, files.length]),
    [
      ["", 1],
      ["src/", 3],
    ],
  );
});
test("each line of the diagram has a lane of its own, and ends at its tables", () => {
  const { at, lines, left, height } = placed(PLAN.tables, PLAN.links);
  assert.equal(new Set(lines.map(l => l.x)).size, 2);
  assert.ok(lines.every(l => l.x < left - 9));
  assert.deepEqual([lines[0].start, lines[0].end], [DIAGRAM.head / 2, at.get("Move").y + DIAGRAM.head / 2]);
  assert.ok(lines[1].end > lines[1].start && lines[1].end < height, "a table that leads to itself");
  assert.deepEqual(placed([], []), { at: new Map(), lines: [], left: 0, height: 0 });
});
test("the board shows, makes room in a narrow window, and says what it is for when there is no plan", () => {
  set({ wide: 1200 });
  showBoard();
  herdr();
  assert.deepEqual([boardOf(state.layout), foldsOf(state.layout).files], [true, true]);
  set({ plan: null });
  showBoard();
  herdr();
  assert.deepEqual([boardOf(state.layout), foldsOf(state.layout).files], [true, false]);
  assert.match(board().render().html(), /What is going to be built[^]*Ask Claude for a plan/);
  const with_ = measured(state.layout, 1600, 900).room.wide;
  showBoard(false);
  herdr();
  assert.equal(measured(state.layout, 1600, 900).room.wide - with_, 390, "a drag counts with the room that is left");
  assert.match(board().render().html(), /^<div[^>]*><\/div>$/);
});
test("it draws all of a plan, and what changed besides", () => {
  set({ files: [{ path: "src/worm.ts", status: "A" }, { path: "else.ts", status: "M" }] }); // prettier-ignore
  showBoard(true);
  herdr();
  const b = board(),
    html = b.render().html();
  for (const words of [
    "Sleepy penguins",
    "Steps, 1 of 2 done",
    "Files, 1 of 4 done",
    "was src/dance.ts",
    "Changed, but not planned",
    "Penguin",
    "penguin_id",
    "Alone?",
    "Too small a floor",
  ])
    assert.ok(html.includes(words), words);
  assert.ok(!html.includes("Decided"), "an empty part isn't there");
  click(b, "board-file-src/worm.ts");
  assert.deepEqual([state.shared.get("canopy.open")["/w/a"].path, state.shared.get("canopy.open")["/w/a"].mode], ["src/worm.ts", "branch"]);
  state.clicks.clear();
  b.render().html();
  assert.ok(!state.clicks.has("board-file-src/moves.ts"), "one that isn't there yet can't be opened");
  click(b, "board-files");
  assert.ok(!b.render().html().includes("was src/dance.ts"));
  set({ all: [{ path: "x", status: "M" }], plan: { ...PLAN, files: [] } });
  showBoard(true);
  herdr();
  assert.ok(!board().render().html().includes("not planned"), "without files in the plan nothing can be beside it");
});
test("the plan can be copied as text", () => {
  const text = asText(PLAN);
  assert.match(text, /^# Sleepy penguins\n\n## Steps\n\n- \[x\] Add it\n- \[ \] Test it\n/);
  assert.match(text, /- `src\/moves.ts` was `src\/dance.ts`/);
  assert.ok(!text.includes("Decided"));
});
test("a new plan shows by itself only while the chat has the window", async () => {
  for (const alone of [true, false]) {
    set({ plan: null });
    if (alone) fold({ files: true, summary: true });
    herdr();
    const plans = new Plans(),
      look = async () => {
        await plans.look({ ...cx, spawn: async fn => fn(cx) });
        await new Promise(done => setTimeout(done, 5));
      };
    state.exec = () => ({ code: 0, stdout: "null", stderr: "" });
    state.files = { "/app/canopy-data/plans.json": "{}" };
    await look();
    state.files = { "/app/canopy-data/plans.json": JSON.stringify({ "/w/a": { ...PLAN, at: 5 } }) };
    await look();
    assert.equal(planOf(current()).title, "Sleepy penguins");
    herdr();
    assert.equal(boardOf(state.layout), alone);
  }
  state.exec = null;
  state.files = {};
});
test("turned off, there is no plan", () => {
  set({ config: { plan_board: false } });
  assert.equal(planOf(current()), null);
});
