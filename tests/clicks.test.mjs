// Run: node --test tests/*.mjs. Clicks through a card's menu, On hold, Skills and New worktree, with design/draw.mjs in place of Herdr. Removing a worktree
// and stopping its app are in dialogs.test.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";

const { default: BranchCanopy } = await import("../mod/main.js"),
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
const opened = () => state.overlays.at(-1)?.props;

test("the menu of a card opens what it names", () => {
  for (const [id, name] of [
    ["menu-notes", "notes"],
    ["menu-stack", "stack"],
    ["menu-tests", "tests"],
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
  assert.deepEqual(kept.aside.get()[A.path], { branch: "a", aside: true });
  const list = part({ part: "stuck" }, { "canopy.aside": { [B.path]: { branch: "b", aside: true } } });
  click(list, `back-${B.path}`);
  assert.equal(kept.aside.get()[B.path], undefined);
  assert.throws(() => click(list, `back-${B.path}`), /Nothing to click/);
});
test("a click on a worktree on hold goes there, or opens it when it has no space yet", () => {
  const held = { "canopy.aside": { [A.path]: { branch: "a", aside: true }, [B.path]: { branch: "b", aside: true } } };
  click(part({ part: "stuck" }, held), `stuck-${A.path}`);
  assert.deepEqual(state.ran, [["space.select", { id: "s" }]]);
  click(part({ part: "stuck" }, held), `stuck-${B.path}`);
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
test("a new branch stays here when the settings say so, and the dialog doesn't speak of a push", () => {
  const n = part({ part: "new", repo: "/shop" }, { "canopy.config": { repos: ["/shop"], tickets: "none", push_new: false } });
  assert.doesNotMatch(n.render(cx).html(), /push/i);
  n.name.set_value("fix-the-menu");
  click(n, "new-create");
  assert.equal(kept.job.get().local, true);
  assert.match(part({ part: "new", repo: "/shop" }).render(cx).html(), /Create and push branch/);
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
