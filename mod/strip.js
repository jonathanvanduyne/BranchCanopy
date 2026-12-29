// The top row: a card per worktree that isn't on hold, then your open pull requests that have none yet, then +.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import * as herdr from "herdr";
import { agents, checking, notify, playSound, readTextFile, run, setShared, shared, theme, window, writeTextFile } from "herdr";
import { INK, TINT } from "./colors.js";
import {
  CONFIG, EYE, HERE, agentName, asideOf, assignColors, busy, calls, closeX, colorOf, current, hostName, icon, job, keepOwners, keepTheme, keptOf, needsOf, newSigns, nextColor, newWorktree, onMac, onWindows, openOn, openReviews, openSetup, openStack, openStuck, openTests, openUrl, openWorktree, ownerOf, prefers, press, prOf, prs,
  removeWorktree, reviews, spaceOf, stackOf, stateOf, testsOf, ticketName, ticketOf, ticketUrl, tidyAside, tool, tracker, trackerName, worktrees, zoomed,
} from "./data.js";
import { Jobs } from "./jobs.js";
import { mergeLook } from "./look.js";
import { noteRoom, noteTabs } from "./notes.js";
import { Requests } from "./past.js";
import { ticketMinutes } from "./start.js";
import { stackState, stackTab, stackTool } from "./stack.js";
import { testTool } from "./tests.js";
import { testState } from "./todo.js";

