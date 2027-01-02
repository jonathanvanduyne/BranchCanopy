// Run: node --test tests/*.mjs. Source Control, clicked with a real git: a repository, a remote and a second clone in a folder of its own. Herdr's part is
// played by design/draw.mjs.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { cx, state, themeFrom } from "../design/draw.mjs";

const { Repo } = await import("../mod/git.js"),
  { Source } = await import("../mod/source.js"),
  { kept } = await import("../mod/kept.js"),
  { theme } = await import("../mod/theme.js"),
  { InputState } = await import("../design/draw.mjs").then(() => state.base);
const MOD = fileURLToPath(new URL("../mod/", import.meta.url));

const GIT = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(tmpdir(), "canopy-no-git-settings"), GIT_TERMINAL_PROMPT: "0" };
const run = (folder, ...args) =>
  execFileSync("git", ["-c", "user.name=Robin", "-c", "user.email=r@example.com", "-c", "init.defaultBranch=main", ...args], {
    cwd: folder,
    env: GIT,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();

/** What Herdr's exec does, for real. BranchCanopy's Python files are the ones here. */
const real = (program, args, { cwd } = {}) =>
  new Promise(done => {
    const own = args.findIndex(a => a.endsWith(".py")),
      all = own < 0 ? args : args.with(own, MOD + basename(args[own])).map(a => a.replace(/^\/app\//, `${state.home}/`)); // Herdr's folder
    execFile(own < 0 ? program : (process.env.PY ?? program), all, { cwd, env: GIT, encoding: "utf8", maxBuffer: 1e7 }, (e, stdout, stderr) =>
      done({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr }),
    );
  });

/** A branch `work` with one file changed twice, one new file, and Source Control on it. */
async function open(t, before = () => {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "canopy-source-"))),
    [there, here] = [join(home, "remote.git"), join(home, "shop")];
  t.after(() => rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  run(home, "init", "-q", "--bare", there);
  run(home, "clone", "-q", there, here);
  run(here, "config", "user.name", "Robin");
  run(here, "config", "user.email", "r@example.com");
  run(here, "config", "core.autocrlf", "false");
  const put = (name, text) => writeFileSync(join(here, name), text);
  put("a.txt", "one\n");
  put("b.txt", "one\n");
  run(here, "add", "-A");
  run(here, "commit", "-qm", "First");
  run(here, "push", "-q", "-u", "origin", "HEAD:main");
  run(here, "remote", "set-head", "origin", "main");
  run(here, "checkout", "-qb", "work");
  put("a.txt", "two\n");
  put("new.txt", "new\n");
  before({ here, there, put });
  Object.assign(state, {
    theme: themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8"))),
    exec: real,
    spaces: [{ id: "s", name: "work", folder: here, active: true, tabs: [] }],
    panes: [],
    agents: [],
    overlays: [],
    files: {},
    unfolded: true,
  });
  state.home = join(home, "herdr");
  mkdirSync(state.home);
  writeFileSync(join(state.home, "canopy.json"), JSON.stringify({ repos: [here], tickets: "none" }));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: [here], tickets: "none" },
      "canopy.remote": { prs: [], reviews: [], repos: [here] },
      "canopy.local": {
        repos: [{ path: here, name: "shop", default: "main", host: "github", worktrees: [{ path: here, branch: "work", tickets: [], dirty: 2 }] }],
      },
    }),
  );
  const works = [], // everything it began, to wait for
    opened = [],
    live = { ...cx, sleep: ms => new Promise(done => setTimeout(done, ms)), spawn: fn => works.push(fn(live)) },
    repo = new Repo(),
    explorer = { folder: here, repo, field: () => InputState.new({}), box: () => state.kit.div(), open: (...file) => opened.push(file) },
    source = new Source(explorer);
  repo.now = () => {};
  const settle = async () => {
    while (works.length) await works.shift();
    repo.data = await repo.read({ folder: here });
    kept.git.set({ ...repo.data, folder: here, stamp: 1 });
    source.look(live);
    while (works.length) await works.shift();
  };
  await settle();
  const page = { render: () => source.render(theme(), null) },
    said = () => page.render().html().replace(/<svg.*?<\/svg>/gs, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|"); // prettier-ignore
  /** Clicks what has this id. `under`: the row that the pointer is on, for a button that shows only then. */
  const press = async (id, under = null) => {
    source.over = under;
    state.clicks = new Map();
    page.render();
    assert.ok(state.clicks.has(id), `${id} is not among ${[...state.clicks.keys()].join(", ")}`);
    state.clicks.get(id)({}, live);
    await settle();
  };
  return { here, there, put, source, live, settle, press, said, opened, git: (...args) => run(here, ...args) };
}

