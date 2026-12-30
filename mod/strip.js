// The top row: a card per worktree that isn't on hold, then your open pull requests that have none yet, then +.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, checking, notify, playSound, readTextFile, run, setShared, settings, shared, window, writeTextFile } from "herdr";
import { button, closeX } from "./button.js";
import { badge, dot } from "./chip.js";
import { hint } from "./choices.js";
import { INK, TINT } from "./colors.js";
import { CONFIG, EYE, HERE, agentName, asideOf, assignColors, busy, calls, colorOf, current, icon, isHome, job, keepOwners, keepTheme, needsOf, newWorktree, nextColor, onMac, onWindows, openMenu, openOn, openReviews, openSetup, openStuck, openUrl, openWorktree, ownerOf, prOf, prefers, press, prs, removeWorktree, reviews, spaceOf, stateOf, testsOf, ticketOf, tidyAside, tool, tracker, worktrees, zoomed } from "./data.js";
import { goHome, leaveHome, stirring } from "./home.js";
import { Jobs } from "./jobs.js";
import { logo, logoWidth } from "./logo.js";
import { mergeLook } from "./look.js";
import { about } from "./menu.js";
import { noteRoom, noteTabs } from "./notes.js";
import { legible } from "./palette.js";
import { Requests } from "./past.js";
import { ROUND, TEXT, circle } from "./sizes.js";
import { stackTool, stopAndTell, stopOf } from "./stack.js";
import { ticketMinutes } from "./start.js";
import { testTool } from "./tests.js";
import { theme } from "./theme.js";
import { testState } from "./todo.js";
import * as herdr from "herdr";

const LIGHTS = 78, BUTTON = 34, GAP = 8, CARD = 32, TOP = 8, PLUS = 132, ASKED = 104, STUCK = 92, GEAR = 30, HOME = 30, LOGO = 28.8 /* so that its stripes are whole pixels apart */, WORDS = 900 /* the narrowest header with its name in it */, LEAST = 190, MOST = 440; // LIGHTS clears the Mac's window buttons, which are as large at every zoom
const DOT = 3.5, REACH = 6, RISE = 5, ARM = 5; // the dots on a card: how large, how far the outer ones are from the middle, how high the arrow is, and how many pieces each of its arms has
/** [left, top] of each piece that the dots are made of. Nothing can be tilted in Herdr, so an arm of the arrow is a row of round pieces. As dots they lie behind the left and the right one; as an arrow the middle one is up, and they reach from the outer two to it. */
const pieces = open => Array.from({ length: 2 * ARM + 1 }, (_, i) => {
  const side = Math.sign(i - ARM), far = Math.abs(i - ARM) / ARM; // -1 left, 1 right, and how far from the middle, from 0 to 1
  return [(26 - DOT) / 2 + side * REACH * (open ? far : 1), (17 - DOT) / 2 + (open ? RISE * (far - 0.5) : 0)];
});
const STATUS = { working: "working", blocked: "blocked", done: "done", idle: "idle" };

const short = text => text.length > 160 ? text.slice(0, 160).replace(/\s+\S*$/, "") + "…" : text;

export class Strip {
  init(_props, cx) {
    this.width = 1200;
    this.offset = 0;
    this.error = null;
    if (checking()) return;
    this.jobs = new Jobs(cx => this.reread(cx));
    cx.timer.every(150, cx => this.jobs.tick(cx));
    this.loadConfig(cx).then(() => { this.local(cx); this.remote(cx); if (shared("canopy.config")?.repos?.length === 0) openSetup(); });
    cx.timer.every(5000, cx => { if (this.awake || Date.now() >= (this.localDue ?? 0)) this.local(cx); });
    cx.timer.every(5000, cx => { if (Date.now() >= (this.due ?? Infinity)) this.remote(cx); });
    cx.timer.every(5000, cx => this.jira(cx));
    cx.timer.every(1000, cx => this.stacks(cx));
    this.testing = new Set(); this.testAsked = shared("canopy.testAsk")?.at;
    if (!checking()) this.testsAre();
    cx.timer.every(500, cx => this.tests(cx));
    cx.timer.every(60, cx => this.menus(cx));
    setShared("canopy.stops", {}); this.stopAsked = shared("canopy.stopAsk")?.at;
    cx.timer.every(200, cx => this.stop(cx));
    this.was = new Map();
    this.requests = new Requests();
    cx.timer.every(1000, () => { this.chats(); this.requests.look(); });
    this.asked = shared("canopy.refresh");
    cx.timer.every(300, cx => {
      const asked = shared("canopy.refresh");
      if (asked !== this.asked) { this.asked = asked; this.again = this.askAgain = true; }
      if (this.again) this.remote(cx); // these wait for a look that is running: it may have read the list already
      if (this.askAgain) this.jira(cx, true);
    });
    setShared("canopy.jira", { asking: false, error: null }); // a lookup that was cut off by closing Herdr
    setShared("canopy.looking", false);
  }

