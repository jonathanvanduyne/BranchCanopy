// Run: node --test tests/*.mjs. Reading what changed: ticks, the next file, the last request, a Markdown file as a page, and the line about other worktrees.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { forReading, isMarkdown, linkOf } = await import("../mod/markdown.js"),
  { inOrder, isRead, nextUnread, readIn, setRead } = await import("../mod/review.js"),
  { Viewer } = await import("../mod/viewer.js"),
  { Clashes } = await import("../mod/clashes.js"),
  { openFile, opened } = await import("../mod/data.js"),
  { theme } = await import("../mod/theme.js"),
  { kept } = await import("../mod/kept.js");

const ROOT = "/w/disco",
  OTHER = "/w/sloth",
  ALL = ["a/one.js", "b.js", "docs/spec.md"].map((path, i) => ({ path, status: "M", blob: `v${i}`, add: 1, del: 0 }));
const later = [],
  live = { ...cx, spawn: fn => later.push(fn(live)) },
  settle = async () => {
    while (later.length) await later.shift();
  };
function start(more = {}) {
  const tree = (path, branch) => ({ path, branch, tickets: [], dirty: 0, stamp: "1" });
  Object.assign(state, {
    theme: themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8"))),
    files: {},
    exec: null,
    spaces: [{ id: "s", name: "disco", folder: ROOT, active: true, tabs: [] }],
    shared: new Map(
      Object.entries({
        "canopy.config": { repos: ["/zoo"], tickets: "none" },
        "canopy.setup": { repos: true, agent: true, host: true, tickets: true },
        "canopy.remote": { prs: [], reviews: [], repos: ["/zoo"] },
        "canopy.local": {
          repos: [
            { path: "/zoo", name: "zoo", default: "main", worktrees: [{ ...tree("/zoo", "main"), main: true }, tree(ROOT, "disco"), tree(OTHER, "sloth")] },
          ],
        },
        "canopy.git": { root: ROOT, folder: ROOT, repo: true, files: [], all: ALL, fork: "f", stamp: 1 },
        ...more,
      }),
    ),
  });
}
const plain = html =>
  html
    .replace(/<svg.*?<\/svg>/gs, "")
    .replace(/<[^>]+>/g, "|")
    .replace(/\|+/g, "|");

