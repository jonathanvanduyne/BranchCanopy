// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { carry, drawable, tabbed } from "../mod/columns.js";
import { LOG, MAX_HITS, PER_FILE, ancestors, compare, diffRows, find, parseBlame, parseHits, parseLog, parseStatus, treeRows, untab } from "../mod/parse.js";
import { ago, bareTitle, checksOf, forGitSh, holding, parts, prPage, programName, reviewOf, scriptWith, stateOf, ticketName } from "../mod/pulls.js";

test("git status: staged, unstaged, new, deleted and conflicts, with their line counts", () => {
  const got = parseStatus("M  a\0 M b\0MM c\0?? new file\0 D gone\0UU both\0", "3\t1\ta\0-\t-\tb\0");
  assert.deepEqual(
    got.map(f => [f.path, f.status, f.staged, f.unstaged]),
    [
      ["a", "M", true, false],
      ["b", "M", false, true],
      ["c", "M", true, true],
      ["new file", "A", false, true],
      ["gone", "D", false, true],
      ["both", "U", false, false],
    ],
  );
  assert.deepEqual([got[0].add, got[0].del, got[1].binary, got[3].fresh, got[5].conflict], [3, 1, true, true, true]);
});
test("git grep: hits by file, and whether a file may hold more", () => {
  const line = (path, n, text) => [path, n, text].join("\0");
  const got = parseHits([line("a", 1, "\tone"), line("b", 2, "two"), line("a", 9, "three"), ""].join("\n"));
  assert.deepEqual(got, {
    files: [
      {
        path: "a",
        hits: [
          { line: 1, text: "one" },
          { line: 9, text: "three" },
        ],
        more: false,
      },
      { path: "b", hits: [{ line: 2, text: "two" }], more: false },
    ],
    count: 3,
  });
  assert.equal(parseHits(Array.from({ length: PER_FILE }, (_, i) => line("a", i, "x")).join("\n")).files[0].more, true);
  assert.equal(parseHits(Array.from({ length: MAX_HITS + 5 }, (_, i) => line(`f${i}`, 1, "x")).join("\n")).count, MAX_HITS);
});
test("a diff's rows carry the old and the new line numbers", () => {
  assert.deepEqual(
    diffRows(["@@ -3,2 +3,2 @@ fn", " same", "-old", "+new", "\\ No newline at end of file"]).map(r => [r.kind, r.text, r.old, r.now]),
    [
      ["@", "fn", undefined, 3],
      [" ", "same", 3, 3],
      ["-", "old", 4, undefined],
      ["+", "new", undefined, 4],
    ],
  );
  assert.equal(untab("a\tb\t\tc"), "a   b       c");
});
test("two texts are compared like git does it, also when they are long or the same", () => {
  assert.deepEqual(compare("a\nb\nc\nd\ne\nf", "a\nb\nc\nd\nX\nf", 1), ["@@ -4 +4 @@", " d", "-e", "+X", " f"]);
  assert.deepEqual(compare("a\nb", "a\nnew\nb"), ["@@ -1 +1 @@", " a", "+new", " b"]);
  assert.deepEqual(compare("same\n", "same\n"), []);
  const far = compare(["x", ..."12345678", "y"].join("\n"), ["X", ..."12345678", "Y"].join("\n"), 1);
  assert.deepEqual(
    far.filter(l => l.startsWith("@@")),
    ["@@ -1 +1 @@", "@@ -9 +9 @@"],
  );
  const long = n => Array.from({ length: 3000 }, (_, i) => `${n}${i}`).join("\n");
  assert.equal(compare(long("a"), long("b")).length, 6001);
});
test("finding files: every word counts, file names first, and what was left out is told", () => {
  const paths = ["src/user/list.js", "src/user.js", "docs/readme.md"];
  assert.deepEqual(find(paths, "USER", 5), { found: ["src/user.js", "src/user/list.js"], more: false });
  assert.deepEqual(find(paths, "user list", 5).found, ["src/user/list.js"]);
  assert.deepEqual(find(paths, "s", 1).more, true);
  assert.deepEqual(ancestors("a/b/c.js"), ["a", "a/b"]);
});
test("the editor's tabs: where they end, and which lines can be drawn", () => {
  assert.deepEqual(tabbed("\tab\tc", [{ start: 1, end: 6 }], 28, 7), [
    { width: 28, level: 0 },
    { text: "ab", spans: [{ start: 0, end: 2 }] },
    { width: 14, level: null },
    { text: "c", spans: [{ start: 0, end: 1 }] },
  ]);
  assert.deepEqual([drawable(["\tx"], 7), drawable(["é\tx"], 7), drawable(["x".repeat(2001)], 7)], [true, false, false]);
});
test("an edit keeps the colors of the lines around it", () => {
  assert.deepEqual(carry(["a", "b", "c"], ["a", "x", "y", "c"], [[1], [2], [3]]), { top: 1, end: 1, spans: [[1], [], [], [3]] });
});
test("the deepest worktree around a folder holds it", () => {
  const all = [{ path: "/r" }, { path: "/r/trees/a" }, { path: "/r/trees/ab" }];
  assert.deepEqual([holding("/r/trees/a/src", all), holding("/r/src", all), holding("/other", all), holding(null, all)], [all[1], all[0], null, null]);
});
test("on Windows a folder is the same with either slash and any capitals, elsewhere it isn't", () => {
  const all = [{ path: "C:/Code/App" }, { path: "/Code/App" }];
  assert.deepEqual(
    ["c:\\code\\app\\src", "C:/Code/App", "C:\\Code\\Apple", "/code/app", "/Code/App\\x"].map(p => holding(p, all)),
    [all[0], all[0], null, null, null],
  );
});
test("a tool is known by its name, wherever it is", () => {
  assert.deepEqual(["claude", "/usr/local/bin/claude", "C:\\Tools\\claude.exe", "C:/x/codex.CMD"].map(programName), ["claude", "claude", "claude", "codex"]);
});
test("a script gets its arguments as they are", () => {
  const sent = text => (process.platform === "win32" ? forGitSh(text) : text);
  const args = [
    "*.md",
    "a\\\\b",
    "\\\\d+\\.x",
    "\\\\",
    'a\\\\"b',
    "it\\'s",
    "/foo",
    "~",
    'a"b',
    "@README.md",
    "C:\\x",
    "a'b",
    "{a,b}",
    "\\",
    'x\\"y',
    "$HOME `ls`",
    "a\nb",
    "é→",
    "%PATH%",
    "[slug]",
    "-e",
    "",
  ];
  const r = spawnSync(process.env.CANOPY_SH ?? "sh", ["-c", sent(scriptWith('printf "%s\\0" "$@"', args))], { encoding: "utf8" });
  assert.deepEqual(r.stdout.split("\0").slice(0, -1), args, r.stderr);
});
test("a long list goes in parts that a command can take", () => {
  const long = Array.from({ length: 450 }, (_, i) => `${"x".repeat(150)}${i}`),
    short = Array.from({ length: 450 }, (_, i) => String(i));
  assert.deepEqual(parts(long).flat(), long);
  assert.ok(parts(long).every(p => p.join('" "').length < 21000));
  assert.deepEqual(
    parts(short).map(p => p.length),
    [200, 200, 50],
  );
  assert.deepEqual([parts([]), parts(["y".repeat(30000), "z"]).length], [[], 2]);
});
test("what is said first about a pull request is what blocks it", () => {
  assert.equal(stateOf({ conflict: true, ci: "FAILURE" })[0], "Conflicts");
  assert.equal(stateOf({ ci: "FAILURE", review: "APPROVED" })[0], checksOf({ ci: "FAILURE" })[0]);
  assert.equal(stateOf({ draft: true, ci: "PENDING" })[0], "Draft");
  assert.equal(stateOf({})[0], "Open");
  assert.equal(reviewOf({ review: "CHANGES_REQUESTED", reviewers: [{ state: "AGAIN" }] })[0], "In review again");
  assert.equal(reviewOf({ review: "CHANGES_REQUESTED", reviewers: [{ state: "AGAIN" }, { state: "CHANGES_REQUESTED" }] })[0], "Changes requested");
});
test("a pull request's title without its ticket", () => {
  const bare = (title, ...keys) => bareTitle(title, keys);
  assert.equal(bare("AB-1: Fix the lists", "y.atlassian.net/AB-1"), "Fix the lists");
  assert.equal(bare("[ab-1] Fix the lists", "AB-1"), "Fix the lists");
  assert.equal(bare("#12 - Dark mode", "me/app#12"), "Dark mode");
  for (const same of ["AB-10: Fix", "AB-1", "Fix AB-1", "feat(AB-1): fix"]) assert.equal(bare(same, "AB-1"), same);
  assert.equal(bare("AB-1: Fix"), "AB-1: Fix");
});
test("changed files as a tree", () => {
  const files = ["z.txt", "src/ui/deep/b.js", "src/ui/deep/a.js", "src/ui/deep/x/c.js", "docs/a.md", "a/b/c/d"].map(path => ({ path }));
  const draw = closed => treeRows(files, closed).map(r => `${"  ".repeat(r.depth)}${r.dir ? `${r.name}/ ${r.files.length}` : r.file.path}`);
  assert.deepEqual(draw(), [
    "a/b/c/ 1",
    "  a/b/c/d",
    "docs/ 1",
    "  docs/a.md",
    "src/ui/deep/ 3",
    "  x/ 1",
    "    src/ui/deep/x/c.js",
    "  src/ui/deep/a.js",
    "  src/ui/deep/b.js",
    "z.txt",
  ]);
  assert.deepEqual(
    draw(dir => dir === "src/ui/deep"),
    ["a/b/c/ 1", "  a/b/c/d", "docs/ 1", "  docs/a.md", "src/ui/deep/ 3", "z.txt"],
  );
  assert.deepEqual(treeRows([]), []);
});
test("pages, names and ages", () => {
  assert.equal(prPage({ host: "github", url: "u" }, "files"), "u/files");
  assert.equal(prPage({ host: "azure", url: "u" }, "files"), "u?_a=files");
  assert.deepEqual([ticketName("me/app#12"), ticketName("AB-1"), ticketName("y.atlassian.net/AB-1")], ["#12", "AB-1", "AB-1"]);
  assert.deepEqual(
    [0, 5, 125, 3000].map(m => ago(new Date(Date.now() - m * 60000 - 1000).toISOString())),
    ["now", "5m", "2h", "2d"],
  );
});

