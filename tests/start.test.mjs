// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { progress, ready, steps, trackerOf } from "../mod/start.js";

const claude = { claude: { installed: true, signed: true } }, on = (host, more) => ({ repos: [{ path: "/r", host }], agents: claude, ...more });
const states = (now, set) => steps(now, set).map(s => s.state);

test("nothing is set up: the first step is the one to do", () => {
  const now = progress({ repos: [], agents: { claude: { installed: false, signed: false } } }, { repos: [] });
  assert.deepEqual(now, { repos: false, agent: false, host: false, tickets: false });
  assert.deepEqual(states(now, { repos: [] }), ["next", "later", "later", "later"]);
  assert.equal(ready(now), false);
});
test("what isn't known yet is being checked, not missing", () => {
  assert.deepEqual(states(undefined, { repos: ["/r"] }), ["checking", "checking", "checking", "checking"]);
  assert.deepEqual(states(undefined, { repos: [] }), ["next", "checking", "later", "checking"]);
  assert.equal(ready(undefined), false);
});
test("the code host: every one that is used has to be signed in to", () => {
  assert.equal(progress(on("github", { github: { signed: false } }), {}).host, false);
  assert.equal(progress(on("github", { github: { signed: true }, azure: { acme: { ok: false } } }), {}).host, false);
  assert.equal(progress(on("azure", { azure: { acme: { ok: true } } }), {}).host, true);
  assert.equal(progress(on("azure", { azure: { acme: { ok: null } } }), {}).host, true, "offline is nothing you have to do");
  assert.equal(progress(on(null, {}), {}).host, true, "no code host to sign in to");
});
test("the AI tool: signed in, not telling, or one BranchCanopy doesn't know", () => {
  const agent = (tool, set) => progress({ repos: [], agents: { claude: tool, gemini: tool } }, set).agent;
  assert.equal(agent({ installed: true, signed: false }, {}), false);
  assert.equal(agent({ installed: true, signed: null }, { agent: ["gemini"] }), true);
  assert.equal(agent({ installed: false, signed: false }, { agent: ["aider"] }), true);
});
test("tickets: optional, and done once chosen and readable", () => {
  const s = on("github", { github: { signed: true } }), done = (more, set) => progress({ ...s, ...more }, set).tickets;
  assert.equal(done({}, {}), false);
  assert.equal(done({}, { tickets: "none" }), true);
  assert.equal(done({}, { tickets: "github" }), true);
  assert.equal(done({ site: "https://a.atlassian.net" }, { tickets: "jira" }), false);
  assert.equal(done({ site: "https://a.atlassian.net", jira_token: "a@b.c" }, { tickets: "jira" }), true);
  assert.equal(done({ boards: { acme: "scope" }, unplaced: [] }, { tickets: "azure" }), false);
  assert.equal(done({ boards: { acme: true }, unplaced: ["r"] }, { tickets: "azure" }), false);
  assert.equal(done({ boards: { acme: true }, unplaced: [] }, { tickets: "azure" }), true);
  const now = progress(s, {});
  assert.equal(ready(now), true);
  assert.deepEqual(states(now, { repos: ["/r"] }), ["done", "done", "done", "next"]);
  assert.equal(trackerOf({ jira: { site: "x" } }), "jira");
});
