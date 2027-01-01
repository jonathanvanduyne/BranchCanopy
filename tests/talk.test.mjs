// Run: node --test tests/*.mjs. The chat as messages, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { Talk } = await import("../mod/talk.js"),
  { Talks, alwaysOf, answer, asMessages, askIn, changesOf, grouped, heard, opensMenu, showAs, suggestions, summed, terminalOf } =
    await import("../mod/talks.js"),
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

function set({ items = CHAT, asks = [], status = "idle", config = {}, views, chats = { t2: "s2" } } = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"], agent: ["claude"], ...config },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", worktrees: [{ path: "/w/a", branch: "a", tickets: [], dirty: 0 }] }] },
      "canopy.remote": { prs: [], reviews: [], ended: [] },
      "canopy.talk": { file: FILE, chats, asks },
      "canopy.messages": { terminal: "t2", stamp: "1" },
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
  said = { stamp: "1", items, more: false };
}
let said;
const talk = () => {
  const p = new Talk();
  p.init(null, cx);
  p.look(cx);
  Object.assign(p, said, { read: true, askedAt: 0 });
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
  set({ chats: {} });
  assert.equal(terminalOf(), null); // one that began without the hooks
  set();
  state.agents = [];
  assert.equal(terminalOf(), null, "you quit Claude Code: it is a plain terminal again");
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
    const given = [];
    state.exec = (_program, args) => (given.push(JSON.parse(args.at(-1))), { code: 0, stdout: "null", stderr: "" });
    const p = talk();
    assert.ok(drawn(p).includes("Four beats"));
    how(p);
    await new Promise(r => setTimeout(r, 5));
    assert.equal(askIn("t2"), null, "it leaves at once");
    assert.deepEqual(given.at(-1), { answers: { "How fast?": wanted } });
  }
});

test("a permission shows what would change, and nothing is allowed without a click", async () => {
  set({ asks: [EDIT], items: [] });
  const given = [];
  state.exec = (_program, args) => (given.push(JSON.parse(args.at(-1))), { code: 0, stdout: "null", stderr: "" });
  const p = talk(),
    page = drawn(p);
  assert.ok(page.includes("wants to change") && page.includes("- b") && page.includes("+ B") && page.includes("worm.ts") && !page.includes("/w/a/worm.ts"));
  assert.deepEqual(given, []);
  p.other.set_value("Call it Bea");
  assert.throws(() => click(p, "talk-yes"), "what you wrote belongs to a no");
  click(p, "talk-no");
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(given.at(-1), { no: true, text: "The user said no: Call it Bea" });
});

test("'always' says exactly what, and isn't offered for what can't be put in words", () => {
  const rule = { type: "addRules", behavior: "allow", destination: "localSettings", rules: [{ toolName: "Bash", ruleContent: "npm test:*" }] };
  assert.deepEqual(alwaysOf([rule]), ["Always allow", "Bash: npm test:*, in this repository, for you"]);
  assert.deepEqual(alwaysOf(EDIT.suggestions), ["Allow all edits", "every change to a file, until this chat ends"]);
  assert.match(alwaysOf([{ ...rule, destination: "userSettings" }, rule])[1], /in every project$/, "the widest one counts");
  for (const other of [[], undefined, [{ type: "setMode", mode: "bypassPermissions" }], [rule, { type: "removeRules" }]]) assert.equal(alwaysOf(other), null);
});

