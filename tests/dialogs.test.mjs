// Run: node --test tests/*.mjs. Clicks through the dialogs about removing a worktree and running its app, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { Remove } = await import("../mods/canopy/remove.js"),
  { Menu } = await import("../mods/canopy/menu.js"),
  { Stack, UNCLEAN, stopForSure, stopOf } = await import("../mods/canopy/stack.js");

const PATH = "/w/a",
  w = { path: PATH, branch: "a", tickets: [], dirty: 0 };
function set(more = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../mods/canopy/theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"] },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", host: "github", worktrees: [w] }] },
      ...more,
    }),
  );
  state.spaces = [{ id: "s", name: "a", folder: PATH, active: true, tabs: [] }];
  state.props = { repo: "/shop", path: PATH, overlay: "1" };
  state.unfolded = true;
}
const job = () => state.shared.get("canopy.job");

const INSPECTED = { branch: "a", default: "main", files: [], commits: 0, droppable: true, asked: true, seen: "x", main: false };
function removing(inspected = {}) {
  set();
  const r = new Remove();
  r.init(null, cx);
  r.state = { ...INSPECTED, ...inspected };
  return r;
}
/** The names of the sections, each with what is in it. */
const order = r => {
  const html = r.render().html();
  return ["Goes away", "What happens", "Decide", "The local branch", "Stays"]
    .filter(s => html.includes(`>${s}<`))
    .sort((a, b) => html.indexOf(`>${a}<`) - html.indexOf(`>${b}<`));
};

test("the local branch waits for an answer between what goes and what stays, and nothing is removed before", () => {
  const r = removing();
  assert.deepEqual(order(r), ["Goes away", "Decide", "The local branch", "Stays"]);
  assert.match(r.render().html(), /title="First decide about the local branch"/);
  assert.throws(() => click(r, "remove-go"), /Nothing to click/);
});
test("a pick moves the branch to its section, and can be changed", () => {
  const r = removing();
  click(r, "branch-delete");
  assert.deepEqual(order(r), ["Goes away", "The local branch", "Stays"]);
  click(r, "branch-keep");
  assert.deepEqual(order(r), ["Goes away", "Stays", "The local branch"]);
  click(r, "remove-go");
  assert.equal(job().drop, false);
  const other = removing({ main: true });
  assert.deepEqual(order(other), ["What happens", "Decide", "The local branch", "Stays"]);
  click(other, "branch-delete");
  click(other, "remove-go");
  assert.equal(job().drop, true);
});
test("without a choice there is nothing to decide, and the branch stays", () => {
  const r = removing({ droppable: false, commits: 2 });
  assert.ok(!order(r).includes("Decide"));
  click(r, "remove-go");
  assert.ok(!job().drop);
});
test("what would be lost is decided there too", () => {
  const r = removing({ files: [" M a.js"] });
  click(r, "branch-keep");
  assert.deepEqual(order(r).slice(0, 2), ["Goes away", "Decide"]);
  assert.match(r.render().html(), /title="First tick what may be discarded"/);
  click(r, "remove-discard");
  click(r, "remove-go");
  assert.equal(job().discard, true);
});
test("a program of another app in the folder is named before it goes", () => {
  assert.doesNotMatch(removing().render().html(), /still in this folder/);
  const html = removing({ using: ["Terminal (zsh)"] })
    .render()
    .html();
  assert.match(html, /Another program is still in this folder/);
  assert.match(html, /Terminal \(zsh\)/);
});
test("a pick is kept when the dialog has to look again", () => {
  const r = removing();
  click(r, "branch-delete");
  r.look(cx);
  r.state = INSPECTED;
  assert.equal(r.drop, true);
  assert.ok(r.ready);
  r.state = { ...INSPECTED, droppable: false };
  click(r, "remove-go");
  assert.ok(!job().drop); // it can't go any more
});

