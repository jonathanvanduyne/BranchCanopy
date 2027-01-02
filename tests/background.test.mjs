// Run: node --test tests/*.mjs. What BranchCanopy does while its window is open, with a clock that this file turns.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { state } from "../design/draw.mjs";

const { Background } = await import("../mod/background.js"),
  lie = await import("../mod/arrange.js"),
  { kept } = await import("../mod/kept.js");
const real = Date.now,
  tree = (branch, more) => ({ path: `/w/${branch}`, branch, tickets: [], dirty: 0, stamp: "1", ...more });
let now, answers, asked;
/** Everything that is still to come of what already runs. */
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise(done => setImmediate(done));
};

/** A window that is open: `pass(ms)` lets time go by, and runs what is due. What a helper prints is in `answers`, by its file and what it is asked. */
async function open(settings = {}) {
  const timers = [],
    cx = {
      notify() {},
      sleep: () => new Promise(done => setImmediate(done)),
      spawn: fn => fn(cx),
      timer: { every: (ms, fn) => timers.push({ ms, fn, due: now + ms }), after() {} },
    };
  state.files["/app/canopy.json"] = JSON.stringify({ repos: ["/shop"], poll_seconds: 60, ...settings });
  const background = new Background();
  background.start(cx);
  await settle();
  return {
    background,
    async pass(ms) {
      for (const end = now + ms; now < end;) {
        now = Math.min(end, Math.min(...timers.map(t => t.due)));
        for (const t of timers)
          if (t.due <= now) {
            t.due = now + t.ms;
            t.fn(cx);
          }
        await settle();
      }
    },
  };
}
const times = what => asked.filter(a => a === what).length;

beforeEach(() => {
  now = 1e12;
  Date.now = () => now;
  asked = [];
  answers = {
    "status.py local": { repos: [{ path: "/shop", name: "shop", default: "main", worktrees: [tree("a"), tree("b")] }] },
    "status.py remote": { at: "2026-12-29T00:00:00Z", prs: [], reviews: [], new: [], tickets: {}, tracker: "ok", failed: [], error: null },
    "stack.py state": { stacks: {} },
    "testing.py state": {},
  };
  Object.assign(state, { shared: new Map(), files: {}, spaces: [], agents: [], panes: [], overlays: [], told: [], ran: [], hc: null });
  state.exec = async (_python, args) => {
    const file = args.findIndex(a => /\.py$/.test(a)),
      what = `${args[file].split("/").pop()} ${args[file + 1]}`,
      answer = answers[what];
    asked.push(what);
    return answer instanceof Error ? { code: 1, stdout: "", stderr: answer.message } : { code: 0, stdout: JSON.stringify(answer ?? null), stderr: "" };
  };
});
afterEach(() => {
  Date.now = real;
});

