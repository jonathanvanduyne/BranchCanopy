// Run: node --test tests/*.mjs. The order of the cards, whose work a worktree is, and what a pull request that is over or changed says, with
// design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { state, themeFrom } from "../design/draw.mjs";
import { endOf, newOf, ordered } from "../mods/canopy/order.js";
const { endedOf, inOrder, nameOf, ownerOf, unsure, waitsForYou } = await import("../mods/canopy/data.js"),
  { Strip } = await import("../mods/canopy/strip.js"),
  { openIn } = await import("../mods/canopy/todo.js");

const tree = (name, more = {}) => ({ path: `/w/${name}`, branch: name, head: name, tickets: [], dirty: 0, repo: "/shop", ...more });
function set(trees, remote = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../mods/canopy/theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"] },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", host: "github", slug: "a/shop", worktrees: trees }] },
      "canopy.remote": { prs: [], reviews: [], ended: [], heads: [], ...remote },
    }),
  );
  state.spaces = [];
  state.props = {};
}
const over = (branch, more = {}) => ({ repo: "/shop", branch, number: 8, state: "merged", later: 0, mine: true, ...more });

test("your work comes first, then reviews, then what is merged, each by ticket number", () => {
  const card = (path, key, more = {}) => ({ w: { path }, tickets: key ? [key] : [], title: path, ...more });
  const cards = [
    card("merged", "AB-1", { ended: { later: 0 } }),
    card("none-b"),
    card("ten", "AB-10"),
    card("review", "AB-2", { owner: "ann" }),
    card("again", "AB-3", { ended: { later: 2 } }),
    card("none-a"),
    card("nine", "AB-9"),
  ];
  const names = list => ordered(list).map(c => c.title);
  assert.deepEqual(names(cards), ["again", "nine", "ten", "none-a", "none-b", "review", "merged"]);
  assert.deepEqual(names([...cards].reverse()), names(cards));
  assert.deepEqual(names([card("z", "a/b#12"), card("y", "x.atlassian.net/AB-2"), card("x", "a/b#3")]), ["x", "z", "y"]);
});
test("a worktree on no branch is a teammate's when its commit is of their pull request", () => {
  const loose = tree("x", { branch: null, head: "c1", path: "/w/review-copy" }),
    head = { repo: "/shop", commit: "c1", number: 90, branch: "slide", author: "ann", mine: false };
  set([loose], { heads: [head] });
  assert.deepEqual([ownerOf(loose), nameOf(loose), unsure(loose), waitsForYou(loose)], ["ann", "#90 slide", false, true]);
  set([loose], { heads: [{ ...head, mine: true }] });
  assert.deepEqual([ownerOf(loose), waitsForYou(loose)], [null, false]);
  set([loose]);
  assert.deepEqual([ownerOf(loose), nameOf(loose), waitsForYou(loose)], [null, "review-copy", true], "nobody knows: yours to commit in, but the AI tool asks");
});
test("a merged pull request shows on the card and in its order, until there is a new one", () => {
  const [a, b] = [tree("1-a"), tree("2-b")];
  set([a, b], { ended: [over("1-a")] });
  assert.equal(endedOf(a).number, 8);
  assert.deepEqual(
    inOrder([a, b]).map(w => w.branch),
    ["2-b", "1-a"],
  );
  const html = Object.assign(new Strip(), { width: 1400, offset: 0 }).render().html();
  assert.match(html, />Merged</);
  assert.match(html, /#8 is merged/);
  set([a, b], { ended: [over("1-a")], prs: [{ repo: "/shop", branch: "1-a", number: 9, needs: [], unresolved: [], title: "t", url: "u" }] });
  assert.equal(endedOf(a), null);
});
test("how it is said", () => {
  assert.deepEqual(endOf(over("x", { later: 2 })), ["Merged", "#8 is merged, and 2 commits came after that"]);
  assert.deepEqual(endOf(over("x", { state: "closed" })), ["Closed", "#8 was closed without merging"]);
  assert.deepEqual(newOf({ count: 1 }), ["1 new", "1 new commit since your review"]);
  assert.deepEqual(newOf({ count: 40, more: true }), ["40+ new", "40+ new commits since your review"]);
  assert.equal(newOf({ count: 0, rewritten: true })[0], "Rewritten");
  assert.equal(newOf(null), null);
});
test("new commits after your review are something to do, instead of the first review", () => {
  const pr = { mine: false, asked: true, author: "ann", needs: [], url: "u" },
    rows = pr => openIn(pr, [], String, { accent: "#111111", negative: "#222222", warning: "#333333" }).rows.map(r => [r.title, r.url]);
  assert.deepEqual(rows({ ...pr, since: { count: 3, url: "u/files/a..b" } }), [["Look at 3 new commits", "u/files/a..b"]]);
  assert.deepEqual(rows({ ...pr, asked: false, since: null }), []);
  assert.equal(rows(pr)[0][0], "Review ann's pull request");
});
