// The setup dialog: repositories, AI tool, code host and tickets, each with its own sign-in. The sign-ins run in a terminal window (setup.py),
// so nothing secret passes through here; this only shows what is done.
import { div } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, notify, pickFiles, pickFolder, props, readTextFile, setShared, shared, theme } from "herdr";
import { INK, TINT } from "./colors.js";
import { AGENTS, CONFIG, HERE, HOSTS, argv, closeX, icon, keepTheme, mono, prefers, press, programName, setupColor, tool, tracker } from "./data.js";
import { colorsIn, paletteOf } from "./palette.js";
import { lookTab, noticesTab, ownPalettes } from "./preferences.js";
import { chosen as trackerChosen, claudeReads, progress, ticketMinutes, trackersFor } from "./start.js";

const TABS = [["connect", "Connections"], ["look", "Look"], ["notices", "Notifications"]];
const TRACKERS = { jira: "Jira", github: "GitHub Issues", azure: "Azure DevOps", none: "None" };

export class Setup {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.tab = "connect"; this.state = null; this.error = null; this.busy = null; this.changes = 0; this.queue = []; this.preferred = {}; // what was just clicked, until the file has it
    this.site = InputState.new({ placeholder: "yourcompany.atlassian.net", value: "" });
    this.own = InputState.new({ placeholder: "othercompany.atlassian.net", value: "" });
    this.project = InputState.new({ placeholder: "dev.azure.com/organization/project", value: "" });
    this.other = InputState.new({ placeholder: "The command that starts it", value: "" });
    this.opener = InputState.new({ placeholder: "myeditor --line $LINE $FILE", value: "" });
    for (const [field, flag, save] of [[this.site, "siting", cx => this.saveSite(cx)], [this.own, "owning", cx => this.saveOwn(cx)], [this.project, "placing", cx => this.saveProject(cx)], [this.other, "naming", cx => this.saveOther(cx)], [this.opener, "opening", cx => this.saveOpener(cx)]]) {
      field.on("focus", (_e, cx) => { this[flag] = true; cx.notify(); });
      field.on("blur", (_e, cx) => { this[flag] = false; save(cx); cx.notify(); });
      field.on("submit", (_e, cx) => save(cx));
    }
    if (checking()) return;
    this.handle.focus();
    this.custom = !AGENTS[programName(argv()[0])];
    if (this.custom) this.other.set_value(argv().join(" "));
    this.opener.set_value(prefers("editor_command"));
    this.site.set_value((shared("canopy.config")?.jira?.site ?? "").replace(/^https:\/\//, ""));
    this.project.set_value(shared("canopy.config")?.azure?.project ?? "");
    this.look(cx);
    cx.timer.every(3000, cx => this.look(cx)); // a sign-in in the terminal shows here by itself
  }
  /** What was changed last is saved first. */
  close() {
    if (this.busy && this.queue.length) { this.closing = true; return; }
    setShared("canopy.refresh", Date.now()); closeOverlay(props().overlay);
  }

  tool(...args) { return tool("setup.py", args, 600000, { config: true }); }

  look(cx) {
    if (this.looking || this.busy) return;
    this.looking = true;
    const before = this.changes;
    cx.spawn(async cx => {
      try { const state = await this.tool("state"); await this.reread(); if (before === this.changes) this.take(state); }
      catch (e) { if (!this.error) this.error = String(e.message ?? e); }
      finally { this.looking = false; cx.notify(); }
    });
  }
  /** The guide in the main window shows the same steps. Only what is done goes there, no account names. */
  take(state) {
    this.state = state;
    if (state.own_sites?.some(o => o.path === this.owner)) { this.owner = null; this.adding = false; this.own.set_value(""); } // it is on the list now
    const done = progress(state, shared("canopy.config"));
    if (JSON.stringify(done) !== JSON.stringify(shared("canopy.setup"))) setShared("canopy.setup", done);
  }
  /** The other islands read the settings from here. */
  async reread() {
    const text = await readTextFile(CONFIG());
    if (text === null || text === this.text) return;
    this.text = text;
    const settings = { ...JSON.parse(text), ...this.preferred };
    setShared("canopy.config", settings);
    await keepTheme(settings);
  }

  /** Changes a setting, or opens a sign-in. `busy` names what it waits for. One at a time: what is asked meanwhile comes after it. */
  act(cx, busy, mode, ...args) {
    const step = [busy, mode, ...args], same = other => other.join("\0") === step.join("\0");
    if (!this.busy) { this.error = null; return this.work(cx, step); }
    if (mode === "set" || mode === "prefer") this.queue = this.queue.filter(q => !(q[1] === mode && q[2] === args[0])); // only its last value counts
    if (!same(this.running) && !this.queue.some(same)) this.queue.push(step);
  }
  work(cx, step) {
    const [busy, mode, ...args] = step;
    this.busy = busy; this.running = step; this.changes++;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const state = await this.tool(mode, ...args);
        if (mode === "prefer" && !this.queue.some(q => q[2] === args[0])) delete this.preferred[args[0]];
        await this.reread();
        if (state) this.take(state);
        if (mode === "leave") setShared("canopy.refresh", Date.now()); // Esc closes the dialog without `close`
        if (mode === "open") notify({ title: "Continue in the terminal window", body: "BranchCanopy notices by itself when you are signed in.", timeout: 8000 });
      } catch (e) {
        this.error = String(e.message ?? e);
        if (mode === "prefer") { delete this.preferred[args[0]]; this.text = null; } // the next look shows what the file still says
      } finally {
        const next = this.queue.shift();
        this.busy = null;
        if (next) this.work(cx, next);
        else if (this.closing && !this.error) this.close();
        else this.closing = false;
        cx.notify();
      }
    });
  }
  /** Changes a preference. The window shows it at once, before it is saved. */
  prefer(cx, key, value) {
    this.preferred[key] = value;
    const settings = { ...shared("canopy.config"), [key]: value };
    setShared("canopy.config", settings);
    if (key === "palette" || key === "theme") cx.spawn(() => keepTheme(settings));
    this.act(cx, key, "prefer", key, JSON.stringify(value));
  }
  /** Changes to a theme as it is, without a palette of yours on top. */
  wear(cx, theme) {
    if (shared("canopy.config")?.palette) this.prefer(cx, "palette", null);
    this.prefer(cx, "theme", theme);
  }
  /** The system's own folder picker. The folder may be anywhere in a repository, or hold several: then you say which. */
  choose(cx) {
    if (this.choosing) return;
    this.choosing = true;
    cx.spawn(async cx => {
      try {
        const path = await pickFolder({ prompt: "Add" });
        if (!path) return;
        this.finding = true; this.error = null; cx.notify();
        const found = await this.tool("find", path);
        if (found.repos.length > 1) this.found = { ...found, off: new Set() };
        else if (found.repos.length) this.act(cx, "repos", "add", found.repos[0].path);
        else notify({ title: `Nothing new in ${found.folder}`, body: "Its repositories are on the list already.", timeout: 6000 });
      } catch (e) { this.error = String(e.message ?? e); }
      finally { this.choosing = this.finding = false; cx.notify(); }
    });
  }
  addFound(cx) {
    const paths = this.found.repos.map(r => r.path).filter(p => !this.found.off.has(p));
    if (!paths.length) return;
    this.found = null;
    this.act(cx, "repos", "add", ...paths);
  }
  /** Brings in a palette, from a file or from what was copied. */
  chooseColors(cx) {
    if (this.choosing) return;
    this.choosing = true;
    cx.spawn(async cx => {
      try {
        const [path] = await pickFiles({ prompt: "Use these colors" }) ?? [];
        if (path) await this.bring(cx, await readTextFile(path), path.split(/[\\/]/).pop());
      } catch (e) { this.error = `That file can't be read as text: ${e.message ?? e}`; }
      finally { this.choosing = false; cx.notify(); }
    });
  }
  keepPalettes(all) { setShared("canopy.palettes", all); }
  /** Takes one of your palettes off the list. The theme below it stays. */
  dropPalette(cx, name) {
    this.keepPalettes(ownPalettes().filter(p => p.name !== name));
    if (shared("canopy.config")?.palette?.name === name) this.prefer(cx, "palette", null);
  }
  async bring(cx, text, name) {
    const base = JSON.parse(await readTextFile(`${HERE()}/theme.json`)), found = paletteOf(colorsIn(text ?? ""), base.colors.background);
    if (found) { this.error = null; this.keepPalettes([...ownPalettes().filter(p => p.name !== name), { name, ...found }]); this.prefer(cx, "palette", { name, ...found }); }
    else { this.error = `No colors found${name === "Pasted colors" ? " in what you copied" : ` in ${name}`}. A list like #0B5FFF, #FF6B35 is enough.`; cx.notify(); }
  }
  saveSite(cx) {
    const text = this.site.value().trim(), was = (shared("canopy.config")?.jira?.site ?? "").replace(/^https:\/\//, "");
    if (text.replace(/^https:\/\//, "").replace(/\/$/, "") !== was) this.act(cx, "site", "set", "jira.site", JSON.stringify(text));
  }
  /** `owner`: the repository that gets a site of its own. */
  saveOwn(cx) {
    const text = this.own.value().trim();
    if (this.owner && text) this.act(cx, "own", "set", `jira.site:${this.owner}`, JSON.stringify(text));
  }
  saveProject(cx) {
    const text = this.project.value().trim();
    if (text !== (shared("canopy.config")?.azure?.project ?? "")) this.act(cx, "project", "set", "azure.project", JSON.stringify(text));
  }
  saveOther(cx) {
    const text = this.other.value().trim();
    if (this.custom && text && text !== argv().join(" ")) this.act(cx, "agent", "set", "agent", JSON.stringify(text));
  }
  saveOpener(cx) {
    const text = this.opener.value().trim();
    if (text !== prefers("editor_command")) this.prefer(cx, "editor_command", text);
  }

  // --- the pieces ---

  /** One step: a tick once it's done, its name, and what belongs to it. */
  step(n, done, title, t, ...inside) {
    return h_flex().flex_none().items_start().gap(12)
      .child(done ? h_flex().flex_none().w(22).h(22).items_center().justify_center().rounded(11).bg(t.done + TINT.soft).child(icon("check", 13, t.done))
        : h_flex().flex_none().w(22).h(22).items_center().justify_center().rounded(11).bg(setupColor(t) + TINT.soft).text_size(12).font_semibold().text_color(setupColor(t)).child(String(n)))
      .child(v_flex().flex_1().min_w(0).gap(8).child(h_flex().h(22).items_center().font_semibold().child(title)).children(inside.filter(Boolean)));
  }
  pick(id, words, mark, color, on, t, fn) {
    return press(h_flex().id(`pick-${id}`).flex_none().h(30).px(11).gap(7).items_center().rounded(8).border_1().text_size(12.5).border_color(on ? color : t.input).bg(on ? color + TINT.soft : t.background)
      .text_color(on ? t.foreground : t.muted).hover(s => s.border_color(color)).when(Boolean(mark), el => el.child(icon(mark, 14, on ? color : t.dim))).child(words), fn);
  }
  /** What is signed in, with the one button that is needed: to sign in, or, given `out` = {what, note}, to sign out. That asks once more, in the same place. */
  line(id, good, words, action, t, what, out) {
    if (out && this.busy === `leave ${out.what}`) return this.line(id, undefined, "Signing out…", null, t);
    if (out && this.leaving === id) return this.confirm(id, out, t);
    return h_flex().id(id).min_h(30).gap(8).items_center().text_size(12.5)
      .child(good === undefined ? icon("spinner", 13, t.dim).spin(900) : icon(good ? "circle-check" : "clock", 14, good ? t.done : t.working))
      .child(div().flex_1().min_w(0).line_height("17px").text_color(good ? t.foreground : t.muted).child(words))
      .when(Boolean(action), el => el.child(this.go(id, action, good === false, t, what)))
      .when(Boolean(out), el => el.child(press(h_flex().id(`${id}-out`).flex_none().h(28).px(10).items_center().rounded(7).text_size(12).text_color(t.muted).hover(s => s.bg(t.raised).text_color(t.foreground)).tooltip("To sign in with another account")
        .child("Sign out"), () => { this.leaving = id; })));
  }
  /** The button that opens a sign-in. `strong`: nothing works without it. */
  go(id, words, strong, t, what) {
    return press(h_flex().id(`${id}-go`).flex_none().h(28).px(12).gap(6).items_center().rounded(7).bg(strong ? t.solid : t.raised).text_color(strong ? t.solid_foreground : t.foreground).text_size(12).font_medium().hover(s => s.opacity(0.85))
      .child(words).child(icon("mods/canopy/external.svg", 11, strong ? t.solid_foreground : t.dim)), (_e, cx) => this.act(cx, what, "open", what));
  }
  /** One of several settings of a step, with its name in front. */
  row(name, t, ...inside) {
    return h_flex().items_start().gap(10).child(h_flex().flex_none().w(74).h(30).items_center().text_size(12).text_color(t.dim).child(name))
      .child(v_flex().flex_1().min_w(0).min_h(30).justify_center().gap(6).children(inside.filter(Boolean)));
  }
  /** One way to sign in: what it is, and in a few words what to know about it. */
  way(mark, title, note, color, t, button) {
    return h_flex().min_h(44).py(6).pl(10).pr(6).gap(10).items_center().child(mark)
      .child(v_flex().flex_1().min_w(0).child(div().text_size(12.5).line_height("17px").child(title)).child(div().text_size(11.5).line_height("16px").text_color(color).child(note)))
      .when(Boolean(button), el => el.child(button));
  }
  confirm(id, out, t) {
    const button = (name, words, bg, fg, fn) => press(h_flex().id(`${id}-${name}`).flex_none().h(28).px(12).items_center().rounded(7).bg(bg).text_color(fg).text_size(12).font_medium().hover(s => s.opacity(0.85)).child(words), fn);
    return h_flex().id(id).p(10).gap(8).items_center().rounded(8).border_1().border_color(t.blocked + TINT.line).text_size(12.5)
      .child(div().flex_1().min_w(0).line_height("17px").child(out.note))
      .child(button("keep", "Cancel", t.raised, t.foreground, () => { this.leaving = null; }))
      .child(button("leave", "Sign out", t.blocked + TINT.soft, t.blocked, (_e, cx) => { this.leaving = null; this.act(cx, `leave ${out.what}`, "leave", out.what); }));
  }
  signIn(id, name, tool, t) {
    if (!tool) return this.line(id, undefined, "Checking…", null, t);
    if (!tool.installed) return this.line(id, false, `${name} isn't installed yet`, "Install", t, id);
    if (tool.signed === null) return this.line(id, true, `${name} is installed. It asks you to sign in when it first starts.`, "Sign in now", t, id);
    const as = tool.who ? ` as ${tool.who}` : "";
    return tool.signed ? this.line(id, true, `Signed in to ${name}${as}`, null, t, null, { what: id, note: `Sign out of ${name}${tool.who ? ` (${tool.who})` : ""}? Every program on this computer that uses this sign-in is signed out too.` }) : this.line(id, false, `Not signed in to ${name}`, "Sign in", t, id);
  }
  field(id, focused, state, t) {
    return div().id(id).flex_none().h(32).px(10).rounded(8).bg(t.background).border_1().border_color(focused ? t.accent : t.input).text_size(12.5).text_color(t.foreground).cursor_text().child(Input.new(state).h_full());
  }

  /** The repositories of a folder that holds several, each with a tick. */
  several(t) {
    const { folder, repos, off, all } = this.found, n = repos.length - off.size;
    const button = (id, words, on, fn) => press(h_flex().id(id).flex_none().h(30).px(12).items_center().rounded(8).bg(on ? t.solid : t.raised).text_color(on ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().hover(s => s.opacity(0.85)).child(words), fn);
    return v_flex().gap(8).p(10).rounded(8).border_1().border_color(setupColor(t) + TINT.line)
      .child(div().text_size(12.5).child(`${repos.length} repositories in ${folder}`))
      .child(v_flex().gap(2).children(repos.map(r => {
        const on = !off.has(r.path);
        return press(h_flex().id(`found-${r.path}`).h(28).px(6).gap(8).items_center().rounded(6).text_size(12.5).hover(s => s.bg(t.raised))
          .child(h_flex().flex_none().w(16).h(16).items_center().justify_center().rounded(4).border_1().border_color(on ? setupColor(t) : t.dim).bg(on ? setupColor(t) : t.background).when(on, el => el.child(icon("check", 11, t.background))))
          .child(div().flex_none().max_w(300).truncate().font_medium().text_color(on ? t.foreground : t.muted).child(r.name))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(r.host ? `${HOSTS[r.host]}  ${r.slug}` : "Not on GitHub or Azure DevOps")), (_e, cx) => { if (on) off.add(r.path); else off.delete(r.path); cx.notify(); });
      })))
      .when(!all, el => el.child(div().text_size(11.5).line_height("16px").text_color(t.working).child("That folder is too big to look through all of it. Choose a smaller one if a repository is missing.")))
      .child(h_flex().gap(8).child(button("found-add", n ? `Add ${n}` : "Tick at least one", n > 0, (_e, cx) => this.addFound(cx))).child(button("found-cancel", "Cancel", false, (_e, cx) => { this.found = null; cx.notify(); })));
  }

  repos(s, t) {
    const list = s?.repos ?? (shared("canopy.config")?.repos ?? []).map(path => ({ path, name: path.split("/").pop() })); // until the first answer: the names, so that nothing jumps
    return this.step(1, this.done.repos, "Repositories", t,
      list.length > 0 && v_flex().gap(4).children(list.map(r => h_flex().id(`repo-${r.path}`).h(32).pl(10).pr(4).gap(8).items_center().rounded(8).bg(t.background).text_size(12.5)
        .child(icon("folder", 14, r.error ? t.blocked : setupColor(t))).child(div().flex_none().font_medium().child(r.name))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(r.error ? t.blocked : t.dim).child(r.error ?? (r.host ? `${HOSTS[r.host]}  ${r.slug}` : !s ? "" : "Its remote isn't on GitHub or Azure DevOps, so no pull requests show")))
        .child(closeX(`drop-${r.path}`, 22, "Take it off the list. Nothing on disk changes.", t,
          (_e, cx) => this.act(cx, "repos", "drop", r.path))))),
      this.found ? this.several(t) : h_flex().gap(10).items_center().child(press(h_flex().id("repo-add").flex_none().h(30).px(12).gap(7).items_center().rounded(8).bg(list.length || !s ? t.raised : t.solid).text_color(list.length || !s ? t.foreground : t.solid_foreground).text_size(12.5).font_medium().hover(s => s.opacity(0.85))
        .child(icon(this.busy === "repos" || this.finding ? "spinner" : "folder-plus", 14, list.length || !s ? t.foreground : t.solid_foreground)).child(list.length ? "Add another" : "Choose a folder"), (_e, cx) => this.choose(cx)))
        .when(s && !list.length, el => el.child(div().flex_1().min_w(0).text_size(12).text_color(t.dim).child("A repository, or a workspace that holds several"))));
  }

  agent(s, t) {
    const now = this.custom ? null : programName(argv()[0]), a = AGENTS[now], tool = s?.agents?.[now];
    return this.step(2, this.custom ? Boolean(this.other.value().trim()) : this.done.agent, "AI tool", t,
      h_flex().flex_wrap().gap(6).children(Object.entries(AGENTS).map(([id, x]) => this.pick(id, x.title, x.icon, x.color, now === id, t, (_e, cx) => { this.custom = false; this.act(cx, "agent", "set", "agent", JSON.stringify(id)); })))
        .child(this.pick("other", "Other", "terminal", setupColor(t), this.custom, t, (_e, cx) => { this.custom = true; this.other.focus(); cx.notify(); })),
      this.custom ? this.field("agent-other", this.naming, this.other, t) : a && this.signIn(now, a.title, tool, t),
      now === "gemini" && tool?.installed && div().text_size(11.5).line_height("16px").text_color(t.dim).child("To use another account, type /auth in Gemini."),
      now === "gemini" && div().text_size(11.5).line_height("16px").text_color(t.dim).child("With a free Google account, Google has replaced Gemini CLI by Antigravity CLI. Choose Other and type its command."));
  }

  /** The one host in use. Repositories on both: you choose. */
  hosts(s, t) {
    if (!s && shared("canopy.config")?.repos?.length) return this.step(3, false, "Code host", t, this.line("hosts", undefined, "Checking…", null, t));
    const both = new Set((s?.repos ?? []).map(r => r.host).filter(Boolean)).size > 1, lines = s?.host === "github" ? [this.signIn("github", "GitHub", s.github, t)]
      : Object.entries(s?.azure ?? {}).map(([org, { ok, who }]) => ok === null ? this.offline(`azure-${org}`, org, t)
        : this.line(`azure-${org}`, ok, ok ? `Signed in to Azure DevOps (${org}) as ${who}` : `Not signed in to Azure DevOps (${org})`, ok ? null : "Sign in", t, "azure", ok ? this.leaveAzure(org) : null));
    return this.step(3, this.done.host, "Code host", t,
      both && h_flex().gap(6).children(Object.entries(HOSTS).map(([id, words]) => this.pick(`host-${id}`, words, null, setupColor(t), s.host === id, t, (_e, cx) => this.act(cx, "host", "set", "host", JSON.stringify(id))))),
      both && div().text_size(11.5).line_height("16px").text_color(t.dim).child(`You use one at a time. Pull requests show for your repositories on ${HOSTS[s.host]}.`),
      ...(lines.length ? lines : [div().text_size(12.5).text_color(t.dim).child(s?.repos?.length ? "None of your repositories is on GitHub or Azure DevOps" : "Found by itself once a repository is added: GitHub or Azure DevOps")]));
  }

  offline(id, org, t) { return this.line(id, false, `Azure DevOps (${org}) can't be reached. Are you online?`, null, t); }
  /** A token was saved for this organization alone; the Azure CLI's sign-in is one for all of them. */
  leaveAzure(org) {
    return { what: `azure:${org}`, note: this.state.tokens?.includes(org) ? `Sign out of ${org}? The token saved on this computer is deleted.` : "Sign out of the Azure CLI? That covers all your organizations, and every program on this computer that uses it." };
  }

  /** How Claude's last look at Jira went. With several sites it isn't known which of them it was. */
  claudeReads() {
    if (this.state?.own_sites?.length) return "unknown";
    return claudeReads(shared("canopy.jira"), shared("canopy.remote")?.ask, shared("canopy.tickets"));
  }
  /** The sign-in of one Jira site. `what`: "jira", or "jira:<host>" for a repository's own. */
  jiraLine(s, what, name, token, t) {
    if (!s) return this.line(what, undefined, "Checking…", null, t);
    if (token) return this.line(what, true, `Signed in to ${name}${typeof token === "string" ? ` as ${token}` : ""}`, null, t, null, { what, note: `Sign out of ${name}? The token in ${s.store} is deleted.` });
    if (!s.by_agent) return this.line(what, false, `${name} needs an API token to show your tickets`, "Sign in", t, what);
    const add = this.go(what, "Add a token", false, t, what), reads = this.claudeReads();
    if (what !== "jira") return h_flex().h(30).gap(8).items_center().text_size(12.5).child(icon(AGENTS.claude.icon, 14, INK.claude)).child(div().flex_1().min_w(0).child("Through Claude")).child(add);
    const [mark, note, color] = {
      works: [icon("circle-check", 14, t.done), `Works. Looks every ${ticketMinutes(shared("canopy.config"))} minutes.`, t.dim],
      reading: [icon("spinner", 13, t.dim).spin(900), "Reading your tickets…", t.dim],
      failed: [icon("clock", 14, t.working), "Couldn't read Jira. Check Claude's Atlassian connector.", t.working],
      unknown: [icon(AGENTS.claude.icon, 14, INK.claude), "Needs Claude's Atlassian connector", t.dim],
    }[reads];
    return v_flex().rounded(8).border_1().border_color(t.input).bg(t.background)
      .child(this.way(mark, "Through Claude", note, color, t))
      .child(div().h(1).bg(t.input))
      .child(this.way(icon("plus", 14, t.dim), "With your own token", "Faster, and saves Claude usage", t.dim, t, add));
  }
  /** The repositories with a Jira site of their own, for who works for more than one company. */
  ownSites(s, t) {
    const own = s?.own_sites ?? [], name = path => s.repos.find(r => r.path === path)?.name ?? path.split(/[\\/]/).pop(), free = (s?.repos ?? []).filter(r => !own.some(o => o.path === r.path));
    if (!own.length && free.length < 2) return [];
    const quiet = (id, sign, words, fn) => press(h_flex().id(id).flex_none().h(24).items_center().gap(6).text_size(12).text_color(t.muted).hover(st => st.text_color(t.foreground)).child(sign && icon(sign, 12, t.dim)).child(words), fn);
    return [
      ...own.map((o, i) => v_flex().gap(2).pl(10).pr(4).py(4).rounded(8).bg(t.background)
        .child(h_flex().h(26).gap(8).items_center().text_size(12.5).child(icon("folder", 14, INK.ticket)).child(div().flex_none().font_medium().child(name(o.path)))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(o.host))
          .child(closeX(`own-drop-${o.path}`, 22, "Use the same site as the others again", t, (_e, cx) => this.act(cx, "own", "set", `jira.site:${o.path}`, JSON.stringify("")))))
        .child(own.findIndex(x => x.host === o.host) === i ? this.jiraLine(s, `jira:${o.host}`, o.host, o.token, t) : null)), // one sign-in for a site that two of them use
      this.adding ? v_flex().gap(8).p(10).rounded(8).border_1().border_color(INK.ticket + TINT.line)
        .child(div().text_size(12.5).child("Which repository has its tickets on another site?"))
        .child(h_flex().flex_wrap().gap(6).children(free.map(r => this.pick(`own-${r.path}`, r.name, "folder", INK.ticket, this.owner === r.path, t, (_e, cx) => { this.owner = r.path; this.own.focus(); cx.notify(); }))))
        .child(this.owner ? this.field("jira-own", this.owning, this.own, t) : null)
        .child(quiet("own-cancel", null, "Cancel", (_e, cx) => { this.adding = false; this.owner = null; this.own.set_value(""); cx.notify(); }))
        : free.length > 0 && quiet("own-add", "plus", "Another site for one repository", (_e, cx) => { this.adding = true; cx.notify(); }),
    ];
  }

  /** An organization or an account that step 3 already shows isn't shown again. */
  tickets(s, t) {
    const set = shared("canopy.config") ?? {}, chosen = trackerChosen(set), kind = chosen ? tracker() : null, jira = kind === "jira", azure = kind === "azure", items = Object.entries(s?.boards ?? {});
    return this.step(4, this.done.tickets && !(jira && s?.by_agent && !s.jira_token && this.claudeReads() === "failed"), "Tickets", t,
      h_flex().flex_wrap().gap(6).children(trackersFor(s?.host, set).map(id => this.pick(id, TRACKERS[id], null, INK.ticket, kind === id, t, (_e, cx) => this.act(cx, "tickets", "set", "tickets", JSON.stringify(id))))),
      ...(jira ? this.jiraRows(s, t) : azure ? this.azureRows(s, items, t) : kind === "github" ? [this.row("Sign-in", t, s?.host !== "github" ? this.signIn("github", "GitHub", s?.github, t)
        : this.line("issues", Boolean(s.github?.signed), s.github?.signed ? "Same as your code host" : "Sign in to your code host first", null, t))] : []),
      chosen && kind !== "none" && this.row("Branches", t, this.example(jira ? "ABC-123" : "123", jira ? "The key links a branch to its ticket" : `The ${azure ? "work item" : "issue"} number links a branch to it`, t)));
  }
  jiraRows(s, t) {
    const own = this.ownSites(s, t);
    return [this.row("Site", t, this.field("jira-site", this.siting, this.site, t)), this.row("Sign-in", t, this.jiraLine(s, "jira", "Jira", s?.jira_token, t)), own.length > 0 && this.row("Other sites", t, ...own)];
  }
  azureRows(s, items, t) {
    const lines = items.filter(([org, ok]) => ok || !s.azure?.[org]).map(([org, ok]) => ok === null ? this.offline(`boards-${org}`, org, t) : this.line(`boards-${org}`, ok === true, ok === true ? `Work items of ${org} can be read` : ok ? `Your token for ${org} can't read work items. Make one that can.` : `Not signed in to Azure DevOps (${org})`, ok === true ? null : "Sign in", t, "azure", ok === true && !s.azure?.[org] ? this.leaveAzure(org) : null));
    return [
      this.row("Project", t, this.field("azure-project", this.placing, this.project, t),
        div().text_size(11.5).line_height("16px").text_color(s?.unplaced?.length ? t.working : t.dim).child(s?.unplaced?.length ? `Which project are the work items of ${s.unplaced.join(", ")} in? Paste its address above.` : "The same project as your code, unless you paste another.")),
      lines.length > 0 && this.row("Sign-in", t, ...lines),
    ];
  }
  /** What a branch is called, so that its ticket is found. */
  example(key, note, t) {
    return h_flex().gap(10).items_center()
      .child(h_flex().flex_none().h(22).px(7).items_center().rounded(5).bg(t.raised).font_family(mono()).text_size(11.5).child(div().text_color(INK.ticket).child(key)).child(div().text_color(t.dim).child("-fix-login")))
      .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.dim).child(note));
  }

  /** The names of the tabs, in the title bar. */
  tabs(t) {
    return h_flex().flex_none().gap(2).children(TABS.map(([id, words]) => press(h_flex().id(`setup-${id}`).h(28).px(11).items_center().rounded(7).text_size(12.5).font_medium()
      .bg(this.tab === id ? t.selected : INK.clear).text_color(this.tab === id ? t.foreground : t.muted).hover(s => s.text_color(t.foreground)).child(words), () => { this.tab = id; this.error = null; })));
  }
  render() {
    const t = theme(), s = this.state;
    this.done = s ? progress(s, shared("canopy.config")) : {};
    // The frame is grey: any other color could be a worktree's.
    return v_flex().id("canopy-setup").track_focus(this.handle).size_full().p(16).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } }) // a key that is stopped here is not typed either
      .child(v_flex().w_full().max_h_full().overflow_hidden().rounded(12).border_2().border_color(t.dim).bg(t.popover).shadow_lg()
        .child(h_flex().flex_none().h(48).px(18).gap(10).items_center().bg(t.chrome)
          .child(icon("settings", 16, t.muted)).child(div().flex_none().text_size(14).font_semibold().child("Settings")).child(div().flex_1()).child(this.tabs(t)))
        .child(div().id("setup-body").min_h(0).flex_shrink_1().overflow_y_scrollbar().child(v_flex().p(18).gap(20)
          .children(this.tab === "look" ? lookTab(this, t) : this.tab === "notices" ? noticesTab(this, t) : [this.repos(s, t), this.agent(s, t), this.hosts(s, t), this.tickets(s, t)])))
        .child(h_flex().flex_none().px(18).py(12).gap(12).items_center().bg(t.chrome)
          .child(div().flex_1().min_w(0).text_size(11.5).line_height("16px").text_color(this.error ? t.blocked : t.dim).child(this.error ?? (this.tab === "connect" ? "Sign-ins happen in a terminal window. BranchCanopy never sees your passwords." : "Changes show and save right away.")))
          .child(press(h_flex().id("setup-done").flex_none().h(30).px(16).items_center().rounded(8).bg(t.solid).text_color(t.solid_foreground).text_size(12.5).font_medium().hover(s => s.opacity(0.85)).child("Done"), () => this.close()))));
  }
}