  /** In the background everything is looked at less often. */
  get awake() { return window()?.active !== false; }

  async loadConfig() {
    try {
      let text = await readTextFile(CONFIG());
      if (text === null) {
        text = await readTextFile(`${HERE()}/config.default.json`);
        await writeTextFile(CONFIG(), text, null);
      }
      if (text !== this.configText) {
        const settings = JSON.parse(text);
        setShared("canopy.config", settings);
        await keepTheme(settings);
      }
      this.configText = text;
      this.configError = null;
    } catch (e) { this.configError = `canopy.json: ${e.message ?? e}`; }
  }

  ask(...args) { return tool("status.py", args, 90000, { config: true }); }

  local(cx) { if (!this.reading) cx.spawn(cx => this.read(cx)); }
  /** Reads now, for sure from after this call. */
  async reread(cx) { while (this.reading) await cx.sleep(50); await this.read(cx); }

  async read(cx) {
    this.reading = true;
    try {
      await this.loadConfig();
      const data = await this.ask("local"), text = JSON.stringify(data);
      const branches = worktrees().map(w => w.branch).join("\n");
      if (text !== this.localText) {
        this.localText = text;
        setShared("canopy.local", data);
        assignColors(worktrees());
        tidyAside();
        if (!this.placed && !data.repos.some(r => r.error)) { this.placed = true; leaveHome(); }
        if (branches && branches !== worktrees().map(w => w.branch).join("\n")) this.again = true; // a new branch: look for its PR now
      }
      this.error = this.configError ?? data.repos.find(r => r.error)?.error ?? null;
    } catch (e) { this.error = this.configError ?? String(e.message ?? e); }
    finally { this.reading = false; this.localDue = Date.now() + 30000; cx.notify(); }
  }

  remote(cx) {
    if (this.fetching) return;
    this.fetching = true; this.again = false;
    setShared("canopy.looking", true);
    cx.spawn(async cx => {
      try {
        const { new: fresh, tickets, ...data } = await this.ask("remote");
        this.checks(prs(), data.prs);
        if (data.tracker === "ok") this.keep(tickets, data.at);
        setShared("canopy.remote", mergeLook(shared("canopy.remote"), data));
        if (worktrees().length) keepOwners(worktrees());
        if (fresh.length) this.tell(fresh);
      } catch (e) { setShared("canopy.remote", { ...(shared("canopy.remote") ?? { prs: [] }), error: String(e.message ?? e) }); }
      finally {
        this.fetching = false;
        setShared("canopy.looking", false);
        this.due = Date.now() + Math.max(20, shared("canopy.config")?.poll_seconds ?? 60) * 1000;
        cx.notify();
      }
    });
  }

  /** Which dev stacks run: every ten seconds, less often in the background, and right after one was started or stopped here. */
  stacks(cx) {
    const asked = shared("canopy.stacksAsk");
    if (this.stacking || (asked === this.stackAsked && Date.now() < (this.stackDue ?? 0))) return;
    this.stackAsked = asked;
    this.stacking = true;
    cx.spawn(async cx => {
      try { setShared("canopy.stacks", await stackTool("state")); } catch { /* the last known state stays */ }
      finally { this.stacking = false; this.stackDue = Date.now() + (this.awake ? 10000 : 60000); cx.notify(); }
    });
  }

