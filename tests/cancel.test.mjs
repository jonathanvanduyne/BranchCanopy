// Run: node --test tests/*.mjs. A new worktree can be cancelled while it is being made, and then everything is as it was.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { New } = await import("../mod/new.js"),
  { Jobs } = await import("../mod/jobs.js"),
  { busy } = await import("../mod/data.js"),
  { kept } = await import("../mod/kept.js"),
  { timeline } = await import("../mod/timeline.js");

const live = { ...cx, sleep: () => new Promise(done => setTimeout(done, 2)) };
function begin() {
  Object.assign(state, {
    theme: themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8"))),
    props: { part: "new", repo: "/shop", overlay: "1" },
    files: {},
    ran: [],
    closed: [],
    spaces: [],
    shared: new Map([
      ["canopy.config", { repos: ["/shop"], agent: ["claude"], tickets: "none" }],
      ["canopy.local", { repos: [{ path: "/shop", name: "shop", default: "main", host: "github", worktrees: [] }] }],
    ]),
  });
  const n = new New();
  n.init(null, cx);
  n.paste.set_value("Teach the owls");
  n.name.set_value("owls");
  n.reading = false;
  return n;
}
const answer = what => ({ code: 0, stdout: JSON.stringify(what), stderr: "" });

test("the × is there while it is being made, and the dialog is back as it was", async () => {
  let looked = 0;
  const n = begin(),
    jobs = new Jobs(async () => looked++);
  n.create(cx);
  kept.job.set({ ...kept.job.get(), state: "running" });
  let end;
  state.exec = () => new Promise(done => (end = done));
  const making = jobs.create(kept.job.get(), live);
  click(n, "job-cancel");
  assert.ok(kept.job.get().cancel);
  assert.throws(() => click(n, "job-cancel"), /Nothing to click/, "once is enough");
  assert.ok(busy(), "it is locked until everything is taken back");
  await live.sleep();
  await live.sleep();
  assert.equal(kept.job.get().steps.at(-1), "Taking it back");
  end(answer({ cancelled: true, left: [] }));
  await making;
  assert.ok(!busy());
  assert.equal(looked, 1, "a worktree that is gone again isn't on the list anymore");
  n.follow(cx);
  assert.equal(n.paste.value(), "Teach the owls");
  assert.match(n.render(cx).html(), /Create and push branch/);
  assert.equal(n.error, null);
  state.exec = null;
});
test("cancelled when it was made already: what was made is handed back to be undone", async () => {
  const n = begin(),
    asked = [],
    jobs = new Jobs(async () => {});
  n.create(cx);
  kept.job.set({ ...kept.job.get(), state: "running" });
  jobs.made = async () => click(n, "job-cancel");
  state.exec = async (_program, args) => {
    const mode = args[args.findIndex(a => a.endsWith("worktree.py")) + 1];
    asked.push([mode, args.at(-1)]);
    return answer(mode === "create" ? { path: "/w/owls", error: null, behind: null, undo: { path: "/w/owls", branch: true } } : { left: [] });
  };
  await jobs.create(kept.job.get(), live);
  assert.deepEqual(asked[1], ["undo", JSON.stringify({ path: "/w/owls", branch: true })]);
  assert.equal(kept.job.get().state, "cancelled");
  state.exec = null;
});
test("the timeline of a cancelled one has nothing more to come", () => {
  const job = { kind: "create", state: "running", steps: ["Getting the latest", "Taking it back"], times: [1, 2], cancel: true };
  assert.deepEqual(
    timeline(job, "Claude").map(s => [s.name, s.state]),
    [
      ["Getting the latest", "done"],
      ["Taking it back", "now"],
    ],
  );
});
