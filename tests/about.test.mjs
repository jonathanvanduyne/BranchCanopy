// Run: node --test tests/*.mjs. The settings' page About and What's new, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { Setup } = await import("../mod/setup.js"),
  { News, dayOf, gearDot, gearTip, named } = await import("../mod/about.js"),
  { Versions, change, readVersion } = await import("../mod/updates.js"),
  { theme } = await import("../mod/theme.js"),
  { kept } = await import("../mod/kept.js");

const AT = Date.UTC(2026, 11, 28, 12) / 1000,
  NEW = [
    { kind: "New", title: "Penguins.", text: "They wave." },
    { kind: "Fixed", title: "An emoji opens", text: "" },
  ];
const version = more => ({ now: { sha: "a", at: AT, branch: "main", installed: 1 }, before: null, going: null, looked: 1, error: null, main: "a", newer: false, news: [], fresh: [], notes: [{ date: "28 December 2026", items: NEW }], tip: "a", branches: [{ name: "moon", sha: "m", at: AT, about: "Grey" }], ...more }); // prettier-ignore
/** The page as it draws, and what it had Python do. */
function about(more = {}, config = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"], ...config },
      "canopy.version": version(more),
      "canopy.versionNotes": (({ notes, news, branches }) => ({ notes, news, branches }))(version(more)),
    }),
  );
  state.overlays = [];
  state.ran = [];
  const did = [];
  state.exec = (_program, args) => {
    did.push(args.slice(args.findIndex(a => a.endsWith(".py")) + 1));
    return { code: 0, stdout: "null", stderr: "" };
  };
  state.props = { overlay: "1", part: "setup" };
  const page = new Setup();
  page.init(null, cx);
  page.tab = "about";
  return { page, did, html: () => page.render(cx).html() };
}

test("the newest version, and one that isn't", () => {
  assert.match(about().html(), /You have the newest version[^]*from 28 December[^]*Look for updates/);
  const one = about({ newer: true, news: NEW });
  assert.match(one.html(), /2 things are new[^]*Penguins<[^]*They wave\.[^]*An emoji opens/);
  assert.ok(!one.html().includes("Look for updates"));
  assert.match(about({ newer: true }).html(), /There is a newer version[^]*nothing that you would see/);
  assert.match(about({ error: "Couldn't reach GitHub", looked: 5 }).html(), /Couldn't reach GitHub/);
});

test("of many new things the first show, and the rest with a click", () => {
  const news = Array.from({ length: 9 }, (_, i) => ({ kind: "New", title: `Thing ${i}`, text: "" })),
    one = about({ newer: true, news });
  assert.ok(one.html().includes("Thing 4") && !one.html().includes("Thing 5") && one.html().includes("And 4 more"));
  click(one.page, "about-all");
  assert.ok(one.html().includes("Thing 8"));
});

test("Update, going back and a branch: one click each, and nothing before it", async () => {
  for (const [button, to, more, sha, first] of [
    ["about-update", "main", { newer: true, news: NEW }, ["a"]],
    ["about-update", "moon", { newer: true, tip: "c", now: { sha: "b", at: AT, branch: "moon" } }, ["c"]],
    ["about-main", "main", { now: { sha: "b", at: AT, branch: "moon" } }, ["a"]],
    ["about-before", "before", { before: { sha: "z", at: AT } }, []],
    ["about-branch-moon", "moon", {}, ["m"], "about-try"],
  ]) {
    const { page, did, html } = about(more);
    if (first) click(page, first);
    assert.deepEqual(did, []);
    click(page, button);
    await new Promise(r => setTimeout(r, 5));
    assert.deepEqual(did, [["to", to, ...sha]], button);
    assert.match(html(), /Updating…[^]*Your chats and terminals go on/);
    await change("main");
    assert.equal(did.length, 1, "one at a time");
  }
});

test("a look from before your click doesn't hide that it runs", async () => {
  const { did } = about({ going: { to: "main", state: "done", at: 5 } });
  await change("main");
  const answer = going => {
    state.exec = (_program, args) => (did.push(args.at(-1)), { code: 0, stdout: JSON.stringify(version({ going })), stderr: "" });
  };
  answer({ to: "main", state: "done", at: 5 });
  assert.equal((await readVersion()).going.state, "running");
  answer({ to: "main", state: "failed", at: Date.now() / 1000 + 1, error: "no" });
  assert.equal((await readVersion()).going.state, "failed");
});

test("not while a worktree is being made", async () => {
  const { did } = about({ newer: true });
  kept.job.set({ id: "1", kind: "create", state: "running", repo: "/shop", branch: "x", steps: [] });
  await change("main");
  assert.deepEqual(did, []);
});

test("while you try out a branch, it says so, also on the gear", () => {
  const dots = () => gearDot(theme()).length;
  assert.match(about({ now: { sha: "b", at: AT, branch: "moon" } }).html(), /You are trying moon[^]*Back to main/);
  assert.equal(dots(), 1);
  assert.match(gearTip(), /trying moon/);
  about({ newer: true });
  assert.equal(dots(), 1);
  about();
  assert.deepEqual([dots(), gearTip()], [0, "Settings"]);
});

test("an update that failed says why, for a while", () => {
  const going = { to: "moon", state: "failed", error: "it has a mistake in it" };
  assert.match(about({ going: { ...going, at: Date.now() / 1000 } }).html(), /moon wasn(?:'|&#39;|&apos;)t installed: it has a mistake in it/);
  assert.ok(
    !about({ going: { ...going, at: 5 } })
      .html()
      .includes("mistake"),
  );
});

test("a version in words", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  assert.deepEqual([dayOf(AT, now), dayOf(AT, new Date("2027-03-01T12:00:00Z"))], ["28 December", "28 December 2026"]);
  assert.equal(named({}), "without a date");
  assert.match(named({ sha: "a", at: AT, branch: "mine", changed: true }), /^mine, from 28 December.*, with changes of your own$/);
  assert.match(named({ sha: "a", at: AT }, { at: AT + 60 }), /, \d\d:\d\d$/);
});

test("What's new opens once, by itself, and only for what you can see", async () => {
  for (const [fresh, opens] of [
    [NEW, 1],
    [[], 0],
  ]) {
    const { did } = about();
    state.exec = (_program, args) => {
      did.push(args.at(-1));
      return { code: 0, stdout: args.includes("state") ? JSON.stringify(version({ fresh })) : "null", stderr: "" };
    };
    await new Promise(done => new Versions().look({ spawn: fn => fn().then(done) }));
    assert.deepEqual([state.overlays.length, did.includes("seen")], [opens, Boolean(opens)]);
  }
  state.props = { overlay: "1", items: [NEW[1], NEW[0]] };
  const news = new News();
  news.init(null, cx);
  assert.match(news.render(cx).html(), /What(?:'|&#39;|&apos;)s new[^]*Penguins[^]*An emoji opens/, "what is new comes before what was fixed");
});

test("without your leave, GitHub is only asked when you open the page", async () => {
  for (const [on, asks] of [
    [true, "quiet"],
    [false, "state"],
  ]) {
    about({}, { look_for_updates: on });
    const asked = [];
    state.exec = (_program, args) => {
      asked.push(args.at(-1));
      return { code: 0, stdout: JSON.stringify(version()), stderr: "" };
    };
    const v = new Versions();
    for (let i = 0; i < 2; i++) {
      await new Promise(done => v.look({ spawn: fn => fn().then(done) }));
      v.due = 0;
    }
    assert.deepEqual(asked, ["state", asks], "the first look, while the window opens, stays on this computer");
  }
});