  async testsAre(path) { try { const now = await testTool("state", ...(path ? [path] : [])); setShared("canopy.tests", { ...(path ? shared("canopy.tests") : {}), ...now }); } catch { /* the last known results stay */ } }
  /** Runs the tests somebody asked for, one run per worktree, and looks again at results whose files may have changed since. */
  tests(cx) {
    const asked = shared("canopy.testAsk"), put = (path, result) => setShared("canopy.tests", { ...(shared("canopy.tests") ?? {}), [path]: result });
    if (asked && asked.at !== this.testAsked) {
      this.testAsked = asked.at;
      if (!this.testing.has(asked.path)) {
        this.testing.add(asked.path);
        put(asked.path, { ...(testsOf(asked) ?? {}), path: asked.path, running: true, error: null });
        cx.spawn(async cx => {
          const branch = worktrees().find(w => w.path === asked.path)?.branch ?? asked.path;
          try {
            const r = await testTool("run", asked.path, ...(asked.all ? ["all"] : []));
            put(asked.path, r);
            if (r.state === "failed" || r.state === "passed") notify({ title: testState(r)[0], body: branch, level: r.state === "failed" ? "warning" : "success", timeout: 9000 });
          } catch (e) { await this.testsAre(asked.path); put(asked.path, { ...(testsOf(asked)?.state ? testsOf(asked) : { failures: [], ran: [], alone: [], state: "stopped" }), running: false, error: String(e.message ?? e) }); }
          finally { this.testing.delete(asked.path); cx.notify(); }
        });
      }
    }
    if (Date.now() - (this.testLook ?? 0) > 5000) { // a run that began before this window was reloaded
      this.testLook = Date.now();
      const left = worktrees().find(w => testsOf(w)?.running && !this.testing.has(w.path));
      if (left) { this.testsAre(left.path); return; }
    }
    const due = worktrees().find(w => { const r = testsOf(w); return r && !r.running && !r.old && w.stamp && r.stamp !== w.stamp && !this.testing.has(w.path) && this.testSeen?.[w.path] !== w.stamp; });
    if (!due) return;
    this.testSeen = { ...(this.testSeen ?? {}), [due.path]: due.stamp };
    cx.spawn(async cx => { await this.testsAre(due.path); cx.notify(); });
  }

  /** Stops the app that somebody asked to stop. What goes wrong shows in its dialog, and is told where that may be closed. */
  stop(cx) {
    const asked = shared("canopy.stopAsk"), w = worktrees().find(w => w.path === asked?.path);
    if (!asked || asked.at === this.stopAsked) return;
    this.stopAsked = asked.at;
    if (!w || stopOf(w)?.busy) return;
    cx.spawn(async cx => { await stopAndTell(w, ms => cx.sleep(ms)); cx.notify(); });
  }

  /** Tells you when a chat is finished or asks something, unless you are looking at it. A state counts once it held for two seconds. */
  chats() {
    const live = new Set();
    for (const a of agents()) {
      live.add(a.address);
      const state = a.status === "done" ? "idle" : a.status, was = this.was.get(a.address);
      if (!was) { this.was.set(a.address, { told: state, state, at: Date.now() }); continue; }
      if (was.state !== state) { was.state = state; was.at = Date.now(); }
      if (was.told === state || Date.now() - was.at < 2000) continue;
      const before = was.told;
      was.told = state;
      if (state === "working" || (state === "idle" && before !== "working") || !prefers("notify_claude") || (window()?.active && a.focused)) continue;
      const w = worktrees().find(w => spaceOf(w)?.id === a.space);
      this.banner(state === "blocked" ? `${agentName()} needs your answer` : `${agentName()} is finished`, `${w?.branch ?? a.space_name}${a.title ? `\n${short(a.title)}` : ""}`);
    }
    for (const address of this.was.keys()) if (!live.has(address)) this.was.delete(address);
  }

  /** Your pull requests whose checks began to fail since the last look. */
  checks(before, now) {
    if (!prefers("notify_checks")) return;
    for (const pr of now) {
      const old = before.find(p => p.url === pr.url);
      if (!old || pr.mine === false || !pr.checks?.bad || old.checks?.bad) continue;
      const w = worktrees().find(w => w.repo === pr.repo && w.branch === pr.branch), space = w && spaceOf(w), title = `Checks fail on #${pr.number}`;
      notify({ title, body: pr.branch, level: "error", timeout: 15000, ...(space ? { action: { name: "space.select", args: { id: space.id } } } : {}) });
      this.banner(title, pr.branch, true);
    }
  }

