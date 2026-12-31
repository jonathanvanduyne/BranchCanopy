// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { claudeReads, progress, ready, steps, trackerOf, trackersFor } from "../mod/start.js";

const claude = { claude: { installed: true, signed: true } },
  on = (host, more) => ({ repos: [{ path: "/r", host }], host, agents: claude, ...more });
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
test("the code host: the one in use has to be signed in to, the other never matters", () => {
  assert.equal(progress(on("github", { github: { signed: false } }), {}).host, false);
  assert.equal(progress(on("github", { github: { signed: true }, azure: { acme: { ok: false } } }), {}).host, true);
  assert.equal(progress(on("azure", { azure: { acme: { ok: true } } }), {}).host, true);
  assert.equal(progress(on("azure", { azure: { acme: { ok: null } } }), {}).host, true, "offline is nothing you have to do");
  assert.equal(progress(on(null, {}), {}).host, true, "no code host to sign in to");
});
test("another code host's own tickets aren't offered, unless you chose them", () => {
  assert.deepEqual(trackersFor("github", {}), ["jira", "github", "none"]);
  assert.deepEqual(trackersFor("azure", {}), ["jira", "azure", "none"]);
  assert.deepEqual(trackersFor("github", { tickets: "azure" }), ["jira", "github", "azure", "none"]);
  assert.deepEqual(trackersFor(null, {}), ["jira", "github", "azure", "none"]);
});
test("the AI tool: signed in, not telling, or one BranchCanopy doesn't know", () => {
  const agent = (tool, set) => progress({ repos: [], agents: { claude: tool, gemini: tool } }, set).agent;
  assert.equal(agent({ installed: true, signed: false }, {}), false);
  assert.equal(agent({ installed: true, signed: null }, { agent: ["gemini"] }), true);
  assert.equal(agent({ installed: false, signed: false }, { agent: ["aider"] }), true);
});
test("Jira: every site in use needs its token, unless Claude reads them", () => {
  const set = { jira: { sites: { "/r": "https://y.atlassian.net" } } },
    tickets = more => progress(on("github", more), set).tickets;
  assert.equal(trackerOf(set), "jira");
  assert.equal(tickets({ site: "https://x.atlassian.net", jira_token: "a@b.c", own_sites: [{ token: null }] }), false);
  assert.equal(tickets({ site: "https://x.atlassian.net", jira_token: "a@b.c", own_sites: [{ token: "b@b.c" }] }), true);
  assert.equal(tickets({ site: "", jira_token: null, own_sites: [{ token: "b@b.c" }] }), true, "no common site");
  assert.equal(tickets({ site: "https://x.atlassian.net", own_sites: [{ token: null }], by_agent: true }), true);
});
test("tickets: optional, and done once chosen and readable", () => {
  const s = on("github", { github: { signed: true } }),
    done = (more, set) => progress({ ...s, ...more }, set).tickets;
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

test("the settings only say that Claude's look at Jira works when it did", () => {
  assert.equal(claudeReads(null, null, null), "unknown");
  assert.equal(
    claudeReads({ asking: false, error: null }, ["A-1"], { "A-1": { error: "Jira didn't return this ticket" }, "B-1": { status: "Done" } }),
    "unknown",
  );
  assert.equal(claudeReads({ asking: false, error: null }, ["A-1"], { "A-1": { status: "Done" } }), "works");
  assert.equal(claudeReads({ asking: false, error: "no connector" }, ["A-1"], { "A-1": { status: "Done" } }), "failed");
  assert.equal(claudeReads({ asking: true, error: null }, [], {}), "reading");
});
test("the sign-in to the code host can wait", () => {
  const now = progress(on("github", { github: { signed: false } }), {});
  assert.equal(ready(now), false);
  assert.equal(ready(now, true), true);
  assert.equal(ready({ ...now, agent: false }, true), false, "the AI tool can't");
});
test("no repository on GitHub: its issues aren't offered as tickets", () => {
  assert.deepEqual(trackersFor("none", {}), ["jira", "none"]);
  assert.deepEqual(trackersFor("none", { tickets: "github" }), ["jira", "github", "none"]);
});
