// The setup dialog: repositories, AI tool, code host and tickets, each with its own sign-in. The sign-ins run in a terminal window (setup.py),
// so nothing secret passes through here; this only shows what is done.
import { div } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, notify, pickFolder, props, readTextFile, setShared, shared, theme } from "herdr";
import { INK, TINT } from "./colors.js";
import { AGENTS, CONFIG, HOSTS, argv, closeX, icon, press, programName, tool, tracker } from "./data.js";

const TRACKERS = [["jira", "Jira"], ["github", "GitHub Issues"], ["azure", "Azure DevOps"], ["none", "None"]];

export class Setup {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.state = null; this.error = null; this.busy = null; this.changes = 0; this.queue = [];
    this.site = InputState.new({ placeholder: "yourcompany.atlassian.net", value: "" });
    this.project = InputState.new({ placeholder: "dev.azure.com/organization/project", value: "" });
    this.other = InputState.new({ placeholder: "The command that starts it", value: "" });
    for (const [field, flag, save] of [[this.site, "siting", cx => this.saveSite(cx)], [this.project, "placing", cx => this.saveProject(cx)], [this.other, "naming", cx => this.saveOther(cx)]]) {
      field.on("focus", (_e, cx) => { this[flag] = true; cx.notify(); });
      field.on("blur", (_e, cx) => { this[flag] = false; save(cx); cx.notify(); });
      field.on("submit", (_e, cx) => save(cx));
    }
    if (checking()) return;
    this.handle.focus();
    this.custom = !AGENTS[programName(argv()[0])];
    if (this.custom) this.other.set_value(argv().join(" "));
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
      try { const state = await this.tool("state"); if (before === this.changes) this.state = state; await this.reread(); }
      catch (e) { if (!this.error) this.error = String(e.message ?? e); }
      finally { this.looking = false; cx.notify(); }
    });
  }
  /** The other islands read the settings from here. */
  async reread() {
    const text = await readTextFile(CONFIG());
    if (text === null || text === this.text) return;
    this.text = text;
    setShared("canopy.config", JSON.parse(text));
  }

  /** Changes a setting, or opens a sign-in. `busy` names what it waits for. One at a time: what is asked meanwhile comes after it. */
  act(cx, busy, mode, ...args) {
    const step = [busy, mode, ...args], same = other => other.join("\0") === step.join("\0");
    if (!this.busy) { this.error = null; return this.work(cx, step); }
    if (mode === "set") this.queue = this.queue.filter(q => !(q[1] === "set" && q[2] === args[0])); // only its last value counts
    if (!same(this.running) && !this.queue.some(same)) this.queue.push(step);
  }
  work(cx, step) {
    const [busy, mode, ...args] = step;
    this.busy = busy; this.running = step; this.changes++;
    cx.notify();
    cx.spawn(async cx => {
      try {
        this.state = await this.tool(mode, ...args);
        await this.reread();
        if (mode === "open") notify({ title: "Continue in the terminal window", body: "BranchCanopy notices by itself when you are signed in.", timeout: 8000 });
      } catch (e) { this.error = String(e.message ?? e); }
      finally {
        const next = this.queue.shift();
        this.busy = null;
        if (next) this.work(cx, next);
        else if (this.closing && !this.error) this.close();
        else this.closing = false;
        cx.notify();
      }
    });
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
  saveSite(cx) {
    const text = this.site.value().trim(), was = (shared("canopy.config")?.jira?.site ?? "").replace(/^https:\/\//, "");
    if (text.replace(/^https:\/\//, "").replace(/\/$/, "") !== was) this.act(cx, "site", "set", "jira.site", JSON.stringify(text));
  }
  saveProject(cx) {
    const text = this.project.value().trim();
    if (text !== (shared("canopy.config")?.azure?.project ?? "")) this.act(cx, "project", "set", "azure.project", JSON.stringify(text));
  }
  saveOther(cx) {
    const text = this.other.value().trim();
    if (this.custom && text && text !== argv().join(" ")) this.act(cx, "agent", "set", "agent", JSON.stringify(text));
  }

  // --- the pieces ---

  /** One step: a tick once it's done, its name, and what belongs to it. */
  step(n, done, title, t, ...inside) {
    return h_flex().flex_none().items_start().gap(12)
      .child(done ? h_flex().flex_none().w(22).h(22).items_center().justify_center().rounded(11).bg(t.done + TINT.soft).child(icon("check", 13, t.done))
        : h_flex().flex_none().w(22).h(22).items_center().justify_center().rounded(11).bg(INK.setup + TINT.soft).text_size(12).font_semibold().text_color(INK.setup).child(String(n)))
      .child(v_flex().flex_1().min_w(0).gap(8).child(h_flex().h(22).items_center().font_semibold().child(title)).children(inside.filter(Boolean)));
  }
  pick(id, words, mark, color, on, t, fn) {
    return press(h_flex().id(`pick-${id}`).flex_none().h(30).px(11).gap(7).items_center().rounded(8).border_1().text_size(12.5).border_color(on ? color : t.input).bg(on ? color + TINT.soft : t.background)
      .text_color(on ? t.foreground : t.muted).hover(s => s.border_color(color)).when(Boolean(mark), el => el.child(icon(mark, 14, on ? color : t.dim))).child(words), fn);
  }
  /** What is signed in, and the one button that is needed when it isn't. */
  line(id, good, words, action, t, what) {
    return h_flex().id(id).min_h(30).gap(8).items_center().text_size(12.5)
      .child(good === undefined ? icon("spinner", 13, t.dim).spin(900) : icon(good ? "circle-check" : "clock", 14, good ? t.done : t.working))
      .child(div().flex_1().min_w(0).line_height("17px").text_color(good ? t.foreground : t.muted).child(words))
      .when(Boolean(action), el => el.child(press(h_flex().id(`${id}-go`).flex_none().h(28).px(12).gap(6).items_center().rounded(7).bg(good === false ? t.solid : t.raised).text_color(good === false ? t.solid_foreground : t.foreground).text_size(12).font_medium().hover(s => s.opacity(0.85))
        .child(action).child(icon("mods/canopy/external.svg", 11, good === false ? t.solid_foreground : t.dim)), (_e, cx) => this.act(cx, what, "open", what))));
  }
  signIn(id, name, tool, t) {
    if (!tool) return this.line(id, undefined, "Checking…", null, t);
    if (!tool.installed) return this.line(id, false, `${name} isn't installed yet`, "Install", t, id);
    if (tool.signed === null) return this.line(id, true, `${name} is installed. It asks you to sign in when it first starts.`, "Sign in now", t, id);
    return tool.signed ? this.line(id, true, `Signed in to ${name}`, null, t) : this.line(id, false, `Not signed in to ${name}`, "Sign in", t, id);
  }
  field(id, focused, state, t) {
    return div().id(id).flex_none().h(32).px(10).rounded(8).bg(t.background).border_1().border_color(focused ? t.accent : t.input).text_size(12.5).text_color(t.foreground).cursor_text().child(Input.new(state).h_full());
  }

  /** The repositories of a folder that holds several, each with a tick. */
  several(t) {
    const { folder, repos, off, all } = this.found, n = repos.length - off.size;
    const button = (id, words, on, fn) => press(h_flex().id(id).flex_none().h(30).px(12).items_center().rounded(8).bg(on ? t.solid : t.raised).text_color(on ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().hover(s => s.opacity(0.85)).child(words), fn);
    return v_flex().gap(8).p(10).rounded(8).border_1().border_color(INK.setup + TINT.line)
      .child(div().text_size(12.5).child(`${repos.length} repositories in ${folder}`))
      .child(v_flex().gap(2).children(repos.map(r => {
        const on = !off.has(r.path);
        return press(h_flex().id(`found-${r.path}`).h(28).px(6).gap(8).items_center().rounded(6).text_size(12.5).hover(s => s.bg(t.raised))
          .child(h_flex().flex_none().w(16).h(16).items_center().justify_center().rounded(4).border_1().border_color(on ? INK.setup : t.dim).bg(on ? INK.setup : t.background).when(on, el => el.child(icon("check", 11, t.background))))
          .child(div().flex_none().max_w(300).truncate().font_medium().text_color(on ? t.foreground : t.muted).child(r.name))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(r.host ? `${HOSTS[r.host]}  ${r.slug}` : "Not on GitHub or Azure DevOps")), (_e, cx) => { if (on) off.add(r.path); else off.delete(r.path); cx.notify(); });
      })))
      .when(!all, el => el.child(div().text_size(11.5).line_height("16px").text_color(t.working).child("That folder is too big to look through all of it. Choose a smaller one if a repository is missing.")))
      .child(h_flex().gap(8).child(button("found-add", n ? `Add ${n}` : "Tick at least one", n > 0, (_e, cx) => this.addFound(cx))).child(button("found-cancel", "Cancel", false, (_e, cx) => { this.found = null; cx.notify(); })));
  }

  repos(s, t) {
    const list = s?.repos ?? [];
    return this.step(1, list.length > 0 && !list.some(r => r.error), "Repositories", t,
      list.length > 0 && v_flex().gap(4).children(list.map(r => h_flex().id(`repo-${r.path}`).h(32).pl(10).pr(4).gap(8).items_center().rounded(8).bg(t.background).text_size(12.5)
        .child(icon("folder", 14, r.error ? t.blocked : INK.setup)).child(div().flex_none().font_medium().child(r.name))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(r.error ? t.blocked : t.dim).child(r.error ?? (r.host ? `${HOSTS[r.host]}  ${r.slug}` : "Its remote isn't on GitHub or Azure DevOps, so no pull requests show")))
        .child(closeX(`drop-${r.path}`, 22, "Take it off the list. Nothing on disk changes.", t,
          (_e, cx) => this.act(cx, "repos", "drop", r.path))))),
      this.found ? this.several(t) : h_flex().gap(10).items_center().child(press(h_flex().id("repo-add").flex_none().h(30).px(12).gap(7).items_center().rounded(8).bg(list.length || !s ? t.raised : t.solid).text_color(list.length || !s ? t.foreground : t.solid_foreground).text_size(12.5).font_medium().hover(s => s.opacity(0.85))
        .child(icon(this.busy === "repos" || this.finding ? "spinner" : "folder-plus", 14, list.length || !s ? t.foreground : t.solid_foreground)).child(list.length ? "Add another" : "Choose a folder"), (_e, cx) => this.choose(cx)))
        .when(s && !list.length, el => el.child(div().flex_1().min_w(0).text_size(12).text_color(t.dim).child("A repository, or a workspace that holds several"))));
  }

  agent(s, t) {
    const now = this.custom ? null : programName(argv()[0]), a = AGENTS[now], tool = s?.agents?.[now];
    return this.step(2, this.custom ? Boolean(this.other.value().trim()) : Boolean(tool?.installed && tool.signed !== false), "AI tool", t,
      h_flex().flex_wrap().gap(6).children(Object.entries(AGENTS).map(([id, x]) => this.pick(id, x.title, x.icon, x.color, now === id, t, (_e, cx) => { this.custom = false; this.act(cx, "agent", "set", "agent", JSON.stringify(id)); })))
        .child(this.pick("other", "Other", "terminal", INK.setup, this.custom, t, (_e, cx) => { this.custom = true; this.other.focus(); cx.notify(); })),
      this.custom ? this.field("agent-other", this.naming, this.other, t) : a && this.signIn(now, a.title, tool, t),
      now === "gemini" && div().text_size(11.5).line_height("16px").text_color(t.dim).child("With a free Google account, Google has replaced Gemini CLI by Antigravity CLI. Choose Other and type its command."));
  }

  hosts(s, t) {
    const on = new Set((s?.repos ?? []).map(r => r.host)), orgs = Object.entries(s?.azure ?? {}), lines = [];
    if (on.has("github")) lines.push([Boolean(s.github?.signed), this.signIn("github", "GitHub", s.github, t)]);
    for (const [org, ok] of orgs) lines.push([ok, this.line(`azure-${org}`, ok, ok ? `Signed in to Azure DevOps (${org})` : `Not signed in to Azure DevOps (${org})`, ok ? null : "Sign in", t, "azure")]);
    return this.step(3, lines.length > 0 && lines.every(([ok]) => ok), "Code host", t,
      ...(lines.length ? lines.map(([, el]) => el) : [div().text_size(12.5).text_color(t.dim).child(s?.repos?.length ? "None of your repositories is on GitHub or Azure DevOps" : "Found by itself once a repository is added: GitHub or Azure DevOps")]));
  }

  /** An organization that step 3 already asks you to sign in to isn't asked for again. */
  tickets(s, t) {
    const set = shared("canopy.config") ?? {}, chosen = Boolean(set.tickets || set.jira?.site), kind = chosen ? tracker() : null, jira = kind === "jira", azure = kind === "azure", items = Object.entries(s?.boards ?? {}), site = Boolean(s?.site), read = s?.jira_token || s?.by_agent;
    const done = !chosen ? false : kind === "none" ? true : jira ? Boolean(site && read) : azure ? items.length > 0 && !s.unplaced.length && items.every(([, ok]) => ok === true) : Boolean(s?.github?.signed);
    return this.step(4, done, "Tickets", t,
      h_flex().flex_wrap().gap(6).children(TRACKERS.map(([id, words]) => this.pick(id, words, null, INK.ticket, kind === id, t, (_e, cx) => this.act(cx, "tickets", "set", "tickets", JSON.stringify(id))))),
      jira && this.field("jira-site", this.siting, this.site, t),
      jira && (s?.jira_token ? this.line("jira", true, `A Jira token is saved in ${s.store}`, null, t)
        : s?.by_agent ? this.line("jira", true, "Claude reads your tickets if you have added its Atlassian connector. A token of your own is faster and uses no Claude time.", "Add a token", t, "jira")
        : this.line("jira", s ? false : undefined, "Jira needs an API token to show your tickets", "Sign in", t, "jira")),
      kind === "github" && this.signIn("github", "GitHub", s?.github, t),
      azure && this.field("azure-project", this.placing, this.project, t),
      azure && div().text_size(11.5).line_height("16px").text_color(s?.unplaced?.length ? t.working : t.dim).child(s?.unplaced?.length ? `Which project are the work items of ${s.unplaced.join(", ")} in? Paste its address above.` : "Only needed if your work items aren't in the repository's own project"),
      ...(azure ? items.filter(([org, ok]) => ok || s.azure?.[org] !== false).map(([org, ok]) => this.line(`boards-${org}`, ok === true, ok === true ? `Work items of ${org} can be read` : ok ? `Your token for ${org} can't read work items. Make one that can.` : `Not signed in to Azure DevOps (${org})`, ok === true ? null : "Sign in", t, "azure")) : []),
      chosen && kind !== "none" && div().text_size(11.5).line_height("16px").text_color(t.dim).child(jira ? "A ticket is found by its key in the branch name, like ABC-123-fix-login." : `${azure ? "A work item" : "An issue"} is found by its number in the branch name, like 123-fix-login.`));
  }

  render() {
    const t = theme(), s = this.state;
    return v_flex().id("canopy-setup").track_focus(this.handle).size_full().p(16).justify_center().text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") this.close(); cx.stop_propagation(); })
      .child(v_flex().w_full().max_h_full().overflow_hidden().rounded(12).border_2().border_color(INK.setup).bg(t.popover).shadow_lg()
        .child(h_flex().flex_none().h(48).px(18).gap(10).items_center().bg(INK.setup + TINT.wash)
          .child(icon("settings", 16, INK.setup)).child(div().flex_none().text_size(14).font_semibold().child("Set up BranchCanopy")).child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child("Many branches under one roof")))
        .child(div().id("setup-body").min_h(0).flex_shrink_1().overflow_y_scroll().child(v_flex().p(18).gap(20)
          .child(this.repos(s, t)).child(this.agent(s, t)).child(this.hosts(s, t)).child(this.tickets(s, t))))
        .child(h_flex().flex_none().px(18).py(12).gap(12).items_center().bg(t.chrome)
          .child(div().flex_1().min_w(0).text_size(11.5).line_height("16px").text_color(this.error ? t.blocked : t.dim).child(this.error ?? "Sign-ins happen in a terminal window. BranchCanopy never sees your passwords."))
          .child(press(h_flex().id("setup-done").flex_none().h(30).px(16).items_center().rounded(8).bg(t.solid).text_color(t.solid_foreground).text_size(12.5).font_medium().hover(s => s.opacity(0.85)).child("Done"), () => this.close()))));
  }
}