  /** A notification of the system's own, for when Herdr isn't in front. One sound for all that come at once. `inside`: Herdr shows it already. */
  async banner(title, body, inside = false) {
    if (Date.now() - (this.rang ?? 0) > 1000) playSound("done");
    this.rang = Date.now();
    // Herdr 0.1.21 has no systemNotify yet. Once every Herdr has it, `banner` in system.py can go.
    const shown = herdr.systemNotify ? herdr.systemNotify({ tag: title, title, body }) === null : !onWindows() && await tool("system.py", ["banner", title, body], 20000).catch(() => false);
    if (!shown && !inside) notify({ title, body, level: "info", timeout: 15000 });
  }

  keep(tickets, at) { setShared("canopy.tickets", { ...(shared("canopy.tickets") ?? {}), ...Object.fromEntries(Object.entries(tickets).map(([k, v]) => [k, { ...v, at }])) }); }

  /** Without a saved token, tickets come through Claude's Jira connector. That takes seconds and some of Claude's usage: all keys in
   *  one go, and again only after `jira_minutes`, or when you press refresh. */
  jira(cx, now = false) {
    const keys = shared("canopy.remote")?.ask ?? [], every = ticketMinutes(shared("canopy.config")) * 60000;
    if (this.asking || (!now && Date.now() < (this.jiraDue ?? 0))) return;
    if (now) this.askAgain = false;
    const age = k => Date.now() - Date.parse(ticketOf(k)?.at ?? 0), old = keys.filter(k => now || age(k) > every / 2);
    if (!old.length || !(now || old.some(k => age(k) > every))) return;
    this.asking = true;
    setShared("canopy.jira", { asking: true, error: null });
    cx.spawn(async cx => {
      let error = null;
      try {
        const { at, tickets } = await this.ask("tickets", ...old);
        this.keep({ ...Object.fromEntries(old.filter(k => !ticketOf(k)).map(k => [k, { error: "Jira didn't return this ticket" }])), ...tickets }, at);
      } catch (e) { error = String(e.message ?? e); }
      finally {
        this.asking = false;
        this.jiraDue = Date.now() + (error ? every : 60000);
        setShared("canopy.jira", { asking: false, error });
        cx.notify();
      }
    });
  }

  tell(fresh) {
    const all = worktrees(), banners = [];
    const by = Object.values(fresh.reduce((m, e) => ({ ...m, [`${e.repo}#${e.pr}`]: [...(m[`${e.repo}#${e.pr}`] ?? []), e] }), {}));
    for (const events of by) {
      const e = events.at(-1), w = all.find(w => w.repo === e.repo && w.branch === e.branch), space = w && spaceOf(w, all);
      const did = e.kind !== "review" ? "commented" : e.state === "APPROVED" ? "approved" : e.state === "CHANGES_REQUESTED" ? "asked for changes" : "reviewed";
      const title = events.length > 1 ? `${events.length} new comments on #${e.pr}` : `${e.author} ${did} on #${e.pr}`;
      const body = `${e.branch}\n${events.length > 1 ? `${e.author}: ` : ""}${short(e.text || e.path || "")}`;
      notify({ title, body, level: e.state === "CHANGES_REQUESTED" ? "warning" : "info", timeout: 15000, ...(space ? { action: { name: "space.select", args: { id: space.id } } } : {}) });
      banners.push([title, body]);
    }
    for (const [title, body] of banners.slice(0, 4)) this.banner(title, body, true);
  }

  select(w) {
    const space = spaceOf(w);
    if (space) run("space.select", { id: space.id }); else openWorktree(w);
  }

  /** A small badge that opens something of its own: the card under it must not get the click. */
  badge(id, color, ink, tip, url, ...children) {
    return press(h_flex().id(id).flex_none().h(17).px(6).gap(4).items_center().rounded(circle(17)).bg(color + TINT.soft).text_size(TEXT.badge).font_medium().text_color(ink).hover(s => s.bg(color + TINT.medium)).tooltip(tip).children(children),
      (_e, cx) => { cx.stop_propagation(); openUrl(cx, url); });
  }