const stack = more => ({
  "canopy.stacks": { stacks: { [PATH]: { set: true, running: true, alive: true, url: "http://localhost:4100", stop: false, ...more } } },
});
const asked = () => state.shared.get("canopy.stopAsk")?.path;
test("a running app can be stopped from its dialog and from the menu", () => {
  set(stack());
  const s = new Stack();
  s.init(null, cx);
  click(s, "stack-stop");
  assert.equal(asked(), PATH);
  assert.ok(!s.render().html().includes("Ctrl+C"));
  set(stack());
  const m = new Menu();
  m.init(null, cx);
  click(m, "menu-stop");
  assert.equal(asked(), PATH);
  set(stack({ running: false, alive: false }));
  const quiet = new Menu();
  quiet.init(null, cx);
  assert.throws(() => click(quiet, "menu-stop"));
});
/** The app after it was asked to stop: `running` for the first `looks` looks. */
function answers(looks) {
  let n = 0;
  state.exec = async (_program, args) => ({
    code: 0,
    stderr: "",
    stdout: JSON.stringify(args.includes("state") ? { stacks: { [PATH]: { set: true, running: n++ < looks, url: "http://localhost:4100" } } } : {}),
  });
}
test("while it stops, everything says so, and then it is over", async () => {
  set(stack({ stop: true }));
  answers(2);
  const s = new Stack();
  s.init(null, cx);
  const over = stopForSure(w, async () => {});
  assert.match(s.render().html(), /Stopping…/);
  assert.throws(() => click(s, "stack-stop"));
  await over;
  assert.equal(stopOf(w), null);
  assert.ok(!state.shared.get("canopy.stacks").stacks[PATH].running);
});
test("what can't be stopped is told, not called a success", async () => {
  set(stack());
  answers(0);
  const s = new Stack();
  s.init(null, cx);
  s.since = 0;
  await assert.rejects(
    stopForSure(w, async () => {}),
    /started outside BranchCanopy/,
  );
  assert.match(s.render().html(), /Stop it where you started it/);
  set(stack({ stop: true }));
  answers(Infinity);
  const now = Date.now;
  let late = 0;
  try {
    Date.now = () => now() + (late += 3000);
    await assert.rejects(
      stopForSure(w, async () => {}),
      /Something still answers at/,
    );
  } finally {
    Date.now = now;
  }
});
test("the app's data goes with the worktree, and a cleanup that fails is yours to decide about", () => {
  const r = removing();
  state.shared.set("canopy.stacks", { stacks: { [PATH]: { set: true, cleanup: "docker compose down -v" } } });
  assert.match(r.render().html(), /Runs docker compose down -v/);
  click(r, "branch-keep");
  click(r, "remove-go");
  assert.equal(job().unclean, false);
  state.shared.set("canopy.job", { ...job(), state: "failed", error: `${UNCLEAN}: no such database.` });
  r.follow(cx);
  r.state = { ...INSPECTED };
  assert.match(r.render().html(), /Remove it without cleaning up/);
  click(r, "remove-unclean");
  click(r, "remove-go");
  assert.equal(job().unclean, true);
});
test("fresh data is asked about first, and signing in is one click per role", async () => {
  set(stack({ cleanup: "dropdb x", login: true, roles: ["admin", "viewer"] }));
  const ran = [];
  state.exec = async (_program, args) => {
    const at = args.findIndex(a => /stack\.py$/.test(a));
    ran.push([args[at + 1], ...args.slice(at + 4)]);
    return { code: 0, stderr: "", stdout: JSON.stringify({ url: "http://localhost:4100/in", stacks: { [PATH]: { set: true, running: false, roles: [] } } }) };
  };
  const s = new Stack();
  s.init(null, cx);
  click(s, "stack-fresh");
  assert.match(s.render().html(), /It runs dropdb x/);
  assert.ok(!ran.some(([mode]) => mode === "cleanup"));
  click(s, "stack-fresh-no");
  assert.doesNotMatch(s.render().html(), /It runs dropdb x/);
  const spawn = cx.spawn;
  let done;
  cx.spawn = fn => {
    done = fn({ ...cx, open_url() {} });
  };
  try {
    click(s, "stack-login-viewer");
    await done;
  } finally {
    cx.spawn = spawn;
  }
  assert.deepEqual(ran.at(-1), ["login", PATH, "viewer"]);
});
test("a command is shown as it runs here, and the extras of the form are folded away until there are some", () => {
  set(stack({ cleanup: "docker compose -p $CANOPY_NAME down ${CANOPY_PORT} $HOME", env: { CANOPY_NAME: "shop-a", CANOPY_PORT: "4100" } }));
  const s = new Stack();
  s.init(null, cx);
  click(s, "stack-fresh");
  assert.match(s.render().html(), /docker compose -p shop-a down 4100 \$HOME/);
  s.fresh = false;
  s.editing = true;
  s.options = [];
  set(stack({ running: false }));
  s.fill({ start: "npm start" });
  assert.doesNotMatch(s.render().html(), /Delete its data/);
  s.fill({ start: "npm start", cleanup: "dropdb x" });
  assert.match(s.render().html(), /Delete its data/);
});