test("it looks at the worktrees every five seconds, and at pull requests as often as the settings say", async () => {
  const window = await open();
  assert.deepEqual([times("status.py local"), times("status.py remote")], [1, 1]);
  assert.deepEqual(
    kept.local.get().repos[0].worktrees.map(w => w.branch),
    ["a", "b"],
  );
  await window.pass(20000);
  assert.deepEqual([times("status.py local"), times("status.py remote")], [5, 1]);
  await window.pass(45000);
  assert.equal(times("status.py remote"), 2);
});
test("somebody who asks gets a look right away, and so does a new branch", async () => {
  const window = await open();
  kept.refresh.set(now);
  await window.pass(300);
  assert.equal(times("status.py remote"), 2);
  answers["status.py local"].repos[0].worktrees.push(tree("c"));
  await window.pass(5400);
  assert.equal(times("status.py remote"), 3);
});
test("after a failure the last answer stays, with what went wrong", async () => {
  answers["status.py remote"].prs = [{ repo: "/shop", number: 1, branch: "a", url: "u", checks: {} }];
  const window = await open();
  answers["status.py remote"] = new Error("GitHub is down");
  answers["status.py local"] = new Error("no git");
  kept.refresh.set(now);
  await window.pass(5000);
  assert.deepEqual([kept.remote.get().prs.length, kept.remote.get().error, kept.looking.get()], [1, "GitHub is down", false]);
  assert.deepEqual([kept.local.get().repos[0].worktrees.length, window.background.error], [2, "no git"]);
});
test("what is on hold is forgotten with its worktree, but not when its repository couldn't be read", async () => {
  kept.aside.set({ "/w/a": { branch: "a", aside: true }, "/w/gone": { branch: "gone", aside: true } });
  answers["status.py local"].repos[0].error = "no";
  const window = await open();
  assert.equal(Object.keys(kept.aside.get()).length, 2);
  answers["status.py local"].repos[0].error = null;
  await window.pass(5000);
  assert.deepEqual(Object.keys(kept.aside.get()), ["/w/a"]);
});
test("it tells you once about checks that begin to fail, and about new comments", async () => {
  const pr = { repo: "/shop", number: 1, branch: "a", url: "u", checks: { bad: 0 } };
  answers["status.py remote"].prs = [pr];
  const window = await open();
  answers["status.py remote"] = {
    ...answers["status.py remote"],
    prs: [{ ...pr, checks: { bad: 2 } }],
    new: [{ repo: "/shop", pr: 1, branch: "a", kind: "thread", author: "ann", text: "Why?" }],
  };
  kept.refresh.set(now);
  await window.pass(300);
  assert.deepEqual(
    state.told.filter(n => !n.system).map(n => n.title),
    ["Checks fail on #1", "ann commented on #1"],
  );
  state.told = [];
  answers["status.py remote"].new = [];
  kept.refresh.set(now);
  await window.pass(300);
  assert.deepEqual(state.told, []);
});
test("a chat counts as finished once it was quiet for two seconds, and not while you look at it", async () => {
  const chat = status => {
      state.agents = [{ address: "1", space: "s", space_name: "a", status, focused: true }];
    },
    window = await open();
  const titles = () => state.told.map(n => n.title);
  chat("working");
  await window.pass(4000);
  chat("idle");
  await window.pass(1000);
  chat("working");
  await window.pass(4000);
  assert.deepEqual(titles(), []);
  chat("blocked");
  await window.pass(4000);
  assert.deepEqual(titles(), []); // the window is in front, with this chat in it
  chat("working");
  await window.pass(4000);
  state.agents = [{ ...state.agents[0], focused: false }];
  await window.pass(1000);
  state.agents = [{ ...state.agents[0], status: "done" }];
  await window.pass(4000);
  assert.deepEqual(titles(), ["Claude is finished"]);
});
test("a finished chat stays your turn until you reply in it, also after a restart", async () => {
  const chat = (status, focused = true) => {
    state.agents = status ? [{ address: "1", space: "s", space_name: "a", status, focused }] : [];
  };
  state.spaces = [{ id: "s", name: "a", folder: "/w/a", active: true, tabs: [] }];
  let window = await open();
  const waits = () => Object.keys(kept.turns.get() ?? {});
  chat("idle");
  await window.pass(4000);
  assert.deepEqual(waits(), [], "a chat that never did anything");
  chat("working");
  await window.pass(4000);
  chat("blocked");
  await window.pass(4000);
  assert.deepEqual(waits(), [], "a question has the red dot");
  chat("working");
  await window.pass(4000);
  chat("done");
  await window.pass(4000);
  assert.deepEqual(waits(), ["/w/a"], "also when you look at it");
  chat("idle");
  window = await open();
  await window.pass(4000);
  assert.deepEqual(waits(), ["/w/a"]);
  chat("working");
  await window.pass(4000);
  assert.deepEqual(waits(), []);
  chat("idle");
  await window.pass(4000);
  chat(null);
  await window.pass(4000);
  assert.deepEqual(waits(), [], "you closed the chat");
});
test("a test run that is asked for runs once, and says how it went", async () => {
  answers["testing.py run"] = { state: "failed", failed: 1, passed: 2, failures: [], ran: [], alone: [], stamp: "1" };
  const window = await open();
  kept.testAsk.set({ path: "/w/a", all: false, at: now });
  await window.pass(3000);
  assert.equal(times("testing.py run"), 1);
  assert.equal(kept.tests.get()["/w/a"].failed, 1);
  assert.deepEqual(
    state.told.map(n => n.title),
    ["1 test failed"],
  );
});
test("a run that couldn't start leaves the last result, and no first run stays on for good", async () => {
  answers["testing.py run"] = new Error("no python");
  const window = await open();
  const run = async path => {
    kept.testAsk.set({ path, all: false, at: now });
    await window.pass(3000);
    return kept.tests.get()[path];
  };
  const first = await run("/w/a");
  assert.deepEqual([first.state, first.running, first.error], ["stopped", false, "no python"]);
  kept.tests.set({ "/w/a": { path: "/w/a", running: true, failures: [], ran: [] } });
  await window.pass(11000);
  assert.equal(kept.tests.get()["/w/a"], undefined, "it was cut off, as when the computer went off");
  answers["testing.py state"] = { "/w/b": { path: "/w/b", state: "passed", failures: [], ran: [], stamp: "1" } };
  assert.deepEqual([(await run("/w/b")).state, kept.tests.get()["/w/b"].error], ["passed", "no python"]);
  answers["testing.py state"] = { "/w/b": { path: "/w/b", running: true, failures: [], ran: [] } };
  const other = await run("/w/b");
  assert.deepEqual([other.running, other.error], [true, undefined], "another window runs it: that one goes on");
});
test("no notice comes for a run that the island Checks shows", async () => {
  const was = state.layout;
  state.layout = JSON.parse(JSON.stringify(was));
  const shows = tree => {
    const at = lie.arrangementOf(tree);
    return lie.treeWith(tree, { ...at, columns: [...at.columns, { size: { weight: 1 }, places: [{ size: { weight: 1 }, islands: ["checks"], shown: "checks" }] }], away: ["plan"] }); // prettier-ignore
  };
  try {
    state.layout = shows(state.layout);
    state.spaces = [{ id: "s1", folder: "/w/a", active: true, tabs: [] }];
    answers["testing.py run"] = { state: "failed", failed: 1, passed: 2, failures: [], ran: [], alone: [], stamp: "1" };
    const window = await open();
    kept.testAsk.set({ path: "/w/a", all: false, at: now });
    await window.pass(3000);
    assert.deepEqual([times("testing.py run"), state.told.length], [1, 0]);
  } finally {
    state.layout = was;
  }
});
test("a run says how far it is while you look at that worktree", async () => {
  let done;
  const exec = state.exec;
  state.exec = (python, args) => (args.includes("run") ? new Promise(ok => (done = ok)) : exec(python, args));
  state.spaces = [{ id: "s1", folder: "/w/a", active: true, tabs: [] }];
  const window = await open();
  kept.tests.set({ "/w/a": { state: "failed", failures: [{ name: "a" }], fixed: [{ name: "b" }], ran: [{}], alone: [], stamp: "1" } });
  kept.testAsk.set({ path: "/w/a", all: false, auto: true, at: now });
  await window.pass(1000);
  const first = kept.tests.get()["/w/a"];
  assert.deepEqual([first.running, first.failures, first.before.map(f => f.was ?? "broken")], [true, [], ["broken", "fixed"]], "at once it is looked at again");
  answers["testing.py state"] = { "/w/a": { path: "/w/a", running: true, now: { kind: "types", at: now, about: 3 }, ran: [], failures: [] } };
  await window.pass(3000);
  assert.deepEqual([kept.tests.get()["/w/a"].now.kind, kept.tests.get()["/w/a"].auto], ["types", true]);
  done({ code: 0, stdout: JSON.stringify({ state: "passed", failures: [], ran: [], stamp: "1" }), stderr: "" });
  await window.pass(3000);
  assert.deepEqual([kept.tests.get()["/w/a"].state, kept.tests.get()["/w/a"].now], ["passed", undefined]);
});
test("once the chat has done what it was asked to fix, it is checked once", async () => {
  const chat = { space: "s1", tab: "t", address: "t1", status: "idle" };
  state.spaces = [{ id: "s1", folder: "/w/a", active: true, tabs: [] }];
  state.agents = [chat];
  const window = await open();
  kept.recheck.set({ "/w/a": { at: now, branch: "a" } });
  await window.pass(5000);
  assert.equal(times("testing.py run"), 0, "it hasn't begun yet");
  chat.status = "working";
  await window.pass(4000);
  chat.status = "done";
  await window.pass(1500);
  chat.status = "working"; // it only took a breath
  await window.pass(4000);
  assert.equal(times("testing.py run"), 0);
  chat.status = "done";
  await window.pass(6000);
  assert.deepEqual([times("testing.py run"), kept.recheck.get()], [1, {}]);
  await window.pass(20000);
  assert.equal(times("testing.py run"), 1);
  kept.recheck.set({ "/w/a": { at: now, branch: "a" } });
  await window.pass(70000);
  assert.deepEqual([times("testing.py run"), kept.recheck.get()], [1, {}], "a chat that never begins doesn't keep it waiting");
});
test("another branch that came into the worktree meanwhile isn't run, and neither is somebody else's", async () => {
  const chat = { space: "s1", tab: "t", address: "t1", status: "working" };
  state.spaces = [{ id: "s1", folder: "/w/a", active: true, tabs: [] }];
  state.agents = [chat];
  const window = await open();
  const remote = kept.remote.get(),
    theirs = {
      repo: "/shop",
      branch: "a",
      number: 9,
      mine: false,
      author: "sam",
      checks: {},
      tickets: [],
      needs: [],
      threads: {},
      reviewers: [],
      unresolved: [],
    };
  for (const [branch, prs] of [
    ["before", []],
    ["a", [theirs]],
  ]) {
    kept.remote.set({ ...remote, prs });
    kept.recheck.set({ "/w/a": { at: now, branch } });
    chat.status = "working";
    await window.pass(3000);
    chat.status = "done";
    await window.pass(8000);
    assert.deepEqual([times("testing.py run"), kept.recheck.get()], [0, {}], branch);
  }
});
test("what was asked for before the window opened isn't done now", async () => {
  kept.testAsk.set({ path: "/w/a", at: 1 });
  kept.stopAsk.set({ path: "/w/a", at: 1 });
  kept.stops.set({ "/w/a": { busy: true } });
  const window = await open();
  await window.pass(3000);
  assert.deepEqual([times("testing.py run"), times("stack.py stop"), kept.stops.get()], [0, 0, {}]);
});