const LIGHTS = 84, BUTTON = 34, GAP = 8, CARD = 32, TOP = 8, PLUS = 132, ASKED = 104, STUCK = 108, GEAR = 30, LEAST = 190, MOST = 440; // LIGHTS clears the Mac's window buttons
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
  badge(id, color, tip, url, ...children) {
    return press(h_flex().id(id).flex_none().h(17).px(6).gap(4).items_center().rounded(9).bg(color + TINT.soft).text_size(10.5).font_medium().text_color(color).hover(s => s.bg(color + TINT.strong)).tooltip(tip).children(children),
      (_e, cx) => { cx.stop_propagation(); openUrl(cx, url); });
  }

  /** What a pull request needs, in one badge: its state's color, and how many replies wait on you. */
  pull(pr, tickets, t) {
    const [words, tone] = stateOf(pr), needs = needsOf(pr, tickets);
    return this.badge(`pr-${pr.number}`, t[tone], `#${pr.number} ${pr.title}\n${words}${needs ? `, ${needs} waiting on your reply` : ""}`, pr.needs[0]?.url ?? pr.url,
      icon("mods/canopy/pull-request.svg", 11, t[tone]), `#${pr.number}`, words);
  }
  /** The notification dot on a card's corner, with how much is open on it, in the color of the tab under Updates that lists it. Without a number it is only the AI tool that waits. */
  dot(n, color, t) {
    if (!n) return div().absolute().top(-5).right(-4).w(14).h(14).rounded(7).bg(t.blocked).border_2().border_color(INK.header);
    return h_flex().absolute().top(-6).right(-5).h(18).min_w(18).px(5).items_center().justify_center().rounded(9).bg(color).border_2().border_color(INK.header)
      .text_size(10).font_bold().text_color(t.chrome).child(n > 99 ? "99+" : String(n));
  }
  /** A card's place in the row. The dot sits on its corner, outside what the card itself may draw. */
  place(x, width, { count, color }, alert, faded, t, card) {
    return div().absolute().left(x).top(TOP).w(width).h(CARD).opacity(faded ? 0.4 : 1).child(card).when(alert, el => el.child(this.dot(count, color, t)));
  }

  /** What a card's badge has icons for, without those you took off in the settings. */
  marks(w) {
    const on = prefers("card_icons"), has = (id, what) => on.includes(id) ? what : null;
    return { links: has("ticket", w.tickets) ?? [], pull: has("pull", prOf(w)), stack: has("stack", stackOf(w)), tests: on.includes("tests") };
  }
  /** A worktree's dev stack: green while it serves the app. A click opens its controls. */
  stack(w, t) {
    const s = stackOf(w);
    if (!s) return null;
    const [words, tone] = stackState(s, stackTab(w)), lit = tone === "done" ? t.done : null;
    return this.mark(`stack-${w.path}`, icon("server", 11, lit ?? colorOf(w)), lit, colorOf(w), `Dev stack: ${words}`, () => openStack(w));
  }

  /** The mark of the last test run, quiet when the files changed since. The selected card always has it: it is the way to the tests. */
  test(w, t, selected) {
    const r = testsOf(w);
    if (!r) return selected ? this.mark(`tests-${w.path}`, icon("mods/canopy/flask.svg", 11, colorOf(w)), null, colorOf(w), "Run this branch's tests", () => openTests(w)) : null;
    const [words, tone] = testState(r, w.stamp), color = tone === "dim" ? colorOf(w) : t[tone];
    return this.mark(`tests-${w.path}`, r.running ? icon("spinner", 11, color).spin(900) : icon("mods/canopy/flask.svg", 11, color), tone === "dim" ? null : color, colorOf(w), `Tests: ${words}`, () => openTests(w));
  }
  /** A small icon in a card's badge. `lit` is the color it stands out in, or null. */
  mark(id, drawn, lit, color, tip, fn) {
    return press(h_flex().id(id).flex_none().w(16).h(16).items_center().justify_center().rounded(4).when(Boolean(lit), el => el.bg(lit + TINT.soft)).hover(s => s.bg((lit ?? color) + TINT.strong)).tooltip(tip).child(drawn), (_e, cx) => { cx.stop_propagation(); fn(cx); });
  }

  /** How wide a card would like to be: its branch name in full, next to what else it shows. */
  want(branch, links, pr, rest) {
    return Math.max(LEAST, Math.min(MOST, 46 + (branch?.length ?? 13) * 6.7 + links * 18 + (pr ? 48 + stateOf(pr)[0].length * 6 + String(pr.number).length * 6 : 0) + rest));
  }

  /** One row: the branch name as a badge in the worktree's color, with small buttons for its ticket, pull request and dev stack, then its uncommitted files. */
  card(w, x, width, selected, t) {
    const color = colorOf(w), owner = ownerOf(w), tickets = w.tickets ?? [], pr = prOf(w), has = openOn(pr, tickets, t), marks = this.marks(w), stack = marks.stack && this.stack(w, t), test = marks.tests && this.test(w, t, selected), notes = noteTabs(w, selected, t), space = spaceOf(w), status = STATUS[space?.status];
    const now = busy() ? job() : null, mine = Boolean(now) && (now.path === w.path || (now.kind === "create" && now.repo === w.repo && now.branch === w.branch)), alert = has.count > 0 || status === "blocked";
    const doing = mine ? (now.kind === "remove" ? "Removing" : "Opening") : status === "working" ? `${agentName()} is working` : null;
    const about = [w.branch, owner && `${owner}'s work, here for your review`, ...tickets.map(k => ticketOf(k)?.summary), pr && `#${pr.number} ${stateOf(pr)[0]}`, w.path, has.words, doing, status === "blocked" ? `${agentName()} is asking you something` : null].filter(Boolean).join("\n");
    return this.place(x, width, has, alert, now && !mine, t, press(h_flex().id(`wt-${w.path}`).size_full().pl(5).pr(6).gap(6).items_center().rounded(9).overflow_hidden()
      .bg(selected ? color + TINT.soft : t.background).when(selected, el => el.border_2().border_color(color)).when(!selected, el => el.border_1().border_color(t.input)).when(Boolean(owner), el => el.border_dashed())
      .when(!now, el => el.hover(s => s.bg(selected ? color + TINT.medium : t.hover))).tooltip(about), () => this.select(w))
      .child(h_flex().min_w(0).flex_shrink_1().h(21).pl(7).pr(marks.links.length || marks.pull || stack || test ? 3 : 8).gap(6).items_center().rounded(6).overflow_hidden().bg(color + (selected ? TINT.strong : TINT.soft))
        .child(doing ? icon("spinner", 11, color).spin(900) : owner ? icon(EYE, 12, color) : press(div().id(`swatch-${w.path}`).w(9).h(9).flex_none().rounded(5).bg(color).tooltip("Change color"), (_e, cx) => {
          cx.stop_propagation();
          setShared("canopy.colors", { ...shared("canopy.colors"), [w.path]: nextColor(w) });
        }))
        .child(div().min_w(0).flex_shrink_1().truncate().text_size(12.5).font_semibold().text_color(selected ? t.foreground : color).child(w.main && (shared("canopy.local")?.repos ?? []).length > 1 ? `${w.repo.split("/").pop()} ${w.branch ?? ""}` : w.branch ?? "detached HEAD"))
        .children(marks.links.map(key => press(h_flex().id(`ticket-${w.path}-${key}`).flex_none().w(16).h(16).items_center().justify_center().rounded(4).hover(s => s.bg(color + TINT.strong))
          .tooltip(`${ticketName(key)} ${ticketOf(key)?.summary ?? ""}\nOpen in ${trackerName()}`).child(icon("mods/canopy/external.svg", 11, color)), (_e, cx) => { cx.stop_propagation(); openUrl(cx, ticketUrl(key)); })))
        .when(Boolean(marks.pull), el => el.child(press(h_flex().id(`pr-${w.path}`).flex_none().w(16).h(16).items_center().justify_center().rounded(4).hover(s => s.bg(color + TINT.strong))
          .tooltip(`#${pr.number} ${pr.title}\n${stateOf(pr)[0]}\nOpen on ${hostName(w.repo)}`).child(icon("mods/canopy/pull-request.svg", 11, color)), (_e, cx) => { cx.stop_propagation(); openUrl(cx, pr.url); })))
        .when(Boolean(stack), el => el.child(stack)).when(Boolean(test), el => el.child(test)))
      .when(Boolean(owner), el => el.child(div().flex_none().max_w(110).truncate().text_size(11).text_color(INK.review).child(owner)))
      .children(notes ? [notes] : []).child(div().flex_1())
      .when(w.dirty > 0, el => el.child(div().flex_none().text_size(10.5).text_color(t.working).child(`±${w.dirty}`)))
      .child(closeX(`remove-${w.path}`, 17, w.main ? "Done with this branch, or put it on hold…" : "Remove this worktree, or put it on hold…", t, () => removeWorktree(w))));
  }

  /** One of your open pull requests that isn't checked out: a click makes its worktree. */
  ghost(pr, x, width, t) {
    const has = openOn(pr, [], t);
    return this.place(x, width, has, has.count > 0, busy(), t, press(h_flex().id(`ghost-${pr.repo}-${pr.number}`).size_full().px(8).gap(6).items_center().rounded(9).overflow_hidden()
      .border_1().border_color(t.input).border_dashed()
      .hover(s => s.bg(t.hover)).tooltip(`${pr.branch}\n${pr.title}\nClick to check it out in its own worktree${has.words ? `\n${has.words}` : ""}`), () => newWorktree(pr.repo, pr.branch))
      .child(icon("plus", 11, t.dim)).child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(pr.branch))
      .child(this.pull(pr, pr.tickets ?? [], t)));
  }

  /** The worktree being made: it has no card of its own yet. The dialog tells the steps. */
  coming(now, x, width, t) {
    return h_flex().absolute().left(x).top(TOP).w(width).h(CARD).px(10).gap(6).items_center().rounded(9).overflow_hidden().bg(t.accent + TINT.soft).border_1().border_color(t.accent)
      .child(icon("spinner", 12, t.accent).spin(900)).child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(now.branch));
  }

  /** Where the system leaves them to the app: minimize, maximize and close. */
  controls(t) {
    return h_flex().absolute().right(0).top(0).h(TOP + CARD + TOP).children([["minus", "Minimize", "minimize"], window()?.maximized ? ["icons/ctl-restore.svg", "Restore", "maximize"] : ["square", "Maximize", "maximize"], ["x", "Close", "close"]].map(([name, tip, command]) =>
      h_flex().id(`window-${command}`).flex_none().w(BUTTON).h_full().items_center().justify_center().text_color(t.dim).cursor_pointer().tooltip(tip)
        .hover(s => command === "close" ? s.bg(t.blocked + TINT.medium).text_color(t.blocked) : s.bg(t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run(`window.${command}`)).child(icon(name, 12, t.dim))));
  }

  render() {
    const buttons = Boolean(window()?.buttons), LEFT = onMac() ? LIGHTS : 10, side = buttons ? 3 * BUTTON : 0;
    const t = theme(), every = worktrees(), sel = current(every), here = every.filter(w => !asideOf(w) || w.path === sel?.path), all = [...here.filter(w => !ownerOf(w)), ...here.filter(ownerOf)],
      aside = every.filter(asideOf), stuck = every.filter(w => newSigns(w).length), away = aside.length + stuck.length, calling = aside.filter(calls).length, kept = every.filter(keptOf), hold = away || kept.length, [tone, fill, over, line] = away ? [INK.hold, INK.holdFill, INK.holdOver, INK.holdLine] : [t.dim, t.dim + TINT.soft, t.dim + TINT.medium, t.dim + TINT.line], asked = reviews().length, yours = reviews().filter(r => r.yours).length, repo = shared("canopy.local")?.repos?.[0]?.path;
    const now = busy() ? job() : null, coming = now?.kind === "create" && !every.some(w => w.repo === now.repo && w.branch === now.branch) ? now : null;
    const loose = prs().filter(p => p.mine !== false && !every.some(w => w.repo === p.repo && w.branch === p.branch) && !(coming?.repo === p.repo && coming.branch === p.branch));
    const room = this.width - side - LEFT - PLUS - GEAR - GAP - (asked ? ASKED + GAP : 0) - (hold ? STUCK + GAP : 0) - 10 - GAP;
    const wants = [...all.map(w => [w, this.marks(w)]).map(([w, m]) => this.want(w.branch, m.links.length + (m.pull ? 1 : 0), null, 24 + noteRoom(w) + (w.dirty > 0 ? 28 : 0) + (m.stack ? 24 : 0) + (m.tests && testsOf(w) ? 24 : 0) + (ownerOf(w) ? Math.min(110, ownerOf(w).length * 6.2) + 6 : 0))), ...loose.map(p => Math.min(300, this.want(p.branch, 0, p, 0))), ...(coming ? [this.want(coming.branch, 0, null, 0)] : [])];
    const share = Math.min(1, (room - wants.length * GAP) / wants.reduce((sum, w) => sum + w, 0)), widths = wants.map(w => Math.max(LEAST, w * share)); // too many: all get narrower, then the row scrolls
    const at = widths.map((_, n) => widths.slice(0, n).reduce((sum, w) => sum + w + GAP, 0)), total = widths.reduce((sum, w) => sum + w + GAP, 0);
    const i = all.findIndex(w => w.path === sel?.path);
    if (coming) this.offset = total - room; // the one being made is last
    if (i >= 0 && this.shown !== sel.path) { // bring a newly selected card into view
      this.shown = sel.path;
      this.offset = Math.max(Math.min(this.offset, at[i]), at[i] + widths[i] + GAP - room);
    }
    this.offset = Math.max(0, Math.min(this.offset, total - room));
    const empty = shared("canopy.config")?.repos?.length === 0, note = this.error ?? (empty ? "Add your repositories to start" : every.length ? null : (shared("canopy.local")?.repos?.length ?? 0) < (shared("canopy.config")?.repos?.length ?? 1) ? "Reading worktrees…" : "No worktrees found");
    return div().id("canopy-strip").relative().size_full().overflow_hidden().bg(INK.header).border_b(1).border_color(t.input)
      .on_size_change((size, cx) => { this.width = zoomed(size).w; cx.notify(); })
      .on_scroll_wheel((e, cx) => { this.offset -= Math.abs(e.delta.x) > Math.abs(e.delta.y) ? e.delta.x : e.delta.y; cx.notify(); })
      .child(div().absolute().left(LEFT).top(0).w(room).h(TOP + CARD).overflow_hidden()
        .children(all.map((w, n) => this.card(w, at[n] - this.offset, widths[n], n === i, t)))
        .children(loose.map((p, n) => this.ghost(p, at[all.length + n] - this.offset, widths[all.length + n], t)))
        .when(Boolean(coming), el => el.child(this.coming(coming, at.at(-1) - this.offset, widths.at(-1), t)))
        .when(Boolean(note), el => el.child(press(h_flex().id("strip-note").absolute().left(total).top(TOP).h(CARD).items_center().text_size(12).text_color(this.error ? t.blocked : empty ? t.accent : t.dim).child(note), () => { if (empty) openSetup(); }))))
      .when(asked > 0, el => el.child(press(h_flex().id("reviews").absolute().right(side + 10 + GEAR + GAP + PLUS + GAP + (hold ? STUCK + GAP : 0)).top(TOP).w(ASKED).h(CARD).opacity(now ? 0.4 : 1).gap(6).items_center().justify_center().rounded(9)
        .bg(INK.review + TINT.wash).border_1().border_dashed().border_color(INK.review + TINT.line).text_size(12).font_medium().text_color(INK.review).hover(s => s.bg(INK.review + TINT.medium)).tooltip(yours ? `${yours} of these ${yours === 1 ? "is" : "are"} assigned to you` : "Teammates' pull requests that wait for your review")
        .child(icon(EYE, 13, INK.review)).child(`Reviews ${asked}`), () => openReviews())
        .when(yours > 0, el => el.child(div().absolute().top(-6).right(-5).min_w(15).h(15).px(4).rounded(8).bg(t.solid).text_size(9.5).line_height("15px").font_semibold().text_center().text_color(t.solid_foreground).child(String(yours))))))
      .when(hold > 0, el => el.child(press(h_flex().id("stuck").absolute().right(side + 10 + GEAR + GAP + PLUS + GAP).top(TOP).w(STUCK).h(CARD).opacity(now ? 0.4 : 1).gap(6).items_center().justify_center().rounded(9)
        .bg(fill).border_1().border_color(line).text_size(12).font_medium().text_color(tone).hover(s => s.bg(over))
        .tooltip([aside.length && `${aside.length} on hold`, stuck.length && `${stuck.length} that ${stuck.length === 1 ? "seems" : "seem"} stuck: your call`, kept.length && `${kept.length} you kept in the header`, calling && `${calling} on hold ${calling === 1 ? "waits" : "wait"} for your answer`].filter(Boolean).join("\n"))
        .child(icon("mods/canopy/hand.svg", 14, tone)).child(away ? `On hold ${away}` : "On hold"), () => openStuck())
        .when(calling > 0, el => el.child(this.dot(calling, t.blocked, t)))))
      .when(Boolean(repo), el => el.child(press(h_flex().id("wt-new").absolute().right(side + 10 + GEAR + GAP).top(TOP).w(PLUS).h(CARD).opacity(now ? 0.4 : 1).gap(6).items_center().justify_center().rounded(9)
        .bg(t.done + TINT.soft).border_1().border_color(t.done + TINT.line).text_size(12).font_medium().text_color(t.done).hover(s => s.bg(t.done + TINT.medium)).tooltip(tracker() === "none" ? "Say what you want to do, and it gets a branch and a folder of its own" : "From a ticket, or from your own words")
        .child(icon("plus", 14, t.done)).child("New Worktree"), () => newWorktree(sel?.repo ?? repo))))
      .child(press(h_flex().id("setup").absolute().right(side + 10).top(TOP).w(GEAR).h(CARD).items_center().justify_center().rounded(9).hover(s => s.bg(t.hover)).tooltip("Settings").child(icon("settings", 15, t.dim)), openSetup))
      .when(buttons, el => el.child(this.controls(t)));
  }
}