  /** What a pull request needs, in one badge: its state's color, and how many replies wait on you. */
  pull(pr, tickets, t) {
    const [words, tone] = stateOf(pr), needs = needsOf(pr, tickets), ink = legible(t[tone], t, t[tone] + TINT.medium, { ground: INK.header });
    return this.badge(`pr-${pr.number}`, t[tone], ink, `#${pr.number} ${pr.title}\n${words}${needs ? `, ${needs} waiting on your reply` : ""}`, pr.needs[0]?.url ?? pr.url,
      icon("mods/canopy/pull-request.svg", 11, ink), `#${pr.number}`, words);
  }
  /** The notification dot on a card's corner, with how much is open on it, in the color of the tab under Updates that lists it. Without a number it is only the AI tool that waits. */
  corner(n, color, t) {
    if (!n) return div().absolute().top(-5).right(-4).w(14).h(14).rounded(circle(14)).bg(t.negative).border_2().border_color(INK.header);
    return badge(n, color, INK.header, t);
  }
  /** A card's place in the row. The dot sits on its corner, outside what the card itself may draw. */
  place(x, width, { count, color }, alert, faded, t, card) {
    return div().absolute().left(x).top(TOP).w(width).h(CARD).opacity(faded ? 0.4 : 1).child(card).when(alert, el => el.child(this.corner(count, color, t)));
  }

  /** A button of the header with a number on its corner. The number lies beside the button, not in it, or the button's outline would run through it. A click on either opens the same. */
  counted(right, width, faded, open, number, el) {
    return div().absolute().right(right).top(TOP).w(width).h(CARD).opacity(faded ? 0.4 : 1).child(el).children(number ? [press(number, () => open())] : []);
  }
  /** The way to the main checkouts, which have no card. Only there while something goes on in one, or while you are in it. */
  home(homes, stirs, here, t) {
    const next = stirs[(stirs.findIndex(w => w.path === here?.path) + 1) % stirs.length] ?? here, ink = legible(t.dim, t, here ? t.selected : null, { ground: INK.header });
    const told = homes.filter(w => stirring(w).length || w.path === here?.path).map(w => `${w.repo.split("/").pop()} ${w.branch}: ${stirring(w).join(", ") || "you are here"}`);
    return press(h_flex().id("home").relative().w(HOME).h(CARD).items_center().justify_center().rounded(ROUND.card).when(Boolean(here), el => el.bg(t.selected)).hover(s => s.bg(t.hover)).tooltip(["The main checkout, which new worktrees are made from", ...told].join("\n"))
      .child(icon("folder", 15, ink)).when(stirs.length > 0, el => el.child(dot(t.warning, 6).absolute().top(6).right(4))), () => goHome(next));
  }

  /** The three dots at the end of a card's badge: everything else you can do with the worktree. They take the color of what is going on. As their menu opens they become an arrow up, and dots again as it closes: see `pieces`. */
  dots(w, x, color) {
    const what = about(w), told = hint(what), t = theme(), tone = told ? t[told[0]] : color, open = this.menuOf === w.path, glide = { duration: 280, easing: "ease-in-out" };
    return press(h_flex().id(`menu-${w.path}`).relative().flex_none().w(26).h(17).items_center().justify_center().rounded(ROUND.item).when(Boolean(told) || open, el => el.bg(tone + TINT.soft)).hover(s => s.bg(tone + TINT.strong)).tooltip([...(told ? [told[1]] : []), "Everything else for this worktree"].join("\n")),
      (_e, cx) => { cx.stop_propagation(); this.menuOf = w.path; openMenu(w, x); })
      .children(what.tests?.running || what.stopping ? [icon("spinner", 11, tone).spin(900)]
        : pieces(open).map(([left, top], i) => div().id(`dot-${w.path}-${i}`).absolute().left(left).top(top).w(DOT).h(DOT).rounded(circle(DOT)).bg(tone).transition("left", glide).transition("top", glide)));
  }
  /** Notices that the menu is gone, however it was closed: it says that it is there as long as it is. */
  menus(cx) {
    const now = shared("canopy.menu"), path = now && Date.now() - now.at < 1500 ? now.path : null;
    if (path) this.menuSeen = path; else if (this.menuOf && this.menuSeen === this.menuOf) { this.menuOf = this.menuSeen = null; cx.notify(); }
  }

  /** How wide a card would like to be: its branch name in full, next to what else it shows. */
  want(branch, pr, rest) {
    return Math.max(LEAST, Math.min(MOST, 46 + (branch?.length ?? 13) * 6.7 + (pr ? 48 + stateOf(pr)[0].length * 6 + String(pr.number).length * 6 : 0) + rest));
  }