/** The window with worktree a open, whose AI tool asks for something with app.py. Returns the answer. */
async function chatAsks(ask, more = {}) {
  state.spaces = [{ id: "s1", folder: "/w/a", active: true, tabs: [{ id: "chat", name: "claude" }] }];
  state.panes = [{ space: "s1", tab: "chat", folder: "/w/a", terminal: "t1" }];
  Object.assign(answers, more);
  const window = await open();
  state.files["/app/canopy-data/app-ask.json"] = JSON.stringify({ id: "1", path: "/w/a", at: now, ...ask });
  await window.pass(2000);
  return { window, answer: JSON.parse(state.files["/app/canopy-data/app-answer.json"] ?? "null") };
}
const app = more => ({ stacks: { "/w/a": { main: false, set: true, running: false, taken: false, alive: false, url: "http://localhost:4110", ...more } } });
const opened = () => state.ran.filter(([what]) => what === "tab.new").map(([, spec]) => spec);

test("an app that the chat asks for starts once, in a tab of its worktree, and the chat stays in front", async () => {
  const { window, answer } = await chatAsks({ what: "start" }, { "stack.py state": app() });
  assert.deepEqual(answer, { id: "1", busy: true });
  state.spaces[0].tabs.push({ id: "app", name: "App" });
  await window.pass(5000);
  assert.deepEqual(JSON.parse(state.files["/app/canopy-data/app-answer.json"]), { id: "1" });
  assert.equal(kept.stackTabs.get()["/w/a"], "app");
  assert.deepEqual(
    opened().map(({ space, name, folder, focus }) => [space, name, folder, focus]),
    [["s1", "App", "/w/a", false]],
  );
});
test("the chat can't start what already starts, a teammate's app, or one of a worktree that isn't there", async () => {
  assert.deepEqual((await chatAsks({ what: "start" }, { "stack.py state": app({ alive: true }) })).answer, { id: "1" });
  assert.match((await chatAsks({ what: "start", path: "/elsewhere" })).answer.error, /doesn't show this worktree/);
  assert.match((await chatAsks({ what: "constructor" })).answer.error, /doesn't show this worktree/);
  const theirs = { "status.py remote": { ...answers["status.py remote"], reviews: [{ repo: "/shop", branch: "a", author: "sam" }] } };
  assert.match((await chatAsks({ what: "start" }, theirs)).answer.error, /teammate's branch/);
  assert.match((await chatAsks({ what: "stop" }, theirs)).answer.error, /teammate's branch/);
  assert.deepEqual([opened(), times("stack.py stop")], [[], 0]);
});
test("a teammate's worktree stays one for the chat when it switches the branch in it", async () => {
  kept.allowed.set({ "/w/a": "mark" });
  for (const what of ["start", "stop"]) assert.match((await chatAsks({ what }, { "stack.py state": app() })).answer.error, /teammate's branch/);
  assert.deepEqual([opened(), times("stack.py stop")], [[], 0]);
});
test("while an app is being stopped, the chat neither starts it nor stops it again", async () => {
  for (const what of ["start", "stop"]) {
    const { window } = await chatAsks({ what: "log" }, { "stack.py state": app({ alive: true, running: true }) });
    kept.stops.set({ "/w/a": { busy: true } });
    state.files["/app/canopy-data/app-ask.json"] = JSON.stringify({ id: "2", path: "/w/a", at: Date.now(), what });
    await window.pass(2000);
    assert.match(JSON.parse(state.files["/app/canopy-data/app-answer.json"]).error, /being stopped right now/);
  }
  assert.deepEqual([opened(), times("stack.py stop")], [[], 0]);
});
test("two apps that start at once each keep their own tab", async () => {
  const { window } = await chatAsks({ what: "start" }, { "stack.py state": app() });
  state.spaces.push({ id: "s2", folder: "/w/b", tabs: [{ id: "other", name: "App" }] });
  await window.pass(1000);
  assert.equal(kept.stackTabs.get()?.["/w/a"], undefined);
  state.spaces[0].tabs.push({ id: "app", name: "App" });
  await window.pass(1000);
  assert.equal(kept.stackTabs.get()["/w/a"], "app");
});
test("a question of the chat that is too old is left alone", async () => {
  assert.equal((await chatAsks({ what: "start", at: now - 60000 }, { "stack.py state": app() })).answer, null);
  assert.deepEqual(opened(), []);
});
test("the chat hears why its app wasn't stopped, and reads what the app said", async () => {
  assert.match((await chatAsks({ what: "stop" }, { "stack.py state": app({ running: true }) })).answer.error, /started outside BranchCanopy/);
  assert.match((await chatAsks({ what: "log" })).answer.error, /no tab of this app/);
  kept.stackTabs.set({ "/w/a": "chat" });
  state.hc = async ([what, terminal]) => ({ code: 0, stdout: `${what} ${terminal}\nready\n\n`, stderr: "" });
  assert.deepEqual((await chatAsks({ what: "log" })).answer, { id: "1", text: "read t1\nready" });
});
test("your AI tool is told about the apps once one can start, and again when the settings change", async () => {
  const window = await open();
  await window.pass(20000);
  assert.equal(times("app.py teach"), 0);
  answers["stack.py state"] = app();
  await window.pass(20000);
  assert.equal(times("app.py teach"), 1);
  state.files["/app/canopy.json"] = JSON.stringify({ repos: ["/shop"], poll_seconds: 60, agent: ["codex"] });
  await window.pass(20000);
  assert.equal(times("app.py teach"), 2);
});
test("a repository that is taken off the list takes its cards along right away", async () => {
  const { pass } = await open();
  await pass(600);
  const before = times("status.py local");
  answers["status.py local"] = { repos: [] };
  kept.config.set({ ...kept.config.get(), repos: [] });
  await pass(600);
  assert.equal(times("status.py local"), before + 1);
  assert.deepEqual(kept.local.get().repos, []);
});
