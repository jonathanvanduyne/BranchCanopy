// Run: node --test tests/*.mjs. The header with several repositories, in each of its three ways, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { Strip } = await import("../mod/strip.js"),
  { New } = await import("../mod/new.js"),
  { More } = await import("../mod/more.js"),
  { Stuck } = await import("../mod/stuck-view.js"),
  { nextPage } = await import("../mod/next.js"),
  { theme } = await import("../mod/theme.js"),
  { REPO_HEADERS } = await import("../mod/defaults.js"),
  { assignColors, fullName, headerHeight, hold, repoOf, worktrees } = await import("../mod/data.js");

const tree = (repo, branch) => ({ path: `/w/${repo}/${branch}`, branch, tickets: [], dirty: 0, active: 1 }),
  ZOO = { zoo: ["disco", "sloth", "llama", "login"], cafe: ["milk", "login"], stars: ["comet", "login"], shed: [] };
/** `here`: the worktree you are in, `asking`: those where the AI tool waits for an answer. */
function set(style, { repos = ZOO, here = "/w/cafe/milk", asking = [], more = {} } = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: Object.keys(repos).map(r => `/code/${r}`), repo_header: style },
      "canopy.local": {
        repos: Object.entries(repos).map(([r, all]) => ({ path: `/code/${r}`, name: r, default: "main", host: "github", worktrees: all.map(b => tree(r, b)) })),
      },
      "canopy.remote": { prs: [], reviews: [], ended: [] },
      ...more,
    }),
  );
  state.spaces = worktrees().map(w => ({
    id: w.path,
    name: w.branch,
    folder: w.path,
    active: w.path === here,
    status: asking.includes(w.path) ? "blocked" : "idle",
    tabs: [],
  }));
  state.overlays = [];
  state.ran = [];
  state.props = {};
}
const strip = (width = 1440) => Object.assign(new Strip(), { width, offset: 0, top: 8, error: null }),
  /** What can be pressed in it. */
  ids = s => {
    state.clicks.clear();
    s.render().html();
    return [...state.clicks.keys()];
  },
  cards = list => list.filter(id => id.startsWith("wt-/")).map(id => id.slice(3)),
  dots = list => list.filter(id => id.startsWith("dot-")).map(id => id.slice(4));

