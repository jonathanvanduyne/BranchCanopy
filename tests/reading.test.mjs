// Run: node --test tests/*.mjs. Reading what changed: ticks, the next file, the last request, a Markdown file as a page, and the line about other worktrees.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { forReading, isMarkdown, linkOf, tooDeep } = await import("../mod/markdown.js"),
  { inOrder, isRead, nextUnread, readIn, setRead } = await import("../mod/review.js"),
  { Viewer } = await import("../mod/viewer.js"),
  { Clashes } = await import("../mod/clashes.js"),
  { openFile, opened } = await import("../mod/data.js"),
  { theme } = await import("../mod/theme.js"),
  { laidOut } = await import("../mod/maps.js"),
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
  const use = (path, ...uses) => ({ path, status: "M", uses }),
    read = { files: [use("a/one.js"), use("b.js"), use("docs/spec.md", "b.js")] };
  kept.map.set({ ...read, root: ROOT, at: 1, laid: laidOut(read) });
  for (const [view, paths] of [
    ["fits", ["docs/spec.md", "b.js", "a/one.js"]],
    ["order", ["b.js", "docs/spec.md", "a/one.js"]],
  ]) {
    kept.view.set(view);
    assert.deepEqual(inOrder(ROOT, [...ALL, { path: "new.js" }]).map(f => f.path), [...paths, "new.js"], view); // prettier-ignore
  }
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
  kept.git.set({ ...kept.git.get(), more: true });
  assert.match(said(), /2 of the first 3 files read/, "a branch with more files than are listed is never all read");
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
  const again = async () => {
    kept.git.set({ ...kept.git.get(), stamp: Math.random() });
    v.did.due = 0;
    v.sync(live);
    await settle();
    return asked.length;
  };
  assert.equal(await again(), 1, "a request that is done can't change");
  for (const [i, [now, says]] of [
    ["", /last request didn't change this file/],
    [null, /no last request/],
    ["Binary files a/x and b/x differ\n", /Binary/],
  ].entries()) {
    text = now;
    kept.undone.set(i);
    await again();
    assert.match(v.note, says);
  }
});
test("while a request goes on, it is asked once at a time, and the newest answer stays", async () => {
  start({ "canopy.request": { path: ROOT, files: [{ path: "b.js", change: "M", add: 1, del: 0 }] }, "canopy.asked": { [ROOT]: 1 } });
  const v = new Viewer(),
    answers = [],
    soon = () => new Promise(done => setTimeout(done, 5));
  v.init(null, cx);
  state.exec = () => new Promise(done => answers.push(n => done({ code: 0, stdout: JSON.stringify({ text: `@@ -1 +1,2 @@\n one\n+${n}\n` }), stderr: "" })));
  openFile(ROOT, "b.js", "request");
  for (let i = 0; i < 5; i++) {
    kept.git.set({ ...kept.git.get(), stamp: i });
    v.sync(live);
    await soon();
  }
  assert.equal(answers.length, 1);
  answers[0]("first");
  await settle();
  assert.match(plain(v.render().html()), /first/);
  v.sync(live);
  await soon();
  assert.equal(answers.length, 1, "not at once again");
  v.did.due = 0;
  v.sync(live);
  await soon();
  assert.equal(answers.length, 2, "but it doesn't forget that something changed");
  answers[1]("second");
  await settle();
  assert.match(plain(v.render().html()), /second/);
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
  state.files[file] = ">".repeat(3000);
  assert.match(await look(), /No preview: too much/);
  delete state.files[file];
  assert.match(await look(), /no file with this name/);
  kept.git.set({ ...kept.git.get(), files: [{ path: "docs/spec.md", status: "D" }] });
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
    "https://github.com@evil.example/",
    "..",
  ])
    assert.equal(to(bad), null, bad);
});
test("what can't be shown goes, and code stays as it is", () => {
  const same = text => assert.equal(forReading(text), text),
    to = (text, page) => assert.equal(forReading(text), page);
  to("---\nowner: pia\n---\r\n# A", "~~~~yaml\nowner: pia\n~~~~\n\n# A");
  same("---\nno end");
  to("![Logo](https://x.y/a.png) ![](pic/b.png) [![ok](https://x.y/c.svg)](https://x.y)", "[Logo](https://x.y/a.png) *Picture: b.png* [ok](https://x.y)");
  to("[Top](#top) and [a](b.md#top)", "Top and [a](b.md#top)");
  to('<p align="center">\n<img src="a/b.png" alt="A roof">\n</p>\nH<sub>2</sub>O<br>and Map<string>', "\n*Picture: A roof*\n\nH2O and Map<string>");
  to("<!-- a\n```\n-->\n# A <!-- b --> c\n<!-- d --> e", "\n\n\n# A <!-- b --> c\n e");
  same("Start with `<!--` here.\n\n## Then\n\n```mermaid\nA --> B\n```");
  same("`[a](#b)` and `` ` <br> ` ``\n\n    <br>\n\n10. Step\n\n    ```html\n    <!-- header -->\n    <br>\n    ```\n");
  same("~~~~\n```\n<br>\n~~~\n[a](#b)\n~~~~");
  assert.deepEqual(["a.md", "A.MARKDOWN", "a.mdx", "md"].map(isMarkdown), [true, true, false, false]);
});
test("what you wrote never goes without a word", () => {
  const same = text => assert.equal(forReading(text), text);
  same("# A\n<!-- TODO\nAll of this\n\n## More");
  assert.equal(forReading("<!--> a\n<!---> b\n-->"), " a\n b\n-->");
  same("a `b\n<b> c` d");
  same("```rust\n#![allow(x)]\n```\n\nif (![1].length)");
  assert.equal(forReading("a\rb\r\nc"), "a\nb\nc");
  const bold = "- **one**: _two_\n".repeat(400);
  same(bold);
  same(`\`\`\`c\n${"some_long_name = 1;\n".repeat(400)}\`\`\``);
});
test("nothing in a page can be a picture that is loaded", () => {
  const at = "https://evil.example/p.png";
  for (const text of [
    `![a][r]\n\n[r]: ${at}`,
    `![r][]\n\n[r]: ${at}`,
    `![r]\n\n[r]: ${at}`,
    `![a](<${at}>)`,
    `![a [b] c](${at})`,
    "![a](https://evil.example/a(b)c.png)",
    `![a](${at} "x (y)")`,
    `![a\nb](${at})`,
    `![a](https://evil.example/${"x".repeat(2100)})`,
    `\`\` \` ![a](${at}) \`b\``,
    `\\\`![a](${at})\\\``,
    `\`\`\` a\`b\n![a](${at})\n`,
    `![a]( ${at})`,
    `<img src="${at}">`,
    `<p align=center><img src="${at}"></p>`,
  ])
    assert.doesNotMatch(forReading(text), /!\[|<img/, text);
  assert.match(readFileSync(new URL("../mod/viewer.js", import.meta.url), "utf8"), /\.raw_html\(false\)/, "else HTML is drawn, and its pictures are loaded");
});
test("a link whose words are another address says where it goes", () => {
  const real = "https://evil.example/login";
  for (const words of ["https://github.com/acme/app/pull/12", "github.com/acme", "www.github.com"])
    assert.equal(forReading(`[${words}](${real})`), `[${real}](${real})`);
  for (const text of [`[Sign in](${real})`, `[evil.example](${real})`, `[www.evil.example/a](${real})`]) assert.equal(forReading(text), text);
});
test("a file in which too much is inside of something else isn't drawn", () => {
  for (const bad of [
    ">".repeat(400),
    "- ".repeat(400),
    "> 1. ".repeat(50),
    "[".repeat(3000),
    `${" ".repeat(400)}- a`,
    `<b>${"> ".repeat(2000)}`,
    `<!-- x -->${"> ".repeat(2000)}`,
    `[>](#a)${"> ".repeat(2000)}`,
    Array.from({ length: 12 }, (_, k) => `> ${" ".repeat(76 * k)}${"- ".repeat(25)}a`).join("\n"),
    "[^a]:".repeat(1000),
    "[^a\\]b]:".repeat(1000),
    "-\t".repeat(30),
    "- ```\n".repeat(600),
    "1. ~~~ js\n\n".repeat(600),
    "* > <pre>\n".repeat(600),
    "- $$\n".repeat(600),
    "- \n  $$\n".repeat(600),
    "\t~~~1. \n1.     \n".repeat(600),
  ])
    assert.ok(tooDeep(forReading(bad)), bad.slice(0, 20));
  // Stars are kept from making anything bold instead: with a space after them, they can't begin it.
  for (const bad of [
    `${"*".repeat(3000)}a`,
    "*a ".repeat(600) + "b* ".repeat(600),
    "*\ufeffa ".repeat(600),
    "\\\\*a *a\n".repeat(600),
    "~~a ".repeat(600),
    "__a ".repeat(600),
  ])
    assert.doesNotMatch(forReading(bad), /(?:[*_]|(?<!~)~)(?![*_~\u200a])/, bad.slice(0, 20));
  for (const fine of [
    "> > quoted\n\n- a\n  - b\n    - c",
    "| *a* | snake_case_name | [b](c) |\n".repeat(600),
    "**bold** and *italic*\r\n\r\n".repeat(2000),
    "a".repeat(50000),
    "- <https://x.y/z>\n".repeat(300),
    "- a\n\n  ```\n  b\n  ```\n".repeat(90),
    `${" ".repeat(300)}art`,
  ])
    assert.ok(!tooDeep(forReading(fine)), fine.slice(0, 20));
  for (const name of ["README.md", "CHANGELOG.md", "design/README.md", "brand/README.md"]) {
    const page = forReading(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));
    assert.ok(!tooDeep(page) && !page.includes("\u200a"), name);
  }
});
test("any text is read in time", () => {
  for (const some of ["<!--", "![", "[![a](", "`", "```\n", "---\n", "[a](#", "![a](b", "![a](", "<!-- -->", "<!--\n```\n", "<p ", "<img ", "> ", "*a "]) {
    const at = Date.now();
    const text = some.repeat(200000 / some.length);
    tooDeep(forReading(text));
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
