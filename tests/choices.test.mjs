// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { choices, hint } from "../mod/choices.js";
import { CARD_ICONS } from "../mod/defaults.js";

const pr = { number: 7, title: "Sort the list", url: "https://x/7", needs: [], unresolved: [], checks: {}, reviewers: [], threads: {} },
  all = { on: CARD_ICONS, tracker: "Jira", host: "GitHub" };
const ids = more => choices({ ...all, ...more }).map(c => c.id);

test("the menu has what there is, and On hold and Remove always", () => {
  assert.deepEqual(ids({}), ["tests", "hold", "remove"]);
  assert.deepEqual(
    ids({
      tickets: [
        ["AB-1", null],
        ["AB-2", null],
      ],
      pr,
      stack: ["Stopped", "neutral"],
    }),
    ["ticket-AB-1", "ticket-AB-2", "pull", "stack", "tests", "hold", "remove"],
  );
  assert.deepEqual(ids({ on: [], tickets: [["AB-1", null]], pr }), ["hold", "remove"]);
});
test("sticky notes are written from the menu, and it tells what the first one says", () => {
  assert.deepEqual(ids({ notes: null }), ["tests", "hold", "remove"]); // turned off in the settings
  const row = notes => {
    const c = choices({ ...all, notes }).find(c => c.id === "notes");
    return [c.title, c.about];
  };
  assert.deepEqual(ids({ notes: [] }), ["tests", "notes", "hold", "remove"]);
  assert.equal(row([])[0], "Write a sticky note");
  assert.deepEqual(row(["try 0 accounts"]), ["See the sticky note", "try 0 accounts"]);
  assert.deepEqual(row(["", "ask Ann"]), ["See the 2 sticky notes", "ask Ann"]);
});
test("it says in words what a row does and how things stand", () => {
  const [ticket, pull, stack, tests] = choices({
    ...all,
    tickets: [["AB-1", { status: "In Progress", summary: "Sort" }]],
    pr,
    stack: ["Running", "positive"],
    tests: { state: "failed", failed: 3, passed: 1, stamp: "a" },
    stamp: "a",
    ticketUrl: k => `t/${k}`,
  });
  assert.deepEqual([ticket.title, ticket.about, ticket.url], ["Open AB-1 in Jira", "In Progress  ·  Sort", "t/AB-1"]);
  assert.equal(pull.title, "See pull request #7 on GitHub");
  assert.match(pull.about, /Sort the list$/);
  assert.deepEqual([stack.title, stack.tone], ["Your app is running", "positive"]);
  assert.deepEqual([tests.title, tests.about, tests.tone], ["See the checks", "3 tests failed", "negative"]);
  for (const c of choices({ ...all })) assert.ok(c.title && c.about);
});
test("a number in the menu always does the same, whatever else is in it", () => {
  const keys = more => Object.fromEntries(choices({ ...all, notes: [], ...more }).map(c => [c.id, c.key]));
  const tickets = [
      ["AB-1", null],
      ["AB-2", null],
    ],
    full = keys({ tickets, pr, stack: ["Running", "positive"], stoppable: true });
  assert.deepEqual(full, { "ticket-AB-1": 1, "ticket-AB-2": null, pull: 2, stack: 3, tests: 4, notes: 5, hold: 6, remove: 7 });
  for (const more of [{}, { pr }, { stack: ["Stopped", "neutral"] }, { notes: null }, { on: [] }])
    for (const [id, key] of Object.entries(keys(more))) assert.equal(key, full[id], id);
  assert.deepEqual(
    choices({ ...all, home: true, others: [{ path: "/api", title: "api", doing: [] }] }).map(c => c.key),
    [1, 2, 3],
  );
  assert.equal(choices({ ...all, stack: ["Running", "positive"], stoppable: true }).find(c => c.id === "stack").stop, true);
});
test("where the pull request would be, you can open one, or see the one that is over", () => {
  const pull = more => choices({ ...all, ...more }).find(c => c.id === "pull");
  assert.equal(pull({}), undefined);
  assert.equal(pull({ canOpen: true }).title, "Open a pull request…");
  assert.deepEqual([pull({ canOpen: true, ended: { number: 6, state: "merged", url: "u" } }).about], ["Merged"]);
});
test("the dots tell the most pressing thing, and nothing when all is quiet", () => {
  const failed = { state: "failed", failed: 1, stamp: "a" },
    stack = ["Running", "positive"];
  assert.deepEqual(hint({ on: CARD_ICONS, stack, tests: failed, stamp: "a" }), ["negative", "Checks: 1 test failed"]);
  assert.deepEqual(hint({ on: CARD_ICONS, stack, tests: failed, stamp: "changed since" }), ["positive", "App: Running"]);
  assert.equal(hint({ on: CARD_ICONS, stack: ["Stopped", "neutral"] }), null);
  assert.equal(hint({ on: ["pull"], stack, tests: failed, stamp: "a" }), null);
});
test("what says Run runs, and what shows something only shows it", () => {
  const go = more =>
    choices({ ...all, stack: ["Stopped", "neutral"], ...more })
      .filter(c => c.go)
      .map(c => c.id);
  assert.deepEqual(go({}), ["stack", "tests"]);
  assert.deepEqual(go({ stack: ["Starting", "warning"], starting: true }), ["tests"], "it isn't started twice");
  assert.deepEqual(go({ stack: ["Running", "positive"], tests: { state: "passed", passed: 1 } }), []);
});
