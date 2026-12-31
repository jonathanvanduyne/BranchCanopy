// Run: node --test tests/*.mjs. The cards that don't fit in the header, and the mark that says it is your turn, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { Strip, fitting, shares } = await import("../mods/canopy/strip.js"),
  { More } = await import("../mods/canopy/more.js"),
  { theme } = await import("../mods/canopy/theme.js"),
  { nextPage } = await import("../mods/canopy/next.js"),
  { kept } = await import("../mods/canopy/kept.js");

const names = "abcdefghij".split("");
function set(more = {}, active = "a") {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../mods/canopy/theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"] },
      "canopy.local": {
        repos: [
          { path: "/shop", name: "shop", default: "main", host: "github", worktrees: names.map(n => ({ path: `/w/${n}`, branch: n, tickets: [], dirty: 0 })) },
        ],
      },
      ...more,
    }),
  );
  state.spaces = names.map(n => ({ id: n, name: n, folder: `/w/${n}`, active: n === active, tabs: [] }));
  state.overlays = [];
  state.ran = [];
  state.unfolded = true;
}
const strip = width => Object.assign(new Strip(), { width, offset: 0, error: null });

test("as many cards as fit, and always the one you are in", () => {
  const cards = names.map(path => ({ path })),
    paths = list => list.map(c => c.path).join("");
  assert.deepEqual(fitting(cards, 9, 10, "a").map(paths), ["abcdefghij", ""]);
  assert.deepEqual(fitting(cards, 3, 4, "b").map(paths), ["abc", "defghij"]);
  assert.deepEqual(fitting(cards, 3, 4, "h").map(paths), ["abh", "cdefgij"]);
  assert.deepEqual(fitting(cards, 0, 0, "h").map(paths), ["h", "abcdefgij"]);
  assert.deepEqual(fitting(cards, 3, 4, undefined).map(paths), ["abc", "defghij"]);
});
test("cards that get narrower fill the room, and no more than that", () => {
  const sum = list => Math.round(list.reduce((a, b) => a + b, 0));
  assert.deepEqual(shares([220, 300], 1000), [220, 300]);
  const got = shares([210, 220, 400, 440], 1000);
  assert.equal(sum(got), 1000);
  assert.ok(Math.min(...got) >= 210 && got[3] > got[2]);
  assert.deepEqual(shares([200, 200], 100), [210, 210], "never less than that: then the row scrolls");
  assert.deepEqual(shares([], 100), []);
  const own = shares([300, 300, 300, 300], 1000, 1);
  assert.deepEqual([own[1], sum(own)], [300, 1000], "the card you are in has its whole name");
  assert.deepEqual(shares([300, 300], 450, 0), [240, 210]);
});
test("the button has the number of cards that are hidden, at every width", () => {
  set();
  for (const width of [700, 1000, 1400, 1800, 2300, 3000]) {
    const html = strip(width).render().html(),
      shown = names.filter(n => html.includes(`/w/${n}"`) || html.includes(`>${n}<`)).length,
      more = Number(/>(\d+) more</.exec(html)?.[1] ?? 0);
    assert.equal(shown + more, names.length, `${width} wide`);
  }
});
test("it is red while a hidden card waits for you, and opens the list of them", () => {
  set();
  assert.doesNotMatch(strip(1000).render().html(), /one waits for you/);
  state.spaces[9].status = "blocked";
  const s = strip(1000);
  assert.match(s.render().html(), /one waits for you/);
  click(s, "strip-more");
  const { part, names: hidden } = state.overlays.at(-1).props;
  assert.equal(part, "more");
  assert.ok(hidden.includes("/w/j") && !hidden.includes("/w/a"));
  state.props = { overlay: "1", names: hidden, x: 0 };
  const list = new More();
  list.init(null, cx);
  assert.match(list.render().html(), /is asking you something/);
  click(list, `more-${hidden.indexOf("/w/j")}`);
  assert.deepEqual(state.ran, [["space.select", { id: "j" }]]);
});
test("a click takes the mark off a card", () => {
  set({ "canopy.turns": { "/w/a": 1 } });
  const s = strip(1400);
  assert.match(s.render().html(), />Your turn</);
  click(s, "turn-/w/a");
  assert.deepEqual(kept.turns.get(), {});
  assert.doesNotMatch(s.render().html(), />Your turn</);
});
test("with no worktree open, the viewer says what needs you first, with a button for each", () => {
  const over = { repo: "/shop", branch: "c", number: 7, state: "merged", url: "https://x/7", later: 0 };
  set({ "canopy.turns": { "/w/b": 1 }, "canopy.remote": { prs: [], reviews: [], ended: [over] } }, null);
  state.spaces = [{ id: "j", name: "j", folder: "/w/j", active: false, status: "blocked", tabs: [] }];
  const page = { render: () => nextPage(theme()) },
    html = page.render().html();
  assert.match(html, /2 worktrees need you/);
  assert.match(html, /Needs you[^]*is finished and waits for you[^]*is asking you something[^]*In progress[^]*Done[^]*#7 is merged/);
  click(page, "next-go-/w/j");
  assert.deepEqual(state.ran, [["space.select", { id: "j" }]]);
  click(page, "next-go-/w/c");
  assert.deepEqual([state.overlays.at(-1).props.part, state.overlays.at(-1).props.path], ["remove", "/w/c"]);
  set({ "canopy.remote": { prs: [], reviews: [], ended: [] } }, null);
  assert.match(page.render().html(), /All clear/);
});
test("it is only all clear when nothing waits anywhere", () => {
  const page = () => nextPage(theme()).html(),
    review = { repo: "/shop", branch: "theirs", number: 5, title: "Theirs", author: "ann", url: "u5" },
    pull = { repo: "/shop", branch: "loose", number: 6, title: "Mine", url: "u6", mine: true, tickets: [], unresolved: [], reviewers: [], checks: {} };
  set({ "canopy.aside": { "/w/b": { branch: "b", aside: true }, "/w/c": { branch: "c", aside: true } } }, null);
  assert.match(page(), /All clear/);
  assert.doesNotMatch(page(), /next-go|on hold/);
  state.spaces[1].status = "blocked";
  assert.match(page(), /1 worktree needs you[^]*is asking you something, on hold/);
  set({ "canopy.remote": { prs: [], ended: [], reviews: [review] } }, null);
  assert.match(page(), /1 review waits for you/);
  const waits = { id: "c1", kind: "thread", author: "ann", text: "Rename it", url: "u", at: "2026-12-28T10:00:00Z", path: "a.ts", line: 3 };
  set({ "canopy.remote": { prs: [{ ...pull, needs: [waits] }], ended: [], reviews: [] } }, null);
  assert.match(page(), /1 pull request needs you[^]*loose/);
});
test("one rule says what needs you, for the button and for the first screen", () => {
  const since = { count: 2, url: "u" };
  for (const more of [
    { "canopy.turns": { "/w/j": 1 } },
    { "canopy.remote": { prs: [], ended: [], reviews: [{ repo: "/shop", branch: "j", number: 5, title: "x", author: "ann", url: "u5", since }] } },
  ]) {
    set(more);
    assert.match(strip(1000).render().html(), /one waits for you/);
    assert.match(nextPage(theme()).html(), /1 worktree needs you/);
  }
});
