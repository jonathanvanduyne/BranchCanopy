// Run: node --test tests/*.mjs. Clicks through a card's menu, On hold, Skills and New worktree, with design/draw.mjs in place of Herdr. Removing a worktree
// and stopping its app are in dialogs.test.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";

const { default: BranchCanopy } = await import("../mod/main.js"),
  { Jobs } = await import("../mod/jobs.js"),
  { kept } = await import("../mod/kept.js");
const A = { path: "/w/a", branch: "a", tickets: [], dirty: 0 },
  B = { ...A, path: "/w/b", branch: "b" };
/** The window with two worktrees, and one of its parts as main.js makes it. */
function part(props, more = {}) {
  Object.assign(state, {
    theme: themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8"))),
    props: { overlay: "1", ...props },
    unfolded: true,
    overlays: [],
    ran: [],
    told: [],
    files: {},
    exec: null,
    spaces: [{ id: "s", name: "a", folder: A.path, active: true, tabs: [{ id: "t", active: true }] }],
    agents: [],
  });
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"], tickets: "none" },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", host: "github", worktrees: [A, B] }] },
      ...more,
    }),
  );
  const all = new BranchCanopy();
  all.init(null, cx);
  return all.part;
}
/** What the strip does then: it looks for an earlier chat first. */
async function soon() {
  const jobs = new Jobs();
  jobs.openAsked = null;
  jobs.opens({ spawn: fn => fn() });
  await new Promise(done => setTimeout(done, 20));
}
const opened = () => state.overlays.at(-1)?.props;

