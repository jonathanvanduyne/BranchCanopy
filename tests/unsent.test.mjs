// Run: node --test tests/*.mjs. What you wrote and didn't use yet comes back, and edits that aren't saved are never passed over.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { Pull } = await import("../mod/pr.js"),
  { New } = await import("../mod/new.js"),
  { Jobs } = await import("../mod/jobs.js"),
  { Setup } = await import("../mod/setup.js"),
  { Source } = await import("../mod/source.js"),
  { Viewer } = await import("../mod/viewer.js"),
  { drafts, keepDraft, openFile, saveUnsaved, unsavedIn, unsent } = await import("../mod/data.js"),
  { kept } = await import("../mod/kept.js"),
  { theme } = await import("../mod/theme.js");

const ROOT = "/shop/a";
function begin(props = {}) {
  Object.assign(state, {
    theme: themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8"))),
    props: { overlay: "1", ...props },
    files: {},
    exec: null,
    unfolded: true,
  });
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"], tickets: "none" },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", host: "github", worktrees: [{ path: ROOT, branch: "a", tickets: [] }] }] },
      "canopy.git": { root: ROOT, folder: ROOT, files: [], stamp: "1" },
    }),
  );
}
const later = () => new Promise(done => setTimeout(done, 5));

test("the text of a pull request is there again, whichever way the dialog went", async t => {
  const works = [];
  t.mock.method(cx, "spawn", fn => {
    works.push(fn(cx));
  });
  const dialog = async () => {
    const p = new Pull();
    p.init(null, cx);
    await Promise.all(works);
    return p;
  };
  begin({ path: ROOT });
  state.exec = async () => ({
    code: 0,
    stdout: JSON.stringify({ branch: "a", base: "main", commits: 1, dirty: 0, title: "Suggested", body: "- one" }),
    stderr: "",
  });
  let p = await dialog();
  p.close();
  assert.equal(unsent(`pr ${ROOT}`), null, "what was only suggested isn't kept");
  p = await dialog();
  p.body.set_value("Careful words");
  p.close();
  p = await dialog();
  assert.equal(p.body.value(), "Careful words");
  assert.match(p.render().html(), /Start over/);
  click(p, "pr-anew");
  assert.equal(p.body.value(), "- one");
  p.body.set_value("Careful words");
  state.exec = async () => ({ code: 0, stdout: JSON.stringify({ url: "https://github.com/x/y/pull/1" }), stderr: "" });
  p.create(cx);
  await Promise.all(works);
  assert.equal(unsent(`pr ${ROOT}`), null, "it was used");
});
test("so is what you typed for a new worktree", () => {
  begin({ repo: "/shop" });
  const dialog = () => {
    const n = new New();
    n.init(null, cx);
    return n;
  };
  const n = dialog();
  n.paste.set_value("Penguins want a disco");
  n.close();
  assert.equal(dialog().paste.value(), "Penguins want a disco");
});
test("a commit message waits in its own worktree, also for a restart", () => {
  begin();
  const source = () => new Source({ folder: null, repo: null, field: () => state.base.InputState.new({}) }),
    s = source();
  s.visit(null, ROOT);
  s.message.set_value("Half a message");
  s.visit(ROOT, "/shop/b");
  assert.equal(s.message.value(), "");
  const anew = source();
  anew.visit(null, ROOT);
  assert.equal(anew.message.value(), "Half a message");
});
test("Source Control says that a file isn't saved, instead of that everything is committed", async () => {
  begin();
  const s = new Source({
    folder: ROOT,
    repo: { data: { repo: true, root: ROOT, files: [], branch: "a", home: "main", base: "main", ahead: 0, behind: 0, theirs: 0 }, now: () => null },
    field: () => state.base.InputState.new({}),
  });
  s.save = () => saveUnsaved(ROOT);
  const said = () => s.render(theme(), null).html();
  assert.match(said(), /Everything is committed/);
  keepDraft(`${ROOT}/src/a.js`, { base: "one", text: "two" });
  keepDraft("/shop/another/b.js", { base: "one", text: "two" });
  assert.deepEqual(unsavedIn(ROOT), ["src/a.js"]);
  assert.match(said(), /a\.js isn('|&#39;)t saved yet/);
  assert.doesNotMatch(said(), /Everything is committed/);
  state.files[`${ROOT}/src/a.js`] = "one";
  click({ render: () => s.render(theme(), null) }, "source-save");
  await later();
  assert.equal(state.files[`${ROOT}/src/a.js`], "two");
  assert.deepEqual(Object.keys(drafts()), ["/shop/another/b.js"]);
  openFile(ROOT, "src/a.js");
  keepDraft(`${ROOT}/src/a.js`, { base: "two", text: "three" });
  await saveUnsaved(ROOT);
  assert.equal(kept.saveAsk.get().path, `${ROOT}/src/a.js`, "the viewer saves the file it shows");
  state.files[`${ROOT}/src/a.js`] = "Claude was here";
  await assert.rejects(saveUnsaved(ROOT), /also changed on disk/, "a press that can't do anything says why");
});
test("a diff says that it leaves out what isn't saved, and two versions can be compared", () => {
  begin();
  openFile(ROOT, "src/a.js", "diff");
  keepDraft(`${ROOT}/src/a.js`, { base: "one", text: "two" });
  const v = new Viewer();
  v.init(null, cx);
  assert.match(v.render().html(), /aren('|&#39;)t in this diff/);
  assert.throws(() => click(v, "viewer-save"), /Nothing to click/);
  openFile(ROOT, "src/a.js");
  Object.assign(v, { full: `${ROOT}/src/a.js`, base: "one", locked: false, outside: { text: "one\nother" } });
  Object.defineProperty(v.editor, "text", { get: () => "one\nmine" });
  v.editor.render = () => state.kit.div();
  click(v, "outside-compare");
  assert.deepEqual(
    v.rows.filter(r => r.kind !== "@").map(r => r.kind + r.text),
    [" one", "-other", "+mine"],
  );
  click(v, "outside-compare");
  assert.ok(!v.comparing);
});
test("a repository that was only just added isn't said to have no pull requests", async () => {
  const { lookedAt } = await import("../mod/data.js");
  begin();
  assert.ok(!lookedAt("/shop"));
  state.shared.set("canopy.remote", { prs: [], repos: ["/other"] });
  assert.ok(!lookedAt("/shop"));
  state.shared.set("canopy.remote", { prs: [], repos: ["/other", "/shop"] });
  assert.ok(lookedAt("/shop"));
});
test("repositories are taken off the list together, after one question, and nothing can be clicked twice meanwhile", async t => {
  const works = [];
  t.mock.method(cx, "spawn", fn => works.push(fn(cx)));
  begin();
  const s = new Setup(),
    asked = [];
  s.init(null, cx);
  await Promise.all(works);
  works.length = 0;
  s.state = { repos: ["/shop", "/zoo", "/bar"].map(path => ({ path, name: path.slice(1), host: "github", slug: `x${path}` })) };
  s.error = null;
  let done;
  s.look = () => {};
  s.reread = async () => {};
  s.tool = (...what) => {
    asked.push(what);
    return new Promise(yes => (done = yes));
  };
  click(s, "drop-/shop");
  click(s, "drop-/zoo");
  click(s, "drop-/bar");
  click(s, "keep-/bar");
  assert.deepEqual(asked, []);
  assert.match(s.render(cx).html(), /Take these 2 off the list\?/);
  click(s, "drop-leave");
  assert.deepEqual(asked, [["drop", "/shop", "/zoo"]]);
  assert.match(s.render(cx).html(), /Taking it off/);
  for (const id of ["drop-/shop", "drop-/bar", "repo-add", "repo-type"]) assert.throws(() => click(s, id), /Nothing to click/, id);
  done(null);
  await Promise.all(works);
  assert.deepEqual(
    s.state.repos.map(r => r.path),
    ["/bar"],
  );
  click(s, "drop-/bar"); // and then it goes on
  let shut = 0;
  s.close = () => shut++;
  assert.match(s.render(cx).html(), /Take it off, and done/, "Done says what becomes of the marked ones");
  works.length = 0;
  click(s, "setup-done");
  assert.deepEqual([asked.at(-1), shut], [["drop", "/bar"], 0]);
  done(null);
  await Promise.all(works);
  assert.equal(shut, 1);
});

test("a task whose worktree is being made isn't kept, also when its dialog is gone before that ends", async () => {
  begin({ part: "new", repo: "/shop" });
  const n = new New();
  n.init(null, cx);
  n.paste.set_value("Teach the owls");
  n.name.set_value("owls");
  n.reading = false;
  n.keep();
  assert.equal(unsent("new"), "Teach the owls");
  n.create(cx);
  const jobs = new Jobs(async () => {});
  jobs.open = async () => {};
  state.exec = async () => ({ code: 0, stdout: JSON.stringify({ path: "/shop/owls" }), stderr: "" });
  await jobs.create(kept.job.get(), { sleep: later });
  n.keep(); // its timer runs until it is closed
  assert.equal(unsent("new"), null);
});
