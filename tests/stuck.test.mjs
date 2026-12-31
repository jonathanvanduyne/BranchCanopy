// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULTS } from "../mod/defaults.js";
import { decide, isAside, pruned, signs } from "../mod/stuck.js";

const NOW = Date.parse("2026-12-29T00:00:00Z"),
  DAYS = n => (NOW - n * 86400000) / 1000;
const w = { path: "/w", branch: "AB-1-x", active: DAYS(1) };
const find = (pr = null, tickets = [], tree = w, more = {}) =>
  signs(tree, pr, tickets, { labels: DEFAULTS.stuck_labels, days: DEFAULTS.stale_days, now: NOW, ticketUrl: k => `t/${k}`, ...more }).map(s => s.id);

test("a label that says so holds a pull request up, however it is written", () => {
  for (const label of ["do-not-merge", "DO NOT MERGE", "status: blocked", "DNM"]) assert.deepEqual(find({ labels: [label] }), [`label:${label}`]);
  assert.deepEqual(find({ labels: ["unblocked", "merge", "enhancement"] }), []);
  assert.deepEqual(find({ labels: ["wait"] }, [], w, { labels: ["Wait", ""] }), ["label:wait"]);
});
test("so do conflicts, and a ticket that is blocked or on hold", () => {
  assert.deepEqual(find({ conflict: true, base: "main" }), ["conflict"]);
  assert.deepEqual(find(null, [["AB-1", { status: "In Progress", category: "indeterminate", blockers: [{ key: "AB-9" }] }]]), ["blocker:AB-1:AB-9"]);
  assert.deepEqual(find(null, [["AB-1", { status: "On Hold", category: "indeterminate" }]]), ["held:AB-1"]);
  assert.deepEqual(
    find(null, [
      ["AB-1", { status: "Unblocked", category: "indeterminate" }],
      ["AB-2", { error: "not found" }],
    ]),
    [],
  );
});
test("stale is when nothing happened here nor on the pull request", () => {
  const old = { ...w, active: DAYS(20) };
  assert.deepEqual(find(null, [], old), [`stale:${old.active * 1000}`]);
  assert.deepEqual(find({ at: "2026-12-27T00:00:00Z" }, [], old), []);
  assert.deepEqual(find(null, [], old, { days: 0 }), []);
  assert.deepEqual(find(null, [], { path: "/w", branch: "x" }), []); // it isn't known when
});
test("On hold counts for the branch you put there, and nothing is left of it afterwards", () => {
  const kept = decide({}, w, true);
  assert.ok(isAside(kept, w));
  assert.ok(!isAside(kept, { ...w, branch: "other" }));
  assert.ok(!isAside(decide(kept, w, false), w));
  assert.ok(!isAside(undefined, w));
  assert.deepEqual(decide(kept, w, false), {});
});
test("a new worktree in the same folder doesn't start out of sight", () => {
  const kept = decide(decide({}, w, true), { path: "/v", branch: "b" }, true);
  assert.deepEqual(Object.keys(pruned(kept, [w])), ["/w"]);
});
test("what is on hold stays so while its repository is off the list", () => {
  const mine = { ...w, repo: "/r" },
    kept = decide({}, mine, true);
  assert.deepEqual(pruned(kept, [], []), kept, "the repository was taken off the list");
  assert.deepEqual(pruned(kept, [mine], ["/r"]), kept, "it is back");
  assert.deepEqual(pruned(kept, [], ["/r"]), {}, "the worktree itself is gone");
  assert.equal(pruned(decide({}, w, true), [mine], ["/r"])["/w"].repo, "/r", "one from before that was noted learns it");
});
