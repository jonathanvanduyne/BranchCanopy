// Run: node --test tests/*.mjs. The settings' page Releases and What's new, with design/draw.mjs in place of Herdr.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { click, cx, state, themeFrom } from "../design/draw.mjs";
const { Setup } = await import("../mod/setup.js"),
  { News, askNow, dayOf, gearDot, gearTip, named } = await import("../mod/about.js"),
  { Versions, change, leftFrom, readVersion } = await import("../mod/updates.js"),
  { theme } = await import("../mod/theme.js"),
  { kept } = await import("../mod/kept.js"),
  { dayName, hereOf } = await import("../mod/stops.js");

const AT = Date.UTC(2026, 11, 28, 12) / 1000,
  NEW = [
    { kind: "New", title: "Penguins.", text: "They wave." },
    { kind: "Fixed", title: "An emoji opens", text: "" },
  ];
const day = "28 December 2020",
  stop = (title, more = {}) => ({ key: title, title, text: `${title} is here. And it stays.`, kind: "New", more: [], day, sha: title[0], pr: null, at: AT, can: true, had: true, ...more }); // prettier-ignore
const STOPS = [
    stop("Comet", { had: false, pr: 12 }),
    stop("Boat", { pr: 9, more: [NEW[1], { kind: "Better", title: "Faster", text: "" }] }),
    stop("Anchor", { day: "2 May 2020" }),
    stop("Old", { can: false, kind: "Fixed", day: "2 May 2020" }),
  ],
  TRIES = [stop("Moon", { branch: "moon", sha: "m", pr: 14, had: undefined, more: [NEW[1]] })];
const version = more => ({ now: { sha: "a", at: AT, branch: "main", installed: 1 }, going: null, looked: 1, error: null, main: "a", tip: "a", newer: false, fresh: [], stops: STOPS.map(s => ({ ...s, had: true })), tries: TRIES, ...more }); // prettier-ignore
/** The page as it draws, and what it had Python do. */
function about(more = {}, config = {}) {
  state.theme = themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8")));
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"], ...config },
      "canopy.version": (({ stops: _stops, tries: _tries, ...rest }) => rest)(version(more)),
      "canopy.versionNotes": (({ stops, tries }) => ({ stops, tries }))(version(more)),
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
  assert.match(about().html(), /You have the newest version[^]*6 things grew here since 2 May/);
  const one = about({ newer: true, stops: STOPS });
  assert.match(one.html(), /1 new thing since yours<[^]*Comet<[^]*Update</);
  assert.match(about({ newer: true, stops: [stop("Dog", { had: false }), ...STOPS] }).html(), /2 new things since yours<[^]*Dog, and 1 more/);
  assert.match(about({ newer: true }).html(), /There is a newer version[^]*nothing that you would see/);
  assert.match(about({ error: "Couldn't reach GitHub", looked: 5 }).html(), /Couldn't reach GitHub/);
});

test("the line: what isn't merged, what is newer, your window, and what came before", () => {
  const html = about({ newer: true, stops: STOPS }).html(),
    line = [
      "Not merged yet",
      "Moon<",
      "28 December 2020<",
      "Comet<",
      "Boat<",
      "Your window is here",
      "2 May 2020<",
      "Anchor<",
      "Old<",
      "This is where it was planted",
    ];
  const at = line.map(words => html.lastIndexOf(words));
  assert.ok(!at.includes(-1), at.join());
  for (const [a, b] of [[1, 3], [3, 4], [4, 7], [7, 8], [8, 9]]) assert.ok(at[a] < at[b], `${line[a]} is above ${line[b]}`); // prettier-ignore
  assert.equal(html.split("Your window is here").length, 2);
  assert.ok(html.includes("Boat is here.") && !html.includes("And it stays"), "a short line, until you want all of it");
  assert.match(html, /\+ 2 small things/);
  assert.match(html, /\+ 1 small thing</);
});