test("a file's history follows it through a rename, and a line's author is found", () => {
  const root = mkdtempSync(join(tmpdir(), "canopy-")),
    git = (...args) => spawnSync("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.com", ...args], { cwd: root, encoding: "utf8" }).stdout;
  try {
    git("init", "-q");
    writeFileSync(join(root, "old name.txt"), "one\ntwo\nthree\n");
    git("add", ".");
    git("commit", "-qm", "First (#1)");
    git("mv", "old name.txt", "né.txt");
    git("commit", "-qm", "Rename");
    writeFileSync(join(root, "né.txt"), "one\nTWO\nthree\n");
    git("commit", "-qam", "Louder");
    const past = parseLog(git(...LOG, "--", "né.txt"));
    assert.deepEqual(
      past.map(c => [c.text, c.path, c.who]),
      [
        ["Louder", "né.txt", "Ada"],
        ["Rename", "né.txt", "Ada"],
        ["First (#1)", "old name.txt", "Ada"],
      ],
    );
    const blame = n => parseBlame(git("blame", "--porcelain", "--no-textconv", "-L", `${n},${n}`, "--", "né.txt"));
    assert.deepEqual([blame(1).text, blame(2).text, blame(2).sha], ["First (#1)", "Louder", past[0].sha]);
    writeFileSync(join(root, "né.txt"), "ONE\nTWO\nthree\n");
    assert.equal(blame(1), null);
    assert.deepEqual([parseLog(""), parseBlame("")], [[], null]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
