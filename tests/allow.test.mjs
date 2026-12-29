// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";

const { Allow, startIn, what } = await import("../mod/allow.js"), { Chat } = await import("../mod/chat.js");
const theirs = { path: "/w/theirs", repo: "/r", branch: "theirs", tickets: [] }, own = { ...theirs, path: "/w/own", branch: "own" }, spec = { space: "s1", folder: theirs.path, name: "Claude", argv: ["claude"] };
state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
/** The window with a teammate's worktree in it, whose branch brings `files` along. */
function given(files, mark = "m1") {
  state.shared = new Map(Object.entries({ "canopy.config": { agent: ["claude"] }, "canopy.local": { repos: [{ path: "/r", name: "r", default: "main", host: "github", worktrees: [theirs, own] }] },
    "canopy.remote": { prs: [], reviews: [{ repo: "/r", number: 1, branch: "theirs", author: "sam" }] } }));
  state.ran = []; state.overlays = [];
  state.exec = async () => files ? { code: 0, stdout: JSON.stringify({ files, mark }), stderr: "" } : { code: 1, stdout: "", stderr: "no" };
}
const texts = part => part.render(cx).texts("#101010").map(x => x.text).join(" | ");

test("in your own worktree the AI tool starts right away", async () => {
  given([]);
  assert.equal(await startIn(own, spec), true);
  assert.deepEqual(state.ran.map(r => r[0]), ["tab.new"]);
});
test("in a teammate's it asks first, says what the branch changes, and remembers the yes until that is something else", async () => {
  given([{ path: ".claude/settings.json", gone: false }]);
  assert.equal(await startIn(theirs, spec), false);
  assert.deepEqual(state.ran, []);
  state.props = state.overlays[0].props;
  const ask = new Allow();
  ask.init(null, cx);
  assert.match(texts(ask), /This branch is sam's.*Read this file first.*\.claude\/settings\.json.*run commands by themselves/);
  click(ask, "allow-start");
  assert.deepEqual(state.ran[0], ["tab.new", { space: "s1", folder: theirs.path, name: "Claude", argv: ["claude"], focus: true }]);
  assert.equal(await startIn(theirs, spec), true);
  state.exec = async () => ({ code: 0, stdout: JSON.stringify({ files: [], mark: "m2" }), stderr: "" });
  assert.equal(await startIn(theirs, spec), false);
});
test("it asks when it can't tell, too, and that yes is only for once", async () => {
  given(null);
  assert.equal(await startIn(theirs, spec), false);
  state.props = state.overlays[0].props;
  const ask = new Allow();
  ask.init(null, cx);
  assert.match(texts(ask), /Couldn't check/);
  click(ask, "allow-start");
  assert.equal(state.ran.length, 1);
  assert.equal(await startIn(theirs, spec), false);
});
test("nothing starts by itself in a teammate's worktree", () => {
  given([]);
  const chat = new Chat();
  state.spaces = [{ id: "s1", active: true, folder: theirs.path, tabs: [{ id: "t1", active: true }] }];
  state.panes = [{ tab: "t1", terminal: "x1", cwd: theirs.path }];
  chat.closing = new Set(); chat.since = new Map([["s1", 0]]); chat.known = new Set(["s1"]);
  chat.keep();
  assert.deepEqual([state.ran, state.overlays], [[], []]);
  chat.width = 900;
  assert.match(texts(chat), /Start Claude when you're ready/);
  state.spaces[0].folder = own.path;
  chat.since = new Map([["s1", 0]]);
  chat.keep();
  assert.equal(state.ran[0]?.[0], "tab.new", "in your own it does");
  state.spaces = []; state.panes = [];
});
test("each kind of file says what it does", () => {
  assert.match(what(".mcp.json"), /Starts other programs/);
  for (const path of [".claude/settings.json", "a/.codex/config.toml", ".gemini/settings.json", ".claude/hooks/x.sh"]) assert.match(what(path), /run commands/);
  for (const path of ["AGENTS.md", ".claude/skills/x/SKILL.md"]) assert.match(what(path), /Instructions/);
});
