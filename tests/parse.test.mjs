// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { carry, drawable, tabbed } from "../mod/columns.js";
import { MAX_HITS, PER_FILE, ancestors, diffRows, find, parseHits, parseStatus, untab } from "../mod/parse.js";
import { ago, checksOf, holding, prPage, reviewOf, stateOf, ticketName } from "../mod/pulls.js";

test("git status: staged, unstaged, new, deleted and conflicts, with their line counts", () => {
  const got = parseStatus("M  a\0 M b\0MM c\0?? new file\0 D gone\0UU both\0", "3\t1\ta\0-\t-\tb\0");
  assert.deepEqual(got.map(f => [f.path, f.status, f.staged, f.unstaged]), [["a", "M", true, false], ["b", "M", false, true], ["c", "M", true, true], ["new file", "A", false, true], ["gone", "D", false, true], ["both", "U", false, false]]);
  assert.deepEqual([got[0].add, got[0].del, got[1].binary, got[3].fresh, got[5].conflict], [3, 1, true, true, true]);
});
test("git grep: hits by file, and whether a file may hold more", () => {
  const line = (path, n, text) => [path, n, text].join("\0");
  const got = parseHits([line("a", 1, "\tone"), line("b", 2, "two"), line("a", 9, "three"), ""].join("\n"));
  assert.deepEqual(got, { files: [{ path: "a", hits: [{ line: 1, text: "one" }, { line: 9, text: "three" }], more: false }, { path: "b", hits: [{ line: 2, text: "two" }], more: false }], count: 3 });
  assert.equal(parseHits(Array.from({ length: PER_FILE }, (_, i) => line("a", i, "x")).join("\n")).files[0].more, true);
  assert.equal(parseHits(Array.from({ length: MAX_HITS + 5 }, (_, i) => line(`f${i}`, 1, "x")).join("\n")).count, MAX_HITS);
});
test("a diff's rows carry the old and the new line numbers", () => {
  assert.deepEqual(diffRows(["@@ -3,2 +3,2 @@ fn", " same", "-old", "+new", "\\ No newline at end of file"]).map(r => [r.kind, r.text, r.old, r.now]),
    [["@", "fn", undefined, 3], [" ", "same", 3, 3], ["-", "old", 4, undefined], ["+", "new", undefined, 4]]);
  assert.equal(untab("a\tb\t\tc"), "a   b       c");
});
test("finding files: every word counts, file names first, and what was left out is told", () => {
  const paths = ["src/user/list.js", "src/user.js", "docs/readme.md"];
  assert.deepEqual(find(paths, "USER", 5), { found: ["src/user.js", "src/user/list.js"], more: false });
  assert.deepEqual(find(paths, "user list", 5).found, ["src/user/list.js"]);
  assert.deepEqual(find(paths, "s", 1).more, true);
  assert.deepEqual(ancestors("a/b/c.js"), ["a", "a/b"]);
});
test("the editor's tabs: where they end, and which lines can be drawn", () => {
  assert.deepEqual(tabbed("\tab\tc", [{ start: 1, end: 6 }], 28, 7), [{ width: 28, level: 0 }, { text: "ab", spans: [{ start: 0, end: 2 }] }, { width: 14, level: null }, { text: "c", spans: [{ start: 0, end: 1 }] }]);
  assert.deepEqual([drawable(["\tx"], 7), drawable(["é\tx"], 7), drawable(["x".repeat(2001)], 7)], [true, false, false]);
});
test("an edit keeps the colors of the lines around it", () => {
  assert.deepEqual(carry(["a", "b", "c"], ["a", "x", "y", "c"], [[1], [2], [3]]), { top: 1, end: 1, spans: [[1], [], [], [3]] });
});
test("the deepest worktree around a folder holds it", () => {
  const all = [{ path: "/r" }, { path: "/r/trees/a" }, { path: "/r/trees/ab" }];
  assert.deepEqual([holding("/r/trees/a/src", all), holding("/r/src", all), holding("/other", all), holding(null, all)], [all[1], all[0], null, null]);
});
test("what is said first about a pull request is what blocks it", () => {
  assert.equal(stateOf({ conflict: true, ci: "FAILURE" })[0], "Conflicts");
  assert.equal(stateOf({ ci: "FAILURE", review: "APPROVED" })[0], checksOf({ ci: "FAILURE" })[0]);
  assert.equal(stateOf({ draft: true, ci: "PENDING" })[0], "Draft");
  assert.equal(stateOf({})[0], "Open");
  assert.equal(reviewOf({ review: "CHANGES_REQUESTED", reviewers: [{ state: "AGAIN" }] })[0], "In review again");
  assert.equal(reviewOf({ review: "CHANGES_REQUESTED", reviewers: [{ state: "AGAIN" }, { state: "CHANGES_REQUESTED" }] })[0], "Changes requested");
});
test("pages, names and ages", () => {
  assert.equal(prPage({ host: "github", url: "u" }, "files"), "u/files");
  assert.equal(prPage({ host: "azure", url: "u" }, "files"), "u?_a=files");
  assert.deepEqual([ticketName("me/app#12"), ticketName("AB-1")], ["#12", "AB-1"]);
  assert.deepEqual([0, 5, 125, 3000].map(m => ago(new Date(Date.now() - m * 60000 - 1000).toISOString())), ["now", "5m", "2h", "2d"]);
});