test("every stop has a color of the logo, and keeps it when something new comes", () => {
  const html = about().html();
  for (const color of ["#44E1F9", "#BDDA49", "#EC8EF4", "#F0772D"]) assert.ok(html.split(color).length > 8, color); // the logo and the awning have six
  const { nth } = hereOf({ stops: STOPS, tries: [] });
  assert.equal(hereOf({ stops: [{ ...STOPS[0], key: "Dog" }, ...STOPS], tries: TRIES }).nth, nth);
});

test("a stop opens and closes, and only one is open", () => {
  const { page, html } = about();
  state.clicks = new Map();
  html();
  const ids = [...state.clicks.keys()].filter(id => /^stop-\d+$/.test(id)).sort();
  assert.equal(ids.length, 5);
  click(page, ids[2]);
  assert.match(html(), /And it stays\.[^]*An emoji opens[^]*Faster/);
  click(page, ids[1]);
  assert.equal(html().split("And it stays.").length, 2);
  click(page, ids[1]);
  assert.ok(!html().includes("And it stays."));
});

test("a stop has a row less when nothing but the arrow would be in it, and its number is beside its name", () => {
  const html = about().html();
  assert.match(html, /Comet<[^]*?#12</);
  assert.doesNotMatch(html, />(More|Less)</);
  const plain = about({ stops: [stop("Bare", { text: "One sentence." })], tries: [] }).html(),
    longer = about({ stops: [stop("Bare")], tries: [] }).html();
  assert.ok(longer.length > plain.length, "the arrow is only there when there is more to read");
  const old = [stop("New"), stop("Bare", { text: "One sentence." })],
    with_ = about({ stops: old, tries: [] }).html(),
    without = about({ stops: [old[0], { ...old[1], can: false }], tries: [] }).html();
  assert.ok(with_.length > without.length, "or when a click brings the way back");
});
test("Update is one click. Trying and going back ask once, and a second click on the same place only takes that back", async () => {
  for (const [buttons, to, more] of [
    [["about-update"], ["main", "a"], { newer: true, stops: STOPS }],
    [["about-update", "stop-sure-1"], ["moon", "m"], { newer: true, tip: "m", now: { sha: "b", at: AT, branch: "moon" } }],
    [["about-main"], ["main", "a"], { now: { sha: "b", at: AT, branch: "moon" } }],
    [["stop-go-1", "stop-go-1", "stop-go-1", "stop-sure-1"], ["moon", "m"], {}],
    [["stop-6", "stop-go-6", "stop-go-6", "stop-go-6", "stop-sure-6"], ["main", "A"], {}],
  ]) {
    const { page, did, html } = about(more);
    for (const button of buttons) {
      assert.deepEqual(did, [], button);
      click(page, button);
    }
    await new Promise(r => setTimeout(r, 5));
    assert.deepEqual(did, [["to", ...to]], buttons.at(-1));
    assert.match(html(), /(On the way to|Updating…)[^]*Your chats and terminals go on/);
    assert.ok(![...state.clicks.keys()].some(id => String(id).startsWith("stop-go")) || !html().includes("Try it"), "one at a time");
    await change("main");
    assert.equal(did.length, 1, "one at a time");
  }
});

test("the way back shows on the one that you picked, and never to one that couldn't come back", () => {
  const { page, html } = about(),
    ways = () => {
      state.clicks = new Map();
      html();
      return [...state.clicks.keys()].filter(id => String(id).startsWith("stop-go"));
    };
  assert.deepEqual(ways(), ["stop-go-1"], "Try it");
  for (const [id, has] of [
    ["stop-4", true],
    ["stop-6", true],
    ["stop-7", false],
    ["stop-3", false],
  ]) {
    click(page, id);
    assert.deepEqual(ways(), has ? ["stop-go-1", id.replace("stop-", "stop-go-")] : ["stop-go-1"], id);
  }
  click(page, "stop-6");
  click(page, "stop-go-6");
  assert.match(html(), /Put it in my window/);
  click(page, "stop-go-6");
  assert.ok(html().includes("Go back here") && !html().includes("Put it in my window"), "Not now: it is still picked");
  click(page, "stop-6");
  assert.deepEqual(ways(), ["stop-go-1"]);
});

test("a button checks for new releases right now, and says when that was", async () => {
  const { page, did, html } = about({ looked: Date.now() / 1000 - 7200 });
  assert.match(html(), /Check for new releases[^]*Checked 2h ago/);
  assert.ok(![...state.clicks.keys()].some(id => String(id).includes("look_for_updates")), "no switch");
  let done;
  state.exec = (_program, args) => (did.push(args.slice(args.findIndex(a => a.endsWith(".py")) + 1)), new Promise(ok => (done = ok)));
  const waits = [],
    real = cx.spawn;
  cx.spawn = fn => waits.push(fn(cx));
  try {
    click(page, "releases-check");
    await new Promise(r => setTimeout(r, 5));
    assert.deepEqual(did, [["state", "ask"]]);
    assert.match(html(), /Checking…/);
    done({ code: 0, stdout: JSON.stringify(version({ looked: Date.now() / 1000, newer: true, stops: STOPS })), stderr: "" });
    await Promise.all(waits);
    assert.match(html(), /1 new thing since yours[^]*Check for new releases[^]*Checked just now/);
  } finally {
    cx.spawn = real;
  }
});

test("the page's own look and yours: only the last one says how it went, and a failure shows beside the button", async () => {
  const { page, html } = about(),
    answers = [],
    waits = [],
    real = cx.spawn;
  state.exec = () => new Promise((ok, no) => answers.push({ ok, no }));
  cx.spawn = fn => waits.push(fn(cx));
  try {
    askNow(page, cx);
    click(page, "releases-check");
    await new Promise(r => setTimeout(r, 5));
    answers[0].ok({ code: 1, stdout: "", stderr: "busy" });
    await waits[0];
    assert.match(html(), /Checking…/, "yours still runs");
    assert.ok(!html().includes("busy"));
    answers[1].ok({ code: 0, stdout: JSON.stringify(version({ error: "Couldn't reach GitHub" })), stderr: "" });
    await waits[1];
    assert.match(html(), /Check for new releases[^]*Couldn't check/);
  } finally {
    cx.spawn = real;
  }
});

test("the branch that you try is at the top, and its question can be put off", () => {
  const others = Array.from({ length: 8 }, (_, i) => stop(`Other ${i}`, { branch: `other-${i}`, sha: `o${i}`, had: undefined })),
    { page, html } = about({ newer: true, tip: "m", now: { sha: "b", at: AT, branch: "moon" }, tries: [...others, ...TRIES] });
  assert.ok(html().indexOf("Your window is here") < html().indexOf("Other 0"));
  click(page, "about-update");
  assert.match(html(), /Put it in my window[^]*Not now/);
  click(page, "stop-not-1");
  assert.ok(!html().includes("Put it in my window"));
});

test("a double click on the page's name doesn't press the button that comes there", async () => {
  const { page, did } = about({ newer: true, stops: STOPS });
  page.tab = "connect";
  click(page, "setup-about");
  did.length = 0;
  click(page, "about-update");
  assert.ok(!did.some(args => args[0] === "to"));
  page.openedAt -= 600;
  click(page, "about-update");
  await new Promise(r => setTimeout(r, 5));
  assert.ok(did.some(args => args[0] === "to"));
});

test("what is asked about is what you get, and the page says where it goes", async () => {
  const { page, did, html } = about();
  click(page, "stop-go-1");
  assert.match(html(), /Code from the branch moon, not merged yet, then runs on this computer/);
  assert.ok(!html().includes("And it stays"), "what somebody wrote doesn't push the question away");
  kept.versionNotes.set({ stops: STOPS, tries: [{ ...TRIES[0], sha: "other" }] }); // somebody pushed in the meantime
  assert.ok(!html().includes("Put it in my window"));
  assert.match(html(), />moon</, "whose words these are");
  const back = about({ main: "B", tip: "B" });
  click(back.page, "stop-6");
  click(back.page, "stop-go-6");
  click(back.page, "stop-sure-6");
  await new Promise(r => setTimeout(r, 5));
  assert.match(back.html(), /On the way to "Anchor"|On the way to &quot;Anchor&quot;/, "and not to the newest");
  assert.deepEqual(did, []);
});

test("the keyboard gets to every stop and its pull request, and an older version can read what is left for it", async () => {
  const { html } = about();
  state.tabs = [];
  html();
  for (const id of ["stop-1", "stop-pr-1", "stop-go-1", "stop-6"]) assert.ok(state.tabs.includes(id), id);
  state.tabs = null;
  state.exec = () => ({ code: 0, stdout: JSON.stringify(version()), stderr: "" });
  await readVersion();
  assert.deepEqual(kept.versionNotes.get().branches, [], "it counts them");
});

test("what an older version left, and what a newer one may bring, doesn't break the page", () => {
  const { page, html } = about();
  state.shared.set("canopy.versionNotes", { notes: [], news: [], branches: [] });
  assert.match(html(), /You have the newest version/);
  kept.versionNotes.set({ stops: [stop("Later", { kind: "Removed", more: [{ kind: "Removed", title: "Gone", text: "" }] })], tries: [] });
  click(page, "stop-1");
  assert.match(html(), /Removed[^]*Gone/);
  page.aboutError = "No Python";
  assert.match(html(), /Couldn(?:'|&#39;|&apos;)t look what is new: No Python/);
});

test("your window glides from the stop that you left, and nothing else tells you then", async () => {
  const { page } = about({ newer: true, stops: STOPS }, { motion: "all" }),
    later = [],
    draw = () => page.render({ ...cx, notify() {}, timer: { after: (_ms, fn) => later.push(fn) } });
  draw();
  assert.equal(page.glide, undefined);
  click(page, "about-update");
  assert.equal(leftFrom(), "had-28 December 2020-Boat");
  kept.versionNotes.set({ ...kept.versionNotes.get(), stops: STOPS.map(s => ({ ...s, had: true })) });
  const after = new Setup(); // Herdr begins anew with the new files
  after.init(null, cx);
  after.tab = "about";
  after.render({ ...cx, notify() {}, timer: { after: (_ms, fn) => later.push(fn) } });
  assert.equal(after.glide, 1, "from one stop further down");
  later.at(-2)({ notify() {} });
  assert.equal(after.glide, 0);
  assert.equal(after.up, true, "it is drawn over the line as long as it moves");
  state.exec = (_program, args) => ({ code: 0, stdout: args.includes("state") ? JSON.stringify(version({ fresh: NEW })) : "null", stderr: "" });
  state.overlays = [];
  await new Promise(done => new Versions().look({ spawn: fn => fn().then(done) }));
  assert.deepEqual(state.overlays, []);
  after.close();
  assert.equal(leftFrom(), null);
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
  assert.match(about({ now: { sha: "b", at: AT, branch: "moon" } }).html(), /You are trying Moon<[^]*Back to main/);
  assert.equal(hereOf({ stops: STOPS, tries: TRIES }).id, "try-moon");
  assert.equal(dots(), 1);
  assert.match(gearTip(), /trying moon/);
  const own = about({ now: { sha: "b", at: AT, branch: "mine" } }).html();
  assert.match(own, /You are trying mine<[^]*It isn(?:'|&#39;|&apos;)t on the line/);
  assert.equal(own.split("Your window is here").length, 2);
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
  assert.deepEqual([dayOf(AT, now), dayOf(AT, new Date("2027-12-01T12:00:00Z"))], ["28 December", "28 December 2026"]);
  assert.equal(named({}), "without a date");
  const days = (day, at) => dayName(day, new Date(at));
  assert.deepEqual(
    [days("1 January 2027", "2027-01-01T00:10:00"), days("31 December 2026", "2027-01-01T23:50:00"), days("29 December 2026", "2027-01-01T12:00:00")],
    ["Today", "Yesterday", "29 December"],
  );
  assert.equal(days("2 May 2020", "2027-01-01T12:00:00"), "2 May 2020");
  assert.equal(days("some day", "2027-01-01T12:00:00"), "some day", "a heading that is no date stays as it is");
  assert.equal(dayOf(AT, new Date(AT * 1000 + 3600)), "today");
  assert.match(named({ sha: "a", at: AT, branch: "mine", changed: true }), /^mine, from 28 December.*, with changes of your own$/);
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