test("everything that the branch's commits change is one list, without what the base got meanwhile", async t => {
  const s = await open(t);
  assert.doesNotMatch(s.said(), /Changed on this branch/, "nothing is committed yet");
  s.source.message.set_value("Both");
  await s.press("commit");
  s.put("b.txt", "two\n");
  await s.press("fetch"); // so that it sees the change
  s.source.message.set_value("And b");
  await s.press("commit");
  // somebody else brings something into main, and this branch hears of it
  run(s.here, "fetch", "-q");
  const other = s.git("commit-tree", "origin/main^{tree}", "-p", "origin/main", "-m", "Theirs");
  s.git("push", "-q", "origin", `${other}:refs/heads/main`);
  s.git("fetch", "-q");
  await s.press("fetch");
  assert.match(s.said(), /Changed on this branch\|3\|/);
  await s.press("section-branch");
  assert.match(s.said(), /a\.txt.*b\.txt.*new\.txt/);
  await s.press("branch-b.txt");
  assert.deepEqual(s.opened, [["b.txt", "branch"]]);
  await s.press("section-commits");
  assert.match(s.said(), /Both.*From main.*First/);
});
test("the last request alone: one click shows only what it changed, and another view shows everything again", async t => {
  const s = await open(t);
  const path = s.git("rev-parse", "--show-toplevel"), // as git writes it, and so as status.py has it: with / on Windows too
    [repo] = kept.local.get().repos,
    undo = mode => real(process.env.PY ?? "python3", ["undo.py", mode, join(state.home, "canopy-data"), path]);
  kept.local.set({ repos: [{ ...repo, worktrees: [{ ...repo.worktrees[0], path }] }] });
  state.spaces[0].folder = path;
  assert.equal(s.source.request, null);
  await undo("begin");
  s.put("b.txt", "one\ntwo\n");
  kept.asked.set({ [path]: 1 });
  await s.press("fetch");
  const look = async () => {
    s.source.due = 0;
    s.source.recent(s.live);
    await s.settle();
  };
  await look();
  assert.match(s.said(), /changed 1 file so far\|Show\|/, "while it works");
  await undo("end");
  kept.asked.set({});
  kept.undone.set(1);
  await look();
  assert.match(s.said(), /Your last request changed 1 file\|Show\|/);
  await s.press("source-lately");
  assert.match(s.said(), /Show all\|b\.txt\|/);
  assert.doesNotMatch(s.said(), /new\.txt|What changed\?/);
  await s.press("request-b.txt");
  assert.deepEqual(s.opened.at(-1), ["b.txt", "request"]);
  kept.view.set("fits");
  assert.doesNotMatch(s.said(), /Show all/);
  kept.view.set("files");
  await s.press("source-lately");
  assert.match(s.said(), /new\.txt/);
});
test("a file of the branch is ticked off in its row", async t => {
  const s = await open(t);
  s.source.message.set_value("Both");
  await s.press("commit");
  await s.press("section-branch");
  await s.press("read-branch-a.txt", "branch-a.txt");
  assert.match(s.said(), /Changed on this branch\|1 of 2 read\|/);
  s.put("a.txt", "three\n");
  await s.press("fetch"); // so that it sees the change
  s.source.message.set_value("Again");
  await s.press("commit");
  assert.match(s.said(), /Changed on this branch\|2\|/, "it changed after you read it");
  assert.deepEqual(s.opened, [], "a tick doesn't open the file");
});
test("what is staged is committed, and nothing else", async t => {
  const s = await open(t);
  assert.match(s.said(), /Changes\|2\|/);
  await s.press("stage-all");
  assert.match(s.said(), /Staged\|2\|/);
  await s.press("unstage-all");
  assert.equal(s.git("diff", "--cached", "--name-only"), "");
  await s.press("act-changed-new.txt", "changed-new.txt");
  s.source.message.set_value("Add the new one");
  await s.press("commit-menu-push");
  assert.equal(s.git("log", "-1", "--format=%s"), "Add the new one");
  assert.equal(s.git("show", "--name-only", "--format=", "HEAD"), "new.txt");
  assert.equal(s.git("status", "--porcelain"), "M a.txt");
  assert.equal(run(s.there, "log", "-1", "--format=%s", "work"), "Add the new one", "and pushed");
  assert.equal(s.source.message.value(), "", "the field is free for the next one");
});
test("a commit without a message can't be pressed, and nothing staged takes everything", async t => {
  const s = await open(t);
  await s.press("commit");
  assert.equal(s.git("log", "-1", "--format=%s"), "First");
  s.source.message.set_value("All of it");
  await s.press("commit");
  assert.equal(s.git("status", "--porcelain"), "");
  await s.press("commit-menu-undo");
  assert.equal(s.source.message.value(), "All of it", "undoing gives the message back");
  assert.equal(s.git("diff", "--cached", "--name-only"), "a.txt\nnew.txt");
});
test("discarding asks first, and does nothing on Cancel", async t => {
  const s = await open(t);
  await s.press("discard-all");
  assert.match(s.said(), /Discard every change that isn&#39;t staged\?|Discard every change that isn't staged\?/);
  assert.match(s.said(), /1 new file will be deleted/);
  await s.press("ask-no");
  assert.equal(readFileSync(join(s.here, "a.txt"), "utf8"), "two\n");
  await s.press("discard-all");
  await s.press("ask-yes");
  assert.equal(s.git("status", "--porcelain"), "");
  assert.match(s.said(), /Discarded 2 files/);
});
test("a pull request is offered once there is a commit for it", async t => {
  const s = await open(t, ({ here }) => run(here, "push", "-q", "-u", "origin", "work"));
  assert.doesNotMatch(s.said(), /Open PR/);
  s.source.message.set_value("Work");
  await s.press("commit");
  await s.press("push");
  assert.match(s.said(), /Open PR/);
});
test("a branch is published, and then pulled from", async t => {
  const s = await open(t, ({ here }) => {
    run(here, "add", "-A");
    run(here, "commit", "-qm", "Work");
  });
  assert.match(s.said(), /Only on this computer/);
  await s.press("push");
  assert.equal(run(s.there, "rev-parse", "work"), s.git("rev-parse", "HEAD"));
  const other = `${s.here}-2`;
  run(s.here, "clone", "-q", "-b", "work", s.there, other);
  run(other, "config", "user.name", "Pia");
  run(other, "config", "user.email", "p@example.com");
  writeFileSync(join(other, "b.txt"), "pia\n");
  run(other, "commit", "-qam", "From Pia");
  run(other, "push", "-q");
  await s.press("fetch");
  assert.match(s.said(), /1 to pull[^]*Pull 1/);
  await s.press("pull");
  assert.equal(readFileSync(join(s.here, "b.txt"), "utf8"), "pia\n");
});
test("an update that conflicts changes nothing, and offers help", async t => {
  const s = await open(t, ({ here, put }) => {
    run(here, "add", "-A");
    run(here, "commit", "-qm", "Work");
    run(here, "checkout", "-q", "main");
    put("a.txt", "three\n");
    run(here, "commit", "-qam", "On main");
    run(here, "push", "-q", "origin", "main");
    run(here, "checkout", "-q", "work");
  });
  const head = s.git("rev-parse", "HEAD");
  await s.press("source-menu-update");
  assert.match(s.said(), /main conflicts with this branch in 1 file: a\.txt\. Nothing was changed\./);
  assert.match(s.said(), /Merge and have Claude fix them/);
  assert.deepEqual([s.git("rev-parse", "HEAD"), s.git("status", "--porcelain")], [head, ""]);
});
test("changes are put aside, brought back, and only deleted after a question", async t => {
  const s = await open(t);
  s.source.message.set_value("Half done");
  await s.press("source-menu-stash");
  assert.equal(s.git("status", "--porcelain"), "");
  assert.match(s.said(), /Half done/);
  const { hash } = s.source.past.stashes[0];
  await s.press(`stash-apply-${hash}`, `stash-${hash}`);
  assert.equal(readFileSync(join(s.here, "a.txt"), "utf8"), "two\n");
  await s.press(`stash-drop-${hash}`, `stash-${hash}`);
  assert.equal(s.source.past.stashes.length, 1, "not before you said so");
  await s.press("ask-yes");
  assert.equal(s.source.past.stashes.length, 0);
});
test("in a teammate's branch you can look and pull, but not commit, push or discard", async t => {
  const s = await open(t);
  state.shared.set("canopy.remote", { prs: [], reviews: [{ repo: s.here, branch: "work", author: "pia", number: 4, title: "x", url: "u" }] });
  s.source.message.set_value("Mine now");
  state.clicks = new Map();
  assert.match(s.said(), /This is pia's branch|This is pia&#39;s branch/);
  for (const id of ["commit", "push", "stage-all", "discard-all", "source-menu-push", "source-menu-stash", "source-menu-branches"])
    assert.ok(!state.clicks.has(id), id);
  assert.ok(state.clicks.has("fetch"));
});