test("whatever your yes counts for is on the card", () => {
  const KNOWN = { command: "ls", description: "Look", file_path: "/w/a/f", old_string: "o-l-d", new_string: "n-e-w", url: "https://x.y", plan: "p-l-a-n" };
  for (const tool of ["Bash", "Edit", "Write", "NotebookEdit", "WebFetch", "ExitPlanMode", "mcp__db__run_query", "SomethingNew"]) {
    const input = { ...KNOWN, dangerouslyDisableSandbox: true, replace_all: true, target: "PROD", deep: { then: "DROP TABLE users" } };
    set({ asks: [{ ...EDIT, tool, input }], items: [] });
    const page = drawn(talk());
    for (const [name, value] of Object.entries(input)) {
      const words = typeof value === "object" ? "DROP TABLE users" : name === "file_path" ? "f" : String(value);
      assert.ok(page.includes(words), `${tool}: ${name}`);
    }
    assert.match(page, /without the walls/, tool);
  }
  set({ asks: [{ ...EDIT, tool: "mcp__db__run_query", input: {} }], items: [] });
  assert.match(drawn(talk()), /wants to use run query of db/);
  set({ asks: [{ ...EDIT, tool: "Bash", input: { command: "echo a\u202e\u200b\x1b[2K\rb" } }], items: [] });
  assert.match(drawn(talk()), /a(<|&lt;)U\+202E(>|&gt;)(<|&lt;)U\+200B(>|&gt;)(<|&lt;)U\+001B(>|&gt;)\[2K(<|&lt;)U\+000D(>|&gt;)b/);
});

test("a second click doesn't answer the question that comes next", async () => {
  const bash = (id, command) => ({ ...EDIT, id, tool: "Bash", input: { command } });
  set({ asks: [bash("a", "ls"), bash("b", "rm -rf x")], items: [] });
  const given = [];
  state.exec = (_program, args) => (given.push(args.at(-2)), { code: 0, stdout: "null", stderr: "" });
  const p = talk();
  assert.match(drawn(p), /And 1 more question after this one/);
  click(p, "talk-yes");
  click(p, "talk-yes"); // the next one is drawn, but it wasn't there yet when you pressed
  p.look(cx);
  click(p, "talk-yes");
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(given, ["a"]);
  p.askedAt = 0; // a moment later
  click(p, "talk-yes");
  await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(given, ["a", "b"]);
});

test("what you send goes to that chat only, and never into a plain terminal", async () => {
  set();
  const sent = [],
    now = { ...cx, spawn: fn => (now.done = fn(now)) };
  state.hc = args => (sent.push(args), { code: 0, stdout: "", stderr: "" });
  const p = talk();
  p.words.set_value("Hello");
  p.send(now);
  await now.done;
  assert.deepEqual(sent, [["send", "--", "t2", "Hello"]]);
  state.agents = [];
  p.words.set_value("rm the old files; ls");
  p.send(now);
  kept.talk.set({ ...kept.talk.get(), chats: { t2: "other" } }); // meanwhile you look at another chat
  p.look(cx);
  await now.done;
  assert.equal(sent.length, 1);
  assert.equal(p.words.value(), "", "it isn't put into the other chat's field");
  kept.talk.set({ ...kept.talk.get(), chats: { t2: "s2" } });
  p.look(cx);
  assert.equal(p.words.value(), "rm the old files; ls", "it waits in its own");
  state.hc = null;
});

test("a question that you answered stays away, and a chat that is gone is forgotten", async () => {
  set({ asks: [QUESTION] });
  const ran = [];
  state.exec = (_program, args) => {
    const at = args.findIndex(a => a.endsWith("talk.py"));
    ran.push(args.slice(at + 1));
    const out = args[at + 1] === "look" ? { chats: { t2: "s2", t8: "s8" }, asks: [QUESTION], stamp: "1" } : args[at + 1] === "prepare" ? { file: FILE } : null;
    return { code: 0, stdout: JSON.stringify(out), stderr: "" };
  };
  const talks = new Talks();
  await answer(QUESTION, { answers: {} });
  await talks.ask("t2"); // it began before Claude Code had read the answer
  assert.deepEqual([kept.talk.get().asks, kept.talk.get().chats], [[], { t2: "s2" }]);
  talks.lost = { t8: 1 };
  await talks.ask("t2");
  assert.deepEqual(ran.at(-1), ["forget", "t8"]);
});

test("the lines of a change, without those that stay", () => {
  assert.deepEqual(changesOf({ old_string: "a\nb\nc\nd", new_string: "a\nb\nX\nd" }), [[" ", ["b"]], ["-", ["c"]], ["+", ["X"]], [" ", ["d"]]]); // prettier-ignore
  assert.deepEqual(changesOf({ content: "x\ny" }), [["+", ["x", "y"]]]);
  assert.deepEqual(changesOf({ new_source: "x" }), [["+", ["x"]]]);
  assert.equal(changesOf({ content: "x\n".repeat(900) })[0][1].length, 901, "nothing is cut off");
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