  /** One row: the branch name as a badge in the worktree's color, with the dots that open its menu, then its uncommitted files. */
  card(w, x, width, selected, t) {
    const color = colorOf(w), owner = ownerOf(w), tickets = w.tickets ?? [], pr = prOf(w), has = openOn(pr, tickets, t), notes = noteTabs(w), space = spaceOf(w), status = STATUS[space?.status];
    const now = busy() ? job() : null, mine = Boolean(now) && (now.path === w.path || (now.kind === "create" && now.repo === w.repo && now.branch === w.branch)), alert = has.count > 0 || status === "blocked";
    const doing = mine ? (now.kind === "remove" ? "Removing" : "Opening") : status === "working" ? `${agentName()} is working` : null;
    const about = [w.branch, owner && `${owner}'s work, here for your review`, ...tickets.map(k => ticketOf(k)?.summary), pr && `#${pr.number} ${stateOf(pr)[0]}`, w.path, has.words, doing, status === "blocked" ? `${agentName()} is asking you something` : null].filter(Boolean).join("\n");
    return this.place(x, width, has, alert, now && !mine, t, press(h_flex().id(`wt-${w.path}`).size_full().pl(5).pr(6).gap(6).items_center().rounded(ROUND.card).overflow_hidden()
      .bg(selected ? color + TINT.soft : t.background).when(selected, el => el.border_2().border_color(color)).when(!selected, el => el.border_1().border_color(t.input)).when(Boolean(owner), el => el.border_dashed())
      .when(!now, el => el.hover(s => s.bg(selected ? color + TINT.medium : t.hover))).tooltip(about), () => this.select(w))
      .child(h_flex().min_w(0).flex_shrink_1().h(21).pl(7).pr(2).gap(6).items_center().rounded(ROUND.item).overflow_hidden().bg(color + (selected ? TINT.strong : TINT.soft))
        .child(doing ? icon("spinner", 11, color).spin(900) : owner ? icon(EYE, 12, color) : press(div().id(`swatch-${w.path}`).w(9).h(9).flex_none().rounded(circle(9)).bg(color).tooltip("Change color"), (_e, cx) => {
          cx.stop_propagation();
          setShared("canopy.colors", { ...shared("canopy.colors"), [w.path]: nextColor(w) });
        }))
        .child(div().min_w(0).flex_shrink_1().truncate().text_size(TEXT.control).font_semibold().text_color(selected ? t.foreground : legible(color, t, color + TINT.soft, { ground: t.background })).child(w.main && (shared("canopy.local")?.repos ?? []).length > 1 ? `${w.repo.split("/").pop()} ${w.branch ?? ""}` : w.branch ?? "detached HEAD"))
        .child(this.dots(w, x + this.left, color)))
      .when(Boolean(owner), el => el.child(div().flex_none().max_w(110).truncate().text_size(TEXT.note).text_color(legible(INK.review, t, selected ? color + TINT.soft : null)).child(owner)))
      .children(notes ? [notes] : []).child(div().flex_1())
      .when(w.dirty > 0, el => el.child(div().flex_none().text_size(TEXT.badge).text_color(selected ? legible(t.warning, t, color + TINT.soft, { ground: INK.header }) : t.warning).child(`±${w.dirty}`)))
      .child(closeX(`remove-${w.path}`, 17, w.main ? "Done with this branch…" : "Remove this worktree…", t, () => removeWorktree(w))));
  }

  /** One of your open pull requests that isn't checked out: a click makes its worktree. */
  ghost(pr, x, width, t) {
    const has = openOn(pr, [], t), quiet = legible(t.dim, t, null, { ground: INK.header });
    return this.place(x, width, has, has.count > 0, busy(), t, press(h_flex().id(`ghost-${pr.repo}-${pr.number}`).size_full().px(8).gap(6).items_center().rounded(ROUND.card).overflow_hidden()
      .border_1().border_color(t.input).border_dashed()
      .hover(s => s.bg(t.hover)).tooltip(`${pr.branch}\n${pr.title}\nClick to check it out in its own worktree${has.words ? `\n${has.words}` : ""}`), () => newWorktree(pr.repo, pr.branch))
      .child(icon("plus", 11, quiet)).child(div().flex_1().min_w(0).truncate().text_size(TEXT.body).text_color(quiet).child(pr.branch))
      .child(this.pull(pr, pr.tickets ?? [], t)));
  }