test("the menu of a card opens what it names", () => {
  for (const [id, name] of [
    ["menu-notes", "notes"],
    ["menu-stack", "stack"],
    ["menu-tests", "tests"],
    ["menu-remove", "remove"],
  ]) {
    click(
      part({ part: "menu", path: A.path, x: 0 }, { "canopy.stacks": { stacks: { [A.path]: { set: true, running: false, url: "http://localhost:4100" } } } }),
      id,
    );
    assert.deepEqual([opened()?.part, opened()?.path], [name, A.path], id);
  }
});
test("On hold is one click in the menu, and one click back", () => {
  click(part({ part: "menu", path: A.path, x: 0 }), "menu-hold");
  assert.deepEqual(kept.aside.get()[A.path], { branch: "a", aside: true, repo: "/shop" });
  const list = part({ part: "stuck" }, { "canopy.aside": { [B.path]: { branch: "b", aside: true } } });
  click(list, `back-${B.path}`);
  assert.equal(kept.aside.get()[B.path], undefined);
  assert.throws(() => click(list, `back-${B.path}`), /Nothing to click/);
});
test("a click on a worktree on hold goes there, or opens it when it has no space yet", async () => {
  const held = { "canopy.aside": { [A.path]: { branch: "a", aside: true }, [B.path]: { branch: "b", aside: true } } };
  click(part({ part: "stuck" }, held), `stuck-${A.path}`);
  assert.deepEqual(state.ran, [["space.select", { id: "s" }]]);
  click(part({ part: "stuck" }, held), `stuck-${B.path}`);
  assert.equal(kept.openAsk.get().path, B.path, "the strip opens it: this dialog is gone before that is done");
  await soon();
  assert.deepEqual([kept.job.get().kind, kept.job.get().path], ["open", B.path]);
});
test("a skill unfolds, and hiding it is saved", async () => {
  const s = part({ part: "skills", path: A.path }),
    saved = [];
  s.rows = [{ name: "tidy", say: "/tidy", about: "Tidies up", origin: "repo", file: "f" }];
  assert.ok(!s.render(cx).html().includes("Run in the chat"));
  click(s, "skill-/tidy");
  assert.match(s.render(cx).html(), /Run in the chat/);
  state.exec = async (_program, args) => {
    saved.push(args.slice(-2));
    return { code: 0, stdout: "null", stderr: "" };
  };
  click(s, "skill-hide-/tidy");
  await s.saving;
  assert.deepEqual(kept.config.get().skills_hidden, ["/tidy"]);
  assert.deepEqual(saved, [["skills_hidden", '["/tidy"]']]);
});
test("the skills can be read again, and stay when that fails", async t => {
  const spawn = cx.spawn,
    started = [];
  cx.spawn = fn => {
    started.push(fn(cx));
  };
  t.after(() => {
    cx.spawn = spawn;
  });
  const s = part({ part: "skills", path: A.path });
  await Promise.all(started); // it reads them when it opens too
  const refresh = async answer => {
    state.exec = async (_program, args) => answer(args.includes("more"));
    click(s, "skills-refresh");
    assert.ok(s.looking);
    await Promise.all(started);
    assert.ok(!s.looking);
    return s.render(cx).html();
  };
  const found = (name, origin) => ({ code: 0, stdout: JSON.stringify([{ name, say: `/${name}`, about: "", origin, file: null }]), stderr: "" });
  assert.match(await refresh(more => (more ? found("kit:draw", "more") : found("sweep", "repo"))), /sweep[^]*kit:draw/);
  const html = await refresh(() => ({ code: 1, stdout: "", stderr: "No answer" }));
  assert.match(html, /No answer[^]*sweep[^]*kit:draw/);
  let answer;
  state.exec = (_program, args) => (args.includes("more") ? new Promise(r => (answer = r)) : Promise.resolve({ code: 1, stdout: "", stderr: "No folder" }));
  const told = new Promise(r => t.mock.method(cx, "notify", () => s.error && r()));
  click(s, "skills-refresh");
  await told; // before the other half has answered
  assert.match(s.render(cx).html(), /No folder/);
  answer(found("kit:draw", "more"));
});
test("Create can be pressed while your words are still being read, and Tab goes on to the name", async t => {
  const works = [];
  t.mock.method(cx, "spawn", fn => works.push(fn(cx)));
  const n = part({ part: "new", repo: "/shop" });
  let answer;
  state.exec = () => new Promise(done => (answer = done));
  n.paste.set_value("Paint the igloo");
  n.read({ ...cx, sleep: async () => null });
  await new Promise(done => setTimeout(done, 1));
  click(n, "new-create");
  assert.equal(kept.job.get(), undefined, "its name isn't known yet");
  answer({ code: 0, stdout: JSON.stringify({ key: null, title: "Paint the igloo", branch: "paint-igloo", error: null }), stderr: "" });
  await Promise.all(works);
  assert.equal(kept.job.get().branch, "paint-igloo");

  let went = 0;
  n.name.focus = () => went++;
  n.typed = "Paint";
  for (const [text, tab] of [
    ["Paint t", false],
    ["Paint t\t", true],
    ["Paint t and more", false],
  ]) {
    // prettier-ignore
    n.paste.set_value(text);
    assert.equal(n.tabbed(), tab, text);
  }
  assert.equal(went, 1);
  n.pick({ key: "moon/zoo#42", title: "Penguins", branch: "42-penguins" }, cx);
  n.paste.set_value(`${n.paste.value()}\t`);
  assert.ok(n.tabbed(), "also right after a ticket was picked");
  state.exec = null;
});
test("a new worktree can be made once it has a name, and only one at a time", () => {
  const n = part({ part: "new", repo: "/shop" });
  assert.throws(() => click(n, "new-create"), /Nothing to click/);
  n.name.set_value("fix-the-menu");
  n.paste.set_value("Fix the menu");
  click(n, "new-create");
  const { kind, branch, existing, argv } = kept.job.get();
  assert.deepEqual([kind, branch, existing, argv[0]], ["create", "fix-the-menu", false, "claude"]);
  assert.match(argv.at(-1), /Fix the menu/);
  assert.throws(() => click(n, "new-create"), /Nothing to click/);
});
test("a ticket that can't be used leaves nothing of the one before, and one that is open already leads there", async t => {
  const works = [];
  t.mock.method(cx, "spawn", fn => {
    works.push(fn(cx));
  });
  const n = part(
    { part: "new", repo: "/shop" },
    {
      "canopy.config": { repos: ["/shop"], tickets: "github" },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", host: "github", worktrees: [{ ...A, tickets: ["x/shop#7"] }, B] }] },
    },
  );
  const paste = async (text, answer) => {
    state.exec = async () => answer;
    n.paste.set_value(text);
    n.read({ ...cx, sleep: async () => null });
    await Promise.all(works);
    return n.render(cx).html();
  };
  const found = more => ({ code: 0, stdout: JSON.stringify({ title: "", error: null, ...more }), stderr: "" });
  await paste("#8", found({ key: "x/shop#8", title: "Fix it", branch: "8-fix" }));
  assert.equal(n.name.value(), "8-fix");
  assert.match(await paste("https://github.com/x/other/issues/1", { code: 1, stdout: "", stderr: "That issue is in x/other" }), /That issue is in x\/other/);
  assert.equal(n.name.value(), "");
  assert.throws(() => click(n, "new-create"), /Nothing to click/);
  assert.match(await paste("#9999", found({ key: "x/shop#9999", branch: "9999", error: "There is no issue #9999 in x/shop" })), /There is no issue #9999/);
  assert.throws(() => click(n, "new-create"), /Nothing to click/);
  assert.match(await paste("日本", found({ key: null, title: "日本", branch: "" })), /Give the branch a name to go on/);
  assert.match(await paste("#7", found({ key: "x/shop#7", title: "Open", branch: "7-open" })), /working on this already, in a\b/);
  click(n, "new-create");
  assert.deepEqual([state.ran, kept.job.get()], [[["space.select", { id: "s" }]], undefined]);
});
test("what you wrote stays with the worktree when there is no ticket, until it is removed", async () => {
  const { forgetColor, keepWords, wordsOf } = await import("../mod/data.js"),
    n = part({ part: "new", repo: "/shop" });
  n.name.set_value("otters");
  n.paste.set_value("Softer beds for the otters");
  n.found = { key: null, title: "Softer beds for the otters", branch: "softer-beds" };
  click(n, "new-create");
  assert.equal(kept.job.get().words, "Softer beds for the otters");
  keepWords(A.path, kept.job.get().words);
  state.shared.delete("canopy.job");
  assert.match(
    part({ part: "status" }, { "canopy.words": { [A.path]: "Softer beds" } })
      .render(cx)
      .html(),
    /What you want to do[^]*Softer beds/,
  );
  keepWords(A.path, "Softer beds");
  forgetColor(A.path);
  assert.equal(wordsOf(A), null);
});
test("a new branch stays here when the settings say so, and the dialog doesn't speak of a push", () => {
  const n = part({ part: "new", repo: "/shop" }, { "canopy.config": { repos: ["/shop"], tickets: "none", push_new: false } });
  assert.doesNotMatch(n.render(cx).html(), /push/i);
  n.name.set_value("fix-the-menu");
  click(n, "new-create");
  assert.equal(kept.job.get().local, true);
  assert.match(part({ part: "new", repo: "/shop" }).render(cx).html(), /Create and push branch/);
});
test("a worktree with an earlier chat asks whether to go on with it, and does what the settings say", async () => {
  const chat = { agent: "claude", id: "c1", title: "Fix the menu", at: 1 },
    held = { "canopy.aside": { [B.path]: { branch: "b", aside: true } } };
  const open = async (how, chats = [chat]) => {
    const list = part({ part: "stuck" }, { ...held, "canopy.config": { repos: ["/shop"], tickets: "none", ...(how ? { open_chat: how } : {}) } });
    state.exec = async () => ({ code: 0, stdout: JSON.stringify(chats), stderr: "" });
    click(list, `stuck-${B.path}`);
    await soon();
    return kept.job.get()?.argv;
  };
  assert.deepEqual(await open("last"), ["claude", "--resume", "c1"]);
  assert.deepEqual(await open("new"), ["claude"]);
  assert.deepEqual(await open(null, []), ["claude"], "there is none");
  assert.equal(await open(null), undefined);
  assert.deepEqual([opened().part, opened().chat.id], ["again", "c1"]);
  const ask = async id => {
    const { part: name, ...rest } = { part: "again", path: B.path, chat, space: null };
    click(part({ part: name, ...rest }), id);
    return kept.job.get().argv;
  };
  assert.deepEqual(await ask("again-go"), ["claude", "--resume", "c1"]);
  assert.deepEqual(await ask("again-new"), ["claude"]);
  const always = part({ part: "again", path: B.path, chat, space: null });
  click(always, "again-always");
  click(always, "again-go");
  assert.equal(kept.config.get().open_chat, "last");
});
test("a new worktree starts from the default branch, or from the one you choose", async t => {
  const spawn = cx.spawn;
  let reading;
  cx.spawn = fn => {
    reading = fn(cx);
  };
  t.after(() => {
    cx.spawn = spawn;
  });
  const make = async pick => {
    const n = part({ part: "new", repo: "/shop" });
    state.exec = async () => ({
      code: 0,
      stdout: JSON.stringify({
        default: "main",
        branches: [
          { name: "release/2", local: false },
          { name: "main", local: false },
          { name: "b", local: true },
        ],
      }),
      stderr: "",
    });
    n.based.load("/shop", cx);
    await reading;
    assert.deepEqual(
      n.based.list.map(b => [b.name, b.note]),
      [
        ["main", "Default"],
        ["b", "Only on this computer"],
        ["release/2", null],
      ],
    );
    n.based.open = true;
    if (pick) click(n, `base-${pick}`);
    n.name.set_value("x");
    click(n, "new-create");
    return kept.job.get().base;
  };
  assert.equal(await make(null), null);
  assert.equal(await make("main"), null);
  assert.equal(await make("release/2"), "release/2");
});
test("one of your tickets fills in the new worktree, and those with a worktree aren't offered", async t => {
  const spawn = cx.spawn,
    started = [],
    asked = [];
  cx.spawn = fn => {
    started.push(fn(cx));
  };
  t.after(() => {
    cx.spawn = spawn;
  });
  const has = { ...A, tickets: ["a/b#1"] },
    local = { repos: [{ path: "/shop", name: "shop", default: "main", host: "github", worktrees: [has] }] },
    ticket = (n, title) => ({ key: `a/b#${n}`, title, status: "Open", branch: `${n}-x` });
  const answers = [
    { tickets: [], ask: true },
    { tickets: [ticket(1, "Has one"), ticket(2, "Needs one")], ask: false },
  ];
  const open = async () => {
    const n = part({ part: "new", repo: "/shop" }, { "canopy.config": { repos: ["/shop"], tickets: "github" }, "canopy.local": local });
    state.exec = async (_program, args) => {
      asked.push(args.at(-1));
      return { code: 0, stdout: JSON.stringify(answers.shift()), stderr: "" };
    };
    n.mine.load("/shop", cx);
    await Promise.all(started);
    return n;
  };
  const n = await open();
  assert.match(n.render(cx).html(), /uses some of its usage/);
  click(n, "mine-ask");
  await Promise.all(started);
  assert.deepEqual(asked.slice(-1), ["claude"]);
  assert.doesNotMatch(n.render(cx).html(), /Has one/);
  const calls = asked.length;
  click(n, "mine-a/b#2");
  assert.equal(n.name.value(), "2-x");
  assert.equal(n.reading, false);
  assert.equal(asked.length, calls, "what is known isn't looked up again");
  click(n, "new-create");
  assert.match(kept.job.get().argv.at(-1), /GitHub issue #2: Needs one/);
});
test("a pull request without a worktree is checked out under its own branch", () => {
  const n = part(
    { part: "new", repo: "/shop", branch: "theirs" },
    { "canopy.remote": { prs: [], reviews: [{ repo: "/shop", branch: "theirs", author: "ann", number: 4, title: "Theirs" }] } },
  );
  assert.match(n.render(cx).html(), /Review ann's pull request/);
  click(n, "new-create");
  assert.deepEqual([kept.job.get().branch, kept.job.get().existing, kept.job.get().plain], ["theirs", true, true]);
});
test("an AI tool that is slow to come up is started once, not a second time beside it", async t => {
  part({ part: "strip" });
  state.spaces = [];
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  kept.job.set({ id: "j", kind: "open", path: B.path, name: "b", argv: ["claude"], state: "running", steps: [], at: now });
  const jobs = new Jobs();
  jobs.reread = async () => null;
  const sleep = async ms => {
    now += ms;
    state.spaces = [{ id: "s", name: "b", folder: B.path, active: true, tabs: [{ id: "tab" }] }];
    state.panes = [{ tab: "tab", terminal: "term" }]; // it is there, but nobody has recognized the tool in it yet
  };
  await jobs.open(kept.job.get(), { sleep });
  assert.deepEqual(kept.served.get(), { s: ["term"] });
  state.panes = [];
});