test("a tick belongs to what the file was: it goes when a commit changes it again, and the others stay", () => {
  start();
  setRead(ROOT, ALL[0], true);
  setRead(ROOT, ALL[1], true);
  assert.deepEqual([readIn(ROOT, ALL), isRead(ROOT, ALL[0]), isRead(ROOT, ALL[2])], [2, true, false]);
  const now = [{ ...ALL[0], blob: "new" }, ALL[1], ALL[2]];
  kept.git.set({ ...kept.git.get(), all: now });
  assert.deepEqual([readIn(ROOT, now), isRead(ROOT, now[0])], [1, false]);
  setRead(ROOT, ALL[1], false);
  assert.deepEqual(kept.read.get(), { [ROOT]: {} }, "what counts for nothing isn't kept");
});
test("the ticks of a worktree that is gone go too, but not while the worktrees aren't known yet", () => {
  start({ "canopy.read": { "/w/gone": { x: "1" }, [OTHER]: { y: "2" } } });
  const local = kept.local.get();
  kept.local.set(null);
  setRead(ROOT, ALL[0], true);
  assert.deepEqual(Object.keys(kept.read.get()).sort(), [ROOT, "/w/gone", OTHER].sort());
  kept.local.set(local);
  setRead(ROOT, ALL[1], true);
  assert.deepEqual(Object.keys(kept.read.get()).sort(), [ROOT, OTHER].sort());
});
test("the next file is the next one of the list that you see, and then what you left out", () => {
  start();
  const next = path => nextUnread(ROOT, ALL, path)?.path ?? null;
  assert.equal(next("a/one.js"), "b.js");
  setRead(ROOT, ALL[1], true);
  assert.equal(next("a/one.js"), "docs/spec.md");
  assert.equal(next("docs/spec.md"), "a/one.js");
  setRead(ROOT, ALL[0], true);
  assert.equal(next("docs/spec.md"), null, "this one is the last");
  kept.tree.set(true);
  assert.deepEqual(inOrder(ROOT, ALL).map(f => f.path), ["a/one.js", "docs/spec.md", "b.js"]); // prettier-ignore
  kept.view.set("order");
  kept.map.set({ root: ROOT, laid: { order: ["b.js", "not/here.js"], rest: ["docs/spec.md"] } });
  assert.deepEqual(inOrder(ROOT, ALL).map(f => f.path), ["b.js", "docs/spec.md", "a/one.js"], "what the map doesn't have comes last"); // prettier-ignore
});
test("under a branch's file one click ticks it off and goes on to the next, until all are read", () => {
  start();
  openFile(ROOT, "a/one.js", "branch");
  const v = new Viewer();
  v.init(null, cx);
  const said = () => plain(v.render().html());
  assert.match(said(), /3 files to read\|Read, next file/);
  for (const next of ["b.js", "docs/spec.md"]) {
    click(v, "viewer-read");
    assert.deepEqual([opened(ROOT).path, opened(ROOT).mode], [next, "branch"]);
  }
  assert.match(said(), /2 of 3 files read\|Read\|/);
  click(v, "viewer-read");
  assert.match(said(), /All 3 files read\|Not read yet/);
  assert.doesNotMatch(said(), /next file/i);
  click(v, "viewer-unread");
  assert.match(said(), /2 of 3 files read/);
  openFile(ROOT, "a/one.js", "diff");
  assert.doesNotMatch(said(), /files read/, "a diff that isn't committed is not for a review");
  kept.git.set({ ...kept.git.get(), all: ALL.slice(0, 1) });
  openFile(ROOT, "a/one.js", "branch");
  assert.doesNotMatch(said(), /read/i, "a single file needs no list");
});
test("the last request has a way to look of its own, only in the files that it changed", async () => {
  start({ "canopy.request": { path: ROOT, files: [{ path: "b.js", change: "M", add: 1, del: 0 }] } });
  const v = new Viewer();
  v.init(null, cx);
  openFile(ROOT, "a/one.js", "branch");
  assert.doesNotMatch(plain(v.render().html()), /\|Request\|/);
  openFile(ROOT, "b.js", "request");
  const asked = [];
  let text = "diff --git a/b.js b/b.js\n@@ -1 +1,2 @@\n one\n+two\n";
  state.exec = async (_program, args) => {
    asked.push(args.slice(-4));
    return { code: 0, stdout: JSON.stringify({ text }), stderr: "" };
  };
  v.sync(live);
  await settle();
  assert.deepEqual([asked[0][0], ...asked[0].slice(2)], ["lines", ROOT, "b.js"]);
  assert.match(plain(v.render().html()), /\|Request\|.*one.*two/s);
  for (const [now, says] of [
    ["", /last request didn't change this file/],
    [null, /no last request/],
    ["Binary files a/x and b/x differ\n", /Binary/],
  ]) {
    text = now;
    kept.git.set({ ...kept.git.get(), stamp: says.source });
    v.sync(live);
    await settle();
    assert.match(v.note, says);
  }
});
test("a Markdown file is a page to read, with what you didn't save, and its links stay in the worktree", async () => {
  start();
  const v = new Viewer(),
    file = `${ROOT}/docs/spec.md`;
  v.init(null, cx);
  state.files[file] = "# Disco\n";
  openFile(ROOT, "docs/spec.md", "preview");
  const look = async () => {
    kept.git.set({ ...kept.git.get(), stamp: Math.random() });
    v.sync(live);
    await settle();
    return plain(v.render().html());
  };
  assert.match(await look(), /\|Preview\|File\|.*# Disco/s);
  state.files[file] = "# Karaoke\n";
  assert.match(await look(), /# Karaoke/, "it follows what the AI tool writes");
  kept.drafts.set({ [file]: { base: "# Karaoke\n", text: "# Mine\n" } });
  assert.match(await look(), /aren't saved yet.*# Mine/s);
  kept.drafts.set({});
  state.files[file] = "  \n";
  assert.match(await look(), /This file is empty/);
  delete state.files[file];
  assert.match(await look(), /was deleted/);
  openFile(ROOT, "b.js", "file");
  assert.doesNotMatch(plain(v.render().html()), /\|Preview\|/);
});
test("where a link in a Markdown file leads", () => {
  const to = (href, path = "docs/spec.md") => linkOf(href, path);
  assert.deepEqual(to("https://example.com/a"), { url: "https://example.com/a" });
  assert.deepEqual(to("../src/a%20b.ts#L12"), { file: "src/a b.ts", line: 12 });
  assert.deepEqual(to("./more.md?x=1#top"), { file: "docs/more.md", line: null });
  assert.deepEqual(to("/README.md"), { file: "README.md", line: null });
  for (const bad of [
    "#top",
    "",
    "../../etc/passwd",
    "a/../../../x",
    "%2e%2e/%2e%2e/x",
    "file:///etc/passwd",
    "javascript:x",
    "//host/x",
    "..\\x",
    "a%5C..%5Cx",
    "%00",
    "%zz",
    "..",
  ])
    assert.equal(to(bad), null, bad);
});
test("what can't be shown goes, and code stays as it is", () => {
  assert.equal(forReading("---\nowner: pia\n---\r\n# A"), "~~~~yaml\nowner: pia\n~~~~\n\n# A");
  assert.equal(forReading("---\nno end"), "---\nno end");
  assert.equal(forReading("a <!-- hidden\nlines --> b <!-- open"), "a  b <!-- open");
  assert.equal(
    forReading("![Logo](https://x.y/a.png) ![](pic/b.png) [![ok](https://x.y/c.svg)](https://x.y)"),
    "[Logo](https://x.y/a.png) *Picture: b.png* [ok](https://x.y)",
  );
  assert.equal(forReading("[Top](#top) and [a](b.md#top)"), "Top and [a](b.md#top)");
  const code = "```md\n![a](b) <!-- stays -->\n~~~\n```\nthen `![a](b)` and\n\n~~~~\n```\n<!-- x -->\n~~~~";
  assert.equal(forReading(code), code);
  assert.deepEqual(["a.md", "A.MARKDOWN", "a.mdx", "md"].map(isMarkdown), [true, true, false, false]);
});
test("a fence in a comment opens nothing", () => {
  assert.equal(forReading("<!--\n```\n-->\n![a](b)\n```\n![a](b)\n```"), "\n*Picture: a*\n```\n![a](b)\n```");
});
test("any text is read in time", () => {
  for (const some of ["<!--", "![", "[![a](", "`", "```\n", "---\n", "[a](#", "![a](b", "![a](", "<!-- -->", "<!--\n```\n"]) {
    const at = Date.now();
    forReading(some.repeat(200000 / some.length));
    assert.ok(Date.now() - at < 400, `${some} took ${Date.now() - at} ms`);
  }
});

const clashes = async (found, c = new Clashes()) => {
  state.ran = [];
  state.exec = async (_program, args) => {
    state.ran.push(args.slice(args.findIndex(a => a.endsWith("clash.py")) + 1));
    return { code: 0, stdout: JSON.stringify(found), stderr: "" };
  };
  c.look(live);
  await settle();
  return c;
};
const words = c => plain(c.line(theme()).map(el => el.html()).join("")); // prettier-ignore
test("the Summary says which worktree would conflict, and a click goes to the line", async () => {
  start();
  const c = await clashes([{ path: OTHER, files: [{ path: "b.js", line: 7 }], more: 0 }]);
  assert.deepEqual(state.ran, [["look", ROOT, "main", OTHER]], "the main checkout isn't a branch that gets merged");
  assert.match(words(c), /b\.js would conflict with sloth/);
  click({ render: () => c.line(theme())[0] }, "summary-clash");
  assert.deepEqual([opened(ROOT).path, opened(ROOT).mode, opened(ROOT).line], ["b.js", "file", 7]);
  c.found[0].files = ["a/one.js", "b.js", "c.js"].map(path => ({ path, line: 1 }));
  assert.match(words(c), /one\.js and 2 more would conflict with sloth/);
  c.found.push({ path: "/w/gone", files: [{ path: "x", line: 1 }] });
  assert.match(words(c), /with sloth/, "a worktree that is gone doesn't count");
  state.spaces[0].folder = OTHER;
  assert.equal(words(c), "", "another worktree: that isn't about it");
});
test("it looks again only when something changed in one of them, and not at what was merged", async () => {
  start();
  const c = await clashes([]);
  assert.equal(words(c), "");
  const again = async () => {
    c.due = 0;
    await clashes([], c);
    return state.ran.length;
  };
  assert.equal(await again(), 0);
  const local = kept.local.get(),
    trees = local.repos[0].worktrees;
  kept.local.set({ repos: [{ ...local.repos[0], worktrees: trees.map(w => (w.path === OTHER ? { ...w, stamp: "2" } : w)) }] });
  c.due = Date.now() + 1000;
  c.look(live);
  assert.equal(later.length, 0, "not at once after the last time");
  assert.equal(await again(), 1);
  kept.remote.set({ ...kept.remote.get(), ended: [{ repo: "/zoo", branch: "sloth", state: "merged", later: 0 }] });
  assert.equal(await again(), 0);
});
