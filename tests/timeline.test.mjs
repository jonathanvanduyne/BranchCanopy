// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { planned, timeline } from "../mods/canopy/timeline.js";

const read = job => timeline(job, "Claude").map(s => `${s.state} ${s.name}`);
const read3 = job => read(job).slice(0, 3);

test("before it starts, everything is still to come", () =>
  assert.deepEqual(read({ kind: "create", existing: true }), [
    "later Getting the latest",
    "later Checking out the files",
    "later Starting Claude",
    "later Loading the files",
  ]));
test("the line grows down with the job", () => {
  assert.deepEqual(read3({ kind: "create", state: "asked", steps: [] }), [
    "now Getting the latest",
    "later Checking out the files",
    "later Pushing the branch",
  ]);
  const now = { kind: "create", state: "running", steps: ["Getting the latest", "Checking out the files"], times: [1000, 3400] };
  assert.deepEqual(read3(now), ["done Getting the latest", "now Checking out the files", "later Pushing the branch"]);
  assert.deepEqual(
    timeline(now, "Claude").map(s => s.took),
    [2, null, null, null, null],
  );
});
test("a branch that stays here has no push to wait for", () => assert.ok(!planned({ kind: "create", local: true }, "Claude").includes("Pushing the branch")));
test("a step it skipped isn't shown as still to come, and one that wasn't planned shows", () => {
  assert.deepEqual(read({ kind: "create", state: "running", steps: ["Getting the latest", "Starting Claude"] }), [
    "done Getting the latest",
    "now Starting Claude",
    "later Loading the files",
  ]);
  assert.deepEqual(read({ kind: "remove", state: "running", steps: ["Checking it once more", "Stopping its app"] }), [
    "done Checking it once more",
    "now Stopping its app",
    "later Deleting the folder",
  ]);
});
test("the planned steps are the ones that the job tells", () => {
  const code = ["jobs.js", "worktree.py"].map(f => readFileSync(new URL(`../mods/canopy/${f}`, import.meta.url), "utf8")).join("\n");
  for (const job of [{ kind: "create" }, { kind: "open" }, { kind: "open", plain: true }, { kind: "remove" }])
    for (const step of planned(job, "${agentName()}")) assert.ok(code.includes(step), step);
});
