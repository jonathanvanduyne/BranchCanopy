// Run: node --test tests/*.mjs. The chat as messages, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { Talk } = await import("../mod/talk.js"),
  { Talks, alwaysOf, asMessages, askIn, changesOf, grouped, heard, opensMenu, showAs, suggestions, summed, terminalOf } = await import("../mod/talks.js"),
  { spaceOf, statusOf } = await import("../mod/data.js"),
  { kept } = await import("../mod/kept.js");

const FILE = "/d/talk/claude.json";
const did = (id, kind, about, more = {}) => ({ k: "did", id, kind, about, tool: kind, state: "done", ...more });
const CHAT = [
  { k: "you", id: "1", text: "Teach them the worm" },
  { k: "says", id: "2", text: "I look at **how** it works." },
  did("3", "read", "disco.ts", { file: "disco.ts" }),
  did("4", "read", "disco.ts", { file: "disco.ts" }),
  did("5", "run", "Look around", { command: "ls", out: "disco.ts" }),
  did("6", "edit", "worm.ts", { file: "worm.ts", add: 3, del: 1 }),
  did("7", "run", "Run the tests", { command: "npm t", out: "1 failed", state: "failed" }),
  { k: "asked", id: "8", pairs: [["How fast?", "Slow"]] },
  { k: "note", text: "You stopped it here" },
];
const QUESTION = { id: "q", terminal: "t2", tab: "two", path: "/w/a", tool: "AskUserQuestion", event: "PreToolUse", input: { questions: [{ question: "How fast?", options: [{ label: "Slow", description: "Four beats" }, { label: "Fast" }] }] } }; // prettier-ignore
const EDIT = { id: "e", terminal: "t2", tab: "two", path: "/w/a", tool: "Edit", event: "PermissionRequest", input: { file_path: "/w/a/worm.ts", old_string: "a\nb\nc", new_string: "a\nB\nc" }, suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "session" }] }; // prettier-ignore

function set({ items = CHAT, asks = [], status = "idle", config = {}, views, chats = ["t2"] } = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"], agent: ["claude"], ...config },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", worktrees: [{ path: "/w/a", branch: "a", tickets: [], dirty: 0 }] }] },
      "canopy.remote": { prs: [], reviews: [], ended: [] },
      "canopy.talk": { file: FILE, chats, asks },
      "canopy.messages": { terminal: "t2", read: true, stamp: "1" },
      "canopy.said": { items },
    }),
  );
  if (views) kept.talkViews.set(views);
  state.spaces = [{ id: "a", name: "a", folder: "/w/a", active: true, status, tabs: [{ id: "one" }, { id: "two", active: true }] }]; // prettier-ignore
  state.panes = [
    { tab: "one", terminal: "t1", cwd: "/w/a" },
    { tab: "two", terminal: "t2", cwd: "/w/a" },
  ];
  state.agents = [{ address: "t2", tab: "two", space: "a", status }];
  state.ran = [];
  state.exec = null;
}
const talk = () => {
  const p = new Talk();
  p.init(null, cx);
  p.look(cx);
  return p;
};
const drawn = p => p.render(cx).html();

test("a chat starts with the hooks, and nobody else's settings are touched", () => {
  set();
  assert.deepEqual(heard(["claude", "--continue"]), ["claude", "--settings", FILE, "--continue"]);
  assert.deepEqual(heard(["/usr/bin/claude"]), ["/usr/bin/claude", "--settings", FILE]);
  for (const own of [["codex"], ["claude", "--settings", "mine.json"], ["claude", "--settings=mine.json"]]) assert.deepEqual(heard(own), own);
  set({ config: { messages: false } });
  assert.deepEqual(heard(["claude"]), ["claude"]);
});

test("messages or terminal: what you chose last, for this chat and for new ones", () => {
  set();
  assert.equal(terminalOf(), "t2");
  assert.equal(asMessages("t2"), true);
  showAs("t2", "terminal");
  assert.deepEqual([asMessages("t2"), asMessages("t9")], [false, false]);
  showAs("t2", "messages");
  showAs("t2", "terminal", false); // for a menu of its own: the next chat still shows as messages
  assert.deepEqual([asMessages("t2"), asMessages("t9")], [false, true]);
  assert.ok(opensMenu("/model") && opensMenu("/resume x") && !opensMenu("/clear") && !opensMenu("/models-of-planes") && !opensMenu("see /model"));
  set({ chats: [] });
  assert.equal(terminalOf(), null); // one that began without the hooks
});

test("what it did in between is one line, and a file counts once", () => {
  const all = grouped(CHAT);
  assert.deepEqual(
    all.map(i => i.k),
    ["you", "says", "deeds", "asked", "note"],
  );
  assert.equal(summed(all[2].items), "Read a file, ran 2 commands, changed a file");
});