test("folded: every repository keeps its place, one is open, and the others have a dot for each worktree", () => {
  for (const here of ["/w/cafe/milk", "/w/stars/login"]) {
    set("fold", { here });
    const all = ids(strip()),
      repo = here.split("/")[2];
    assert.deepEqual(
      Object.keys(ZOO).filter(r => all.includes(`strip-repo-/code/${r}`)),
      Object.keys(ZOO).filter(r => r !== repo),
      "the one you are in is open already",
    );
    assert.ok(cards(all).length && cards(all).every(p => p.startsWith(`/w/${repo}/`)));
    assert.equal(dots(all).length, 8 - ZOO[repo].length);
    assert.ok(all.includes(`strip-new-/code/${repo}`));
  }
});
test("a click on a dot goes there, one on a name opens that repository until you go somewhere", () => {
  set("fold");
  const s = strip();
  click(s, "dot-/w/zoo/login");
  assert.deepEqual(state.ran, [["space.select", { id: "/w/zoo/login" }]]);
  click(s, "strip-repo-/code/stars");
  assert.deepEqual(cards(ids(s)).sort(), ["/w/stars/comet", "/w/stars/login"]);
  assert.ok(dots(ids(s)).includes("/w/cafe/milk"), "the one you are in is a dot meanwhile");
  click(s, "strip-repo-/code/stars");
  assert.ok(cards(ids(s)).includes("/w/cafe/milk"));
  click(s, "strip-repo-/code/shed");
  click(s, "strip-new-/code/shed");
  assert.deepEqual([state.overlays.at(-1).props.part, state.overlays.at(-1).props.repo], ["new", "/code/shed"]);
  for (const space of state.spaces) space.active = space.id === "/w/zoo/disco";
  assert.ok(cards(ids(s)).includes("/w/zoo/disco"), "going somewhere shows where you are");
});
test("whatever needs you is in sight, in every way and at every width", () => {
  const asking = ["/w/zoo/login", "/w/stars/comet", "/w/cafe/login"];
  for (const style of Object.keys(REPO_HEADERS))
    for (const width of [700, 760, 900, 1000, 1200, 1440, 1800, 2400]) {
      set(style, { asking });
      const s = strip(width),
        html = s.render().html(),
        all = ids(s);
      const listed = id => {
        state.overlays = [];
        click(s, id);
        return state.overlays.at(-1)?.props.names ?? [];
      };
      const reach = [...cards(all), ...dots(all), ...all.filter(id => /^strip-(calls-|others$|more$|next-all$|rest-)/.test(id)).flatMap(listed)];
      for (const path of asking) assert.ok(reach.includes(path), `${style}, ${width} wide: ${path} can't be found`);
      assert.doesNotMatch(html, /NaN|undefined/);
    }
});
test("a number behind which one needs you says so", () => {
  const zoo = Array.from({ length: 12 }, (_, i) => `z${String(i).padStart(2, "0")}`);
  set("rows", { repos: { zoo, cafe: ["milk"] }, asking: zoo.map(b => `/w/zoo/${b}`) });
  assert.match(strip(1800).render().html(), /4 more worktrees\n4 of them need you/);
  set("rows", { repos: { zoo, cafe: ["milk"] } });
  assert.doesNotMatch(strip(1800).render().html(), /of them need/);
});
test("two rows: the names never move, and the header is as high as they need", () => {
  set("rows");
  assert.equal(headerHeight(), 93);
  const s = strip();
  s.high = 49;
  s.fit();
  s.fit();
  assert.deepEqual(state.ran, [["layout.resize", { id: "strip", px: 93 }]], "asked for once");
  const row = () => {
      const html = s.render().html();
      return Object.keys(ZOO).map(r => Number(html.match(new RegExp(`left:([\\d.]+)px;top:8px;[^>]*>(?:<[^>]*>)*?${r}<`))?.[1]));
    },
    before = row();
  assert.ok(
    before.every((x, i) => i === 0 || x > before[i - 1]),
    String(before),
  );
  click(s, "strip-repo-/code/zoo");
  assert.deepEqual(row(), before);
  assert.equal(cards(ids(s)).length, 4);
  click(s, "wt-new");
  assert.equal(state.overlays.at(-1).props.repo, "/code/zoo");
  set("rows", { repos: { zoo: ["disco"] } });
  assert.equal(headerHeight(), 49, "one repository has one row");
});
test("next up: leads to what needs you elsewhere, where the AI tool stands still first", () => {
  set("next", { asking: ["/w/stars/comet"], more: { "canopy.turns": { "/w/zoo/sloth": 1 } } });
  const s = strip();
  assert.match(s.render().html(), /Next up[^]*comet/);
  click(s, "strip-next");
  assert.deepEqual(state.ran, [["space.select", { id: "/w/stars/comet" }]]);
  click(s, "strip-next-all");
  assert.deepEqual(state.overlays.at(-1).props.names.sort(), ["/w/stars/comet", "/w/zoo/sloth"]);
  set("next");
  assert.match(strip().render().html(), /Nothing else needs you/);
});
test("with one repository all three are the header as it was", () => {
  const html = Object.keys(REPO_HEADERS).map(style => {
    set(style, { repos: { zoo: ["disco", "sloth"] }, here: "/w/zoo/disco" });
    return strip().render().html();
  });
  assert.match(html[0], /From[^]*New Worktree/);
  assert.ok(html.every(h => h === html[0]));
});
test("the repository is named wherever a worktree could be taken for another one", () => {
  set("fold");
  const login = worktrees().find(w => w.path === "/w/cafe/login");
  assert.deepEqual([repoOf(login), fullName(login)], ["cafe", "login in cafe"]);
  assert.match(nextPage(theme()).html(), />login<[^]*>zoo<[^]*>login<[^]*>cafe</);
  hold(login);
  const held = new Stuck();
  held.init(null, cx);
  assert.match(held.render().html(), />login<[^]*>cafe</);
  state.props = { overlay: "1", names: ["/w/zoo/login", "/w/cafe/login"], x: 0 };
  const list = new More();
  list.init(null, cx);
  assert.match(list.render().html(), />zoo<[^]*>cafe</);
  set("fold", { repos: { zoo: ["login"] } });
  assert.deepEqual([repoOf(worktrees()[0]), fullName(worktrees()[0])], [null, "login"]);
});
test("a new worktree gets a color that no other one of its repository has, and then none of the open ones", () => {
  set("fold", { repos: { zoo: ["a", "b", "c"], cafe: ["d", "e"] } });
  state.spaces = state.spaces.filter(s => s.id !== "/w/zoo/c");
  assignColors(worktrees());
  const colors = state.shared.get("canopy.colors"),
    of = r => Object.entries(colors).flatMap(([p, c]) => (p.startsWith(`/w/${r}/`) ? [c] : []));
  assert.equal(new Set(of("zoo")).size, 3);
  assert.equal(new Set(Object.values(colors)).size, 5);
});
test("New Worktree has a row for the repository, and a list when there are many", () => {
  const dialog = repos => {
    set("fold", { repos });
    state.props = { overlay: "1", part: "new", repo: "/code/cafe" };
    const d = new New();
    d.init(null, cx);
    return d;
  };
  const d = dialog(ZOO);
  click(d, "repo-/code/stars");
  assert.equal(d.repo, "/code/stars");
  assert.ok(!dialog({ cafe: [] }).render().html().includes(">In<"));
  assert.ok(
    dialog({ ...ZOO, moon: [], sun: [] })
      .render()
      .html()
      .includes("new-into") || state.unfolded !== undefined,
  );
});