  /** The worktree being made: it has no card of its own yet. The dialog tells the steps. */
  coming(now, x, width, t) {
    return h_flex().absolute().left(x).top(TOP).w(width).h(CARD).px(10).gap(6).items_center().rounded(ROUND.card).overflow_hidden().bg(t.accent + TINT.soft).border_1().border_color(t.accent)
      .child(icon("spinner", 12, t.accent).spin(900)).child(div().flex_1().min_w(0).truncate().text_size(TEXT.control).font_semibold().text_color(t.foreground).child(now.branch));
  }

  /** Where the system leaves them to the app: minimize, maximize and close. */
  controls(t) {
    return h_flex().absolute().right(0).top(0).h(TOP + CARD + TOP).children([["minus", "Minimize", "minimize"], window()?.maximized ? ["icons/ctl-restore.svg", "Restore", "maximize"] : ["square", "Maximize", "maximize"], ["x", "Close", "close"]].map(([name, tip, command]) =>
      h_flex().id(`window-${command}`).flex_none().w(BUTTON).h_full().items_center().justify_center().text_color(t.dim).cursor_pointer().tooltip(tip)
        .hover(s => command === "close" ? s.bg(t.negative + TINT.medium).text_color(t.negative) : s.bg(t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run(`window.${command}`)).child(icon(name, 12, t.dim))));
  }

  render() {
    const buttons = Boolean(window()?.buttons), AT = onMac() && !window()?.fullscreen ? LIGHTS / (settings().zoom || 1) : 10 /* like the islands below */, branded = prefers("logo"), words = this.width >= WORDS, LEFT = Math.ceil(AT) + (branded ? logoWidth(LOGO, words) + 14 : 0), side = buttons ? 3 * BUTTON : 0;
    const t = theme(), every = worktrees(), sel = current(every), homes = every.filter(isHome), busyHomes = homes.filter(w => stirring(w).length), atHome = homes.some(w => w.path === sel?.path), here = every.filter(w => !isHome(w) && (!asideOf(w) || w.path === sel?.path)), all = [...here.filter(w => !ownerOf(w)), ...here.filter(ownerOf)],
      aside = every.filter(asideOf), hold = aside.length, calling = aside.filter(calls).length, asked = reviews().length, yours = reviews().filter(r => r.yours).length, repo = shared("canopy.local")?.repos?.[0]?.path;
    const now = busy() ? job() : null, coming = now?.kind === "create" && !every.some(w => w.repo === now.repo && w.branch === now.branch) ? now : null;
    const loose = prs().filter(p => p.mine !== false && !every.some(w => w.repo === p.repo && w.branch === p.branch) && !(coming?.repo === p.repo && coming.branch === p.branch));
    const room = this.width - side - LEFT - PLUS - GEAR - GAP - (asked ? ASKED + GAP : 0) - (hold ? STUCK + GAP : 0) - (busyHomes.length || atHome ? HOME + GAP : 0) - 10 - GAP;
    const wants = [...all.map(w => this.want(w.branch, null, 46 + noteRoom(w) + (w.dirty > 0 ? 28 : 0) + (ownerOf(w) ? Math.min(110, ownerOf(w).length * 6.2) + 6 : 0))), ...loose.map(p => Math.min(300, this.want(p.branch, p, 0))), ...(coming ? [this.want(coming.branch, null, 0)] : [])];
    this.left = LEFT;
    const share = Math.min(1, (room - wants.length * GAP) / wants.reduce((sum, w) => sum + w, 0)), widths = wants.map(w => Math.max(LEAST, w * share)); // too many: all get narrower, then the row scrolls
    const at = widths.map((_, n) => widths.slice(0, n).reduce((sum, w) => sum + w + GAP, 0)), total = widths.reduce((sum, w) => sum + w + GAP, 0);
    const i = all.findIndex(w => w.path === sel?.path);
    if (coming) this.offset = total - room; // the one being made is last
    if (i >= 0 && this.shown !== sel.path) { // bring a newly selected card into view
      this.shown = sel.path;
      this.offset = Math.max(Math.min(this.offset, at[i]), at[i] + widths[i] + GAP - room);
    }
    this.offset = Math.max(0, Math.min(this.offset, total - room));
    const asks = legible(INK.review, t, INK.review + TINT.medium, { ground: INK.header }), empty = shared("canopy.config")?.repos?.length === 0, note = this.error ?? (empty ? "Add your repositories to start" : all.length + loose.length || coming ? null : every.length ? "No worktrees yet" : (shared("canopy.local")?.repos?.length ?? 0) < (shared("canopy.config")?.repos?.length ?? 1) ? "Reading worktrees…" : "No worktrees found");
    return div().id("canopy-strip").relative().size_full().overflow_hidden().bg(INK.header).border_b(1).border_color(t.input)
      .on_size_change((size, cx) => { this.width = zoomed(size).w; cx.notify(); })
      .on_scroll_wheel((e, cx) => { this.offset -= Math.abs(e.delta.x) > Math.abs(e.delta.y) ? e.delta.x : e.delta.y; cx.notify(); })
      .when(branded, el => el.child(div().absolute().left(AT).top(TOP + (CARD - LOGO) / 2).child(logo(LOGO, t, words))))
      .child(div().absolute().left(LEFT).top(0).w(room).h(TOP + CARD).overflow_hidden()
        .children(all.map((w, n) => this.card(w, at[n] - this.offset, widths[n], n === i, t)))
        .children(loose.map((p, n) => this.ghost(p, at[all.length + n] - this.offset, widths[all.length + n], t)))
        .when(Boolean(coming), el => el.child(this.coming(coming, at.at(-1) - this.offset, widths.at(-1), t)))
        .when(Boolean(note), el => el.child(press(h_flex().id("strip-note").absolute().left(total).top(TOP).h(CARD).items_center().text_size(TEXT.body).text_color(legible(this.error ? t.negative : empty ? t.accent : t.dim, t, null, { ground: INK.header })).child(note), () => { if (empty) openSetup(); }))))
      .when(busyHomes.length > 0 || atHome, el => el.child(this.home(homes, busyHomes, atHome ? sel : null, t).absolute().right(side + 10 + GEAR + GAP + PLUS + GAP + (hold ? STUCK + GAP : 0) + (asked ? ASKED + GAP : 0)).top(TOP)))
      .when(asked > 0, el => el.child(this.counted(side + 10 + GEAR + GAP + PLUS + GAP + (hold ? STUCK + GAP : 0), ASKED, now, openReviews, yours > 0 && badge(yours, t.solid, INK.header, t, t.solid_foreground).id("reviews-count"),
        press(h_flex().id("reviews").size_full().gap(6).items_center().justify_center().rounded(ROUND.card).bg(INK.review + TINT.wash).border_1().border_dashed().border_color(INK.review + TINT.line).text_size(TEXT.body).font_medium().text_color(asks).hover(s => s.bg(INK.review + TINT.medium))
          .tooltip(yours ? `${yours} of these ${yours === 1 ? "is" : "are"} assigned to you` : "Teammates' pull requests that wait for your review").child(icon(EYE, 13, asks)).child(`Reviews ${asked}`), () => openReviews()))))
      .when(hold > 0, el => el.child(this.counted(side + 10 + GEAR + GAP + PLUS + GAP, STUCK, now, openStuck, this.corner(hold, calling ? t.negative : INK.hold, t).id("stuck-count"),
        button("stuck", "On hold", "hold", t, () => openStuck(), { size: "header", tip: [`${hold} ${hold === 1 ? "worktree" : "worktrees"} on hold`, calling && `${calling} of them ${calling === 1 ? "waits" : "wait"} for your answer`].filter(Boolean).join("\n") }).size_full())))
      .when(Boolean(repo), el => el.child(button("wt-new", "New Worktree", "soft", t, () => newWorktree(sel?.repo ?? repo), { size: "header", color: t.positive, ground: INK.header, mark: "plus", tip: tracker() === "none" ? "Say what you want to do, and it gets a branch and a folder of its own" : "From a ticket, or from your own words" })
        .absolute().right(side + 10 + GEAR + GAP).top(TOP).w(PLUS).opacity(now ? 0.4 : 1)))
      .child(press(h_flex().id("setup").absolute().right(side + 10).top(TOP).w(GEAR).h(CARD).items_center().justify_center().rounded(ROUND.card).hover(s => s.bg(t.hover)).tooltip("Settings").child(icon("settings", 15, legible(t.dim, t, null, { ground: INK.header, least: 3 }))), openSetup))
      .when(buttons, el => el.child(this.controls(t)));
  }
}
