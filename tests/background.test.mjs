// Run: node --test tests/*.mjs. What BranchCanopy does while its window is open, with a clock that this file turns.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { state } from "../design/draw.mjs";

const { Background } = await import("../mods/canopy/background.js"),
  { kept } = await import("../mods/canopy/kept.js");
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
  Object.assign(state, { shared: new Map(), files: {}, spaces: [], agents: [], panes: [], overlays: [], told: [], ran: [] });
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
test("what was asked for before the window opened isn't done now", async () => {
  kept.testAsk.set({ path: "/w/a", at: 1 });
  kept.stopAsk.set({ path: "/w/a", at: 1 });
  kept.stops.set({ "/w/a": { busy: true } });
  const window = await open();
  await window.pass(3000);
  assert.deepEqual([times("testing.py run"), times("stack.py stop"), kept.stops.get()], [0, 0, {}]);
});
