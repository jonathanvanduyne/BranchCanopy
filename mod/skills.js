// The skills and commands that a worktree's chat can run: find one, read what it does, run it.
import { div } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props, theme } from "herdr";
import { TINT } from "./colors.js";
import { agentName, argv, button, colorOf, icon, openFile, press, programName, tool, worktrees } from "./data.js";
import { backdrop, gone, sheet, wrong } from "./dialog.js";
import { askAgent } from "./work.js";

const GROUPS = [["repo", "This repository"], ["own", "Yours, in every repository"], ["other", "In this repository, for other AI tools"], ["more", "Plugins and built in"]];
const HOME = { claude: ".claude/skills", gemini: ".gemini/skills" }; // where a new one goes. Any other tool: the folder they share

export class Skills {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.rows = null; this.more = []; this.error = null; this.shown = null; this.query = ""; this.typing = null;
    this.search = this.field("search", "Find a skill by name or by what it does");
    this.search.on("change", (_e, cx) => { this.query = this.search.value().trim().toLowerCase(); this.shown = null; cx.notify(); });
    this.search.on("submit", (_e, cx) => { const first = this.matches()[0]; if (first) this.show(first, cx); });
    if (checking()) return;
    this.search.focus();
    const path = props().path;
    cx.spawn(async cx => {
      try { this.rows = await tool("skills.py", ["list", path], 30000, { config: true, data: false }); } catch (e) { this.rows = []; this.error = String(e.message ?? e); }
      cx.notify();
    });
    // Takes a moment longer, and the list is of use without it.
    cx.spawn(async cx => {
      try { this.more = await tool("skills.py", ["more"], 30000, { config: true, data: false }); } catch (e) { console.warn(`skills: ${e.message ?? e}`); }
      cx.notify();
    });
  }
  field(name, placeholder) {
    const field = InputState.new({ placeholder });
    field.on("focus", (_e, cx) => { this.typing = name; cx.notify(); });
    field.on("blur", (_e, cx) => { if (this.typing === name) this.typing = null; cx.notify(); });
    return field;
  }
  close() { closeOverlay(props().overlay); }

  /** What fits the search, in the order it is shown. Every word has to be in the name or the description. */
  matches() {
    const names = new Set((this.rows ?? []).map(s => s.name)), words = this.query.split(/\s+/);
    const all = [...(this.rows ?? []), ...this.more.filter(s => !names.has(s.name))]; // Claude Code names those from the folders too
    return all.filter(s => { const text = `${s.name} ${s.about}`.toLowerCase(); return words.every(word => text.includes(word)); });
  }
  /** Opens a skill to read it, ready to run, or folds it away. */
  show(s, cx) {
    if (this.shown?.say === s.say) { this.shown = null; return; }
    this.shown = s;
    this.extra?.release();
    this.extra = this.field("extra", s.hint ? `Add details, if you like: ${s.hint}` : "Add details, if you like");
    this.extra.on("submit", () => this.run());
    this.extra.focus();
    cx.notify();
  }
  run() {
    const w = worktrees().find(w => w.path === props().path), more = this.extra.value().trim();
    if (!w || !this.shown) return;
    askAgent(w, more ? `${this.shown.say} ${more}` : this.shown.say); // it tells you itself when that fails
    this.close();
  }

  box(id, state, t, name) {
    return div().id(id).flex_1().min_w(0).h(32).px(10).rounded(8).bg(t.background).border_1().border_color(this.typing === name ? t.accent : t.input).text_size(12.5).text_color(t.foreground).cursor_text().child(Input.new(state).h_full());
  }
  detail(s, w, t) {
    return v_flex().pl(32).pr(10).pb(10).gap(10)
      .child(div().text_size(12.5).line_height("18px").text_color(t.muted).child(s.about || "It doesn't say what it does."))
      .child(h_flex().gap(8).child(this.box("skill-extra", this.extra, t, "extra")).child(button("skill-run", "Run in the chat", t.accent, t.background, t.accent, () => this.run())))
      .when(Boolean(s.file), el => el.child(s.origin === "own" ? div().truncate().text_size(11.5).text_color(t.dim).child(s.file)
        : press(h_flex().id("skill-file").gap(6).items_center().text_size(11.5).text_color(t.dim).hover(x => x.text_color(t.foreground)).tooltip("Open it").child(icon("file-text", 12, t.dim)).child(div().min_w(0).truncate().child(s.file)),
          () => { openFile(w.path, s.file); this.close(); })));
  }
  row(s, i, w, t) {
    const open = this.shown?.say === s.say;
    const head = h_flex().id(`skill-${s.say}`).px(10).py(7).gap(10).items_center().rounded(8).child(icon(open ? "chevron-down" : "chevron-right", 12, t.dim))
      .child(v_flex().flex_1().min_w(0).gap(1).child(div().truncate().text_size(13).font_medium().child(s.name))
        .when(!open && Boolean(s.about), el => el.child(div().truncate().text_size(11.5).text_color(t.dim).child(s.about))));
    return v_flex().when(i > 0, el => el.border_t(1).border_color(t.input)).when(open, el => el.bg(t.raised)).child(press(head.hover(x => x.bg(t.hover)), (_e, cx) => this.show(s, cx))).when(open, el => el.child(this.detail(s, w, t)));
  }
  list(w, t) {
    if (!this.rows) return [div().text_color(t.dim).child("Looking…")];
    const found = this.matches();
    if (!found.length) return [div().text_size(12.5).line_height("19px").text_color(t.muted).child(this.query ? "No skill like that."
      : `No skills yet. A skill is a folder with a SKILL.md that tells ${agentName()} how to do something. Put one in ${HOME[programName(argv()[0])] ?? ".agents/skills"} to have it here for everyone who works on this repository.`)];
    return GROUPS.map(([origin, title]) => [title, found.filter(s => s.origin === origin)]).filter(([, some]) => some.length).map(([title, some]) => v_flex().gap(6)
      .child(h_flex().gap(8).items_center().text_size(12).child(div().font_semibold().child(title)).child(div().text_color(t.dim).child(String(some.length))))
      .child(v_flex().rounded(8).overflow_hidden().bg(t.background).border_1().border_color(t.input).children(some.map((s, i) => this.row(s, i, w, t)))));
  }

  render() {
    const t = theme(), w = worktrees().find(w => w.path === props()?.path), root = backdrop(this, "canopy-skills", t);
    if (!w) return root.child(gone("This worktree is gone.", t));
    return root.child(sheet(this, {
      id: "skills", mark: "mods/canopy/skills.svg", title: "Skills", w, color: colorOf(w),
      rows: v_flex().gap(14).child(h_flex().child(this.box("skills-search", this.search, t, "search"))).children(this.list(w, t)).when(Boolean(this.error), el => el.child(wrong(this.error, t))),
    }, t));
  }
}
