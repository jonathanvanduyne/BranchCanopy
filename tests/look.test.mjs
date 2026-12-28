// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { mergeLook } from "../mod/look.js";

const source = fs.readFileSync(new URL("../mod/todo.js", import.meta.url), "utf8")
  .replace(/^import .*$/m, "const prPage = () => '', ticketName = k => k, ticketOf = k => globalThis.tickets?.[k], ticketUrl = () => '';");
const { TALK, openOn } = await import("data:text/javascript," + encodeURIComponent(source));
const COLORS = { blocked: "red", working: "yellow", accent: "blue" };
const comment = { id: "c1", kind: "thread", author: "sam", text: "rename this", url: "u", at: "2026-12-28", path: "a.ts", line: 3 };
const pull = more => ({ number: 1, mine: true, needs: [], unresolved: [], checks: {}, reviewers: [{ name: "x", state: "ASKED" }], tickets: [], base: "main", ...more });
const badge = (pr, own = []) => { const { count, color, words } = openOn(pr, own, COLORS); return { count, color, words }; };

test("a comment that waits for a reply counts once, in the color of comments", () => {
  assert.deepEqual(badge(pull({ needs: [comment], unresolved: [comment] })), { count: 1, color: TALK, words: "1 unresolved comment" });
});
test("a comment and something else to do are added up, in red", () => {
  assert.deepEqual(badge(pull({ needs: [comment], unresolved: [comment], conflict: true })), { count: 2, color: "red", words: "1 unresolved comment, 1 more to do" });
});
test("only something to do keeps the to-do's color", () => {
  assert.deepEqual(badge(pull({ conflict: true })), { count: 1, color: "yellow", words: "1 to do" });
  assert.equal(badge(pull()).count, 0);
});
test("a ticket's comment counts once too", () => {
  globalThis.tickets = { "AB-1": { needs: [{ ...comment, id: "j1" }], status: "In Progress" } };
  assert.equal(badge(pull(), ["AB-1"]).count, 1);
});
test("a repository that failed keeps its last pull requests, the others are renewed", () => {
  const before = { me: "me", prs: [{ repo: "/a", number: 1 }, { repo: "/b", number: 2 }], reviews: [{ repo: "/a", number: 3 }] };
  const got = mergeLook(before, { me: null, error: "no", failed: ["/a"], prs: [{ repo: "/b", number: 4 }], reviews: [], tracker: "ok" });
  assert.deepEqual(got.prs.map(p => p.number), [1, 4]);
  assert.deepEqual([got.reviews.length, got.me, got.error, got.tracker], [1, "me", "no", "ok"]);
  assert.deepEqual(mergeLook(before, { me: "me", error: null, failed: [], prs: [], reviews: [] }).prs, []);
  assert.deepEqual(mergeLook(undefined, { me: "me", error: "no", failed: ["/a"], prs: [], reviews: [] }).prs, []);
});