test("the messages, with what matters unfolded", () => {
  set();
  const p = talk(),
    page = drawn(p);
  for (const words of [
    "Teach them the worm",
    "how",
    "Read a file, ran a command",
    "worm.ts",
    "+3",
    "Run the tests",
    "Didn't work",
    "How fast?",
    "Slow",
    "You stopped it here",
  ])
    assert.ok(page.includes(words), words);
  assert.ok(!page.includes("Look around") && !page.includes("1 failed"));
  click(p, "deeds-3");
  click(p, "talk-5");
  assert.ok(drawn(p).includes("Look around") && drawn(p).includes("$ ls"));
});

test("a question: a click answers, a number answers, your own words answer", async () => {
  for (const [how, wanted] of [
    [p => click(p, "talk-option-How fast?-1"), "Fast"],
    [p => (p.other.set_value("1"), p.typed()), "Slow"],
    [p => (p.other.set_value("As slow as 3 snails"), p.typed()), "As slow as 3 snails"],
    [p => (p.other.set_value("7"), p.typed()), "7"],
  ]) {
    set({ asks: [QUESTION], items: [] });
    const said = [];
    state.exec = (_program, args) => (said.push(JSON.parse(args.at(-1))), { code: 0, stdout: "null", stderr: "" });
    const p = talk();
    assert.ok(drawn(p).includes("Four beats"));
    how(p);
    await new Promise(r => setTimeout(r, 5));
    assert.equal(askIn("t2"), null, "it leaves at once");
    assert.deepEqual(said.at(-1), { answers: { "How fast?": wanted } });
  }
});

test("a permission shows what would change, and nothing is allowed without a click", async () => {
  set({ asks: [EDIT], items: [] });
  const said = [];
  state.exec = (_program, args) => (said.push(JSON.parse(args.at(-1))), { code: 0, stdout: "null", stderr: "" });
  const p = talk(),
    page = drawn(p);
  assert.ok(page.includes("wants to change") && page.includes("- b") && page.includes("+ B") && page.includes("worm.ts") && !page.includes("/w/a/worm.ts"));
  assert.deepEqual(said, []);
  p.other.set_value("Call it Bea");
  assert.throws(() => click(p, "talk-yes"), "what you wrote belongs to a no");
  click(p, "talk-no");
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(said.at(-1), { no: true, text: "The user said no: Call it Bea" });
});

test("'always' says exactly what, and isn't offered for what can't be put in words", () => {
  const rule = { type: "addRules", behavior: "allow", destination: "localSettings", rules: [{ toolName: "Bash", ruleContent: "npm test:*" }] };
  assert.deepEqual(alwaysOf([rule]), ["Always allow", "Here from now on, without asking:\nBash: npm test:*"]);
  assert.deepEqual(alwaysOf(EDIT.suggestions), ["Allow all edits", "Until this chat ends, without asking:\nEvery change to a file"]);
  for (const other of [[], undefined, [{ type: "setMode", mode: "bypassPermissions" }], [rule, { type: "removeRules" }]]) assert.equal(alwaysOf(other), null);
});

test("the lines of a change, without those that stay", () => {
  assert.deepEqual(changesOf({ old_string: "a\nb\nc\nd", new_string: "a\nb\nX\nd" }), [[" ", "b"], ["-", "c"], ["+", "X"], [" ", "d"]]); // prettier-ignore
  assert.deepEqual(changesOf({ content: "x\ny" }), [["+", "x"], ["+", "y"]]); // prettier-ignore
  assert.equal(changesOf({ content: "x\n".repeat(900) }).length, 201);
});

test("a chat that asks counts as one that needs you, everywhere", () => {
  set({ asks: [QUESTION], status: "working" });
  assert.equal(statusOf(state.agents[0]), "blocked");
  assert.equal(spaceOf({ path: "/w/a" }).status, "blocked");
  set({ status: "working" });
  assert.equal(statusOf(state.agents[0]), "working");
});

test("what you may want to say next follows from what is going on", () => {
  const names = given => suggestions(given).map(([name]) => name);
  assert.deepEqual(names({}), ["Make a plan", "Explain this branch"]);
  assert.deepEqual(names({ last: "All done. Shall I commit it?", changed: 2, tests: "passed" }), ["Yes", "Not yet", "What changed here?", "Commit"]);
  assert.equal(names({ changed: 2, tests: "failed", comments: 1 })[0], "Fix the tests");
  assert.deepEqual(names({ ahead: 2 }), ["Open a pull request"]);
});

test("an empty chat has ways to begin: a click writes the words, and sends nothing", () => {
  set({ items: [] });
  const p = talk();
  click(p, "talk-begin-0");
  assert.match(p.words.value(), /^Make a plan/);
  assert.deepEqual(state.ran, []);
});

test("off, or with another AI tool, nothing is asked or watched", () => {
  for (const config of [{ messages: false }, { agent: ["codex"] }]) {
    set({ config });
    state.exec = () => assert.fail("it looked");
    new Talks().look(cx);
    assert.equal(kept.talk.get(), null);
  }
});
