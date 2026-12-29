// The dialog behind a card's ×: shows what would go with the worktree before anything does. Nothing on the code host changes.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, props, theme } from "herdr";
import { TINT } from "./colors.js";
import { agentName, asideOf, busy, colorOf, drafts, hostName, icon, job, press, setAside, startJob, worktrees } from "./data.js";
import { ask, madeIn, progress } from "./jobs.js";

const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export class Remove {
  init(_props, cx) {
    this.state = null; this.error = null; this.job = null;
    this.discard = false; this.drop = true;
    this.handle = cx.focus_handle();
    if (checking()) return;
    this.handle.focus();
    this.look(cx);
    cx.timer.every(150, cx => this.follow(cx));
  }

  look(cx) {
    this.state = null; this.discard = false;
    cx.spawn(async cx => {
      try { this.state = await ask("inspect", props().repo, props().path); } catch (e) { this.error = String(e.message ?? e); }
      cx.notify();
    });
  }

  follow(cx) {
    if (!this.job) return;
    const now = job();
    if (now?.id !== this.job) { this.job = null; this.close(); }
    else if (now.state === "failed") { this.job = null; this.error = now.error; this.look(cx); cx.notify(); }
  }

  close() { closeOverlay(props().overlay); }

  /** Work that would exist nowhere anymore. */
  get lost() { const s = this.state; return Boolean(s && !s.main && (s.files.length || (!s.branch && s.commits))); }
  get stuck() { const s = this.state; return Boolean(s?.main && (s.branch === s.default || (!s.branch && s.commits))); }
  get ready() { return Boolean(this.state && !busy() && !this.stuck && (!this.lost || this.discard)); }

  go(cx) {
    if (!this.ready) return;
    const s = this.state, { repo, path } = props();
    this.error = null;
    this.job = startJob({ kind: "remove", repo, path, name: s.branch ?? path.split("/").pop(), main: s.main, to: s.default, seen: s.seen, discard: this.discard, drop: this.drop && s.droppable });
    cx.notify();
  }

  /** One thing that goes or stays: its icon in a tile, what it is, and a line about it. */
  item(mark, color, title, about, t) {
    return h_flex().flex_none().gap(10).items_start()
      .child(h_flex().flex_none().w(28).h(28).items_center().justify_center().rounded(7).bg(color + TINT.soft).child(icon(mark, 14, color)))
      .child(v_flex().flex_1().min_w(0).gap(1).child(div().text_size(12.5).line_height("17px").font_medium().text_color(t.foreground).child(title))
        .when(Boolean(about), el => el.child(div().text_size(11.5).line_height("16px").text_color(t.dim).child(about))));
  }
  heading(words, color) { return div().flex_none().text_size(11).font_semibold().text_color(color).child(words); }

  /** A choice, as a row that can be pressed anywhere. */
  check(id, on, title, about, color, t, fn) {
    return press(h_flex().id(id).flex_none().px(10).py(8).gap(10).items_center().rounded(8).border_1().border_color(on ? color + TINT.heavy : t.input).bg(on ? color + TINT.wash : t.background).hover(s => s.border_color(color)), fn)
      .child(h_flex().flex_none().w(16).h(16).items_center().justify_center().rounded(4).border_1().border_color(on ? color : t.dim).when(on, el => el.bg(color).child(icon("check", 11, t.chrome))))
      .child(v_flex().flex_1().min_w(0).gap(1).child(div().text_size(12.5).font_medium().text_color(t.foreground).child(title)).child(div().text_size(11.5).line_height("16px").text_color(t.dim).child(about)));
  }

  /** What removing does, as rows under "Goes away" and "Stays". */
  plan(s, t) {
    if (this.stuck) return [this.item("git-branch", t.dim, s.branch ? "Nothing to remove" : "It has commits that are on no branch",
      s.branch ? `This is the repository's main checkout, and it is on ${s.default} already.` : "Give them a branch first, or they would be lost.", t)];
    const { path } = props(), { files, commits, main } = s, drop = s.droppable;
    const open = madeIn(path), chats = agents().filter(a => open.some(x => x.id === a.space)), active = chats.some(a => a.status === "working");
    const names = files.slice(0, 3).map(f => f.slice(3).split("/").pop()).join(", ") + (files.length > 3 ? ` and ${files.length - 3} more` : "");
    const goes = [], stays = [];
    if (main) goes.push(this.item("git-branch", t.solid, `The checkout switches to ${s.default}`, "It is the repository's main checkout, which Git can't remove. Its card no longer holds this branch.", t));
    else goes.push(this.item("folder", t.blocked, "The worktree's folder", "With ignored files, such as .env and node_modules", t));
    if (open.length) goes.push(this.item("terminal", active ? t.working : main ? t.solid : t.blocked, open.length === 1 ? "Its chats and terminals" : `Its chats and terminals, in ${open.length} spaces`,
      active ? `${agentName()} is working in there right now` : `Closes ${open.map(x => x.name).join(", ")}`, t));
    if (files.length && !main) goes.push(this.item("file-text", t.blocked, many(files.length, "uncommitted file"), names, t));
    const unsaved = Object.keys(drafts()).filter(f => f.startsWith(`${path}/`));
    if (unsaved.length && !main) goes.push(this.item("file-text", t.blocked, `Unsaved edits in ${many(unsaved.length, "file")}`, unsaved.slice(0, 3).map(f => f.split("/").pop()).join(", "), t));
    if (commits && !s.branch) goes.push(this.item("git-compare", t.blocked, `${many(commits, "commit")} on no branch`, null, t));
    if (files.length && main) stays.push(this.item("file-text", t.done, many(files.length, "uncommitted file"), `${names}. Kept in a git stash: git stash pop brings them back.`, t));
    if (commits && s.branch) stays.push(this.item("git-compare", t.done, `The local branch, with ${many(commits, "commit")} not on ${hostName(props().repo)}`, null, t));
    else if (s.branch && !s.asked) stays.push(this.item("git-compare", t.done, "The local branch", `Couldn't ask ${hostName(props().repo)} whether it has all the commits`, t));
    stays.push(this.item("check", t.done, `Everything on ${hostName(props().repo)}`, "The branch there and any pull request", t));
    return [
      v_flex().flex_none().gap(10).child(this.heading(main ? "What happens" : "Goes away", main ? t.accent : t.blocked)).children(goes),
      div().flex_none().h(1).bg(t.input),
      v_flex().flex_none().gap(10).child(this.heading("Stays", t.done)).children(stays),
      ...(drop ? [this.check("remove-branch", this.drop, "Delete the local branch too", `All its commits are on ${hostName(props().repo)}`, t.accent, t, () => { this.drop = !this.drop; })] : []),
      ...(this.lost ? [this.check("remove-discard", this.discard, files.length ? `Discard ${many(files.length, "uncommitted file")}` : "Discard these commits", "There is no other copy, and this can't be undone", t.blocked, t, () => { this.discard = !this.discard; })] : []),
    ];
  }

  render() {
    const t = theme(), { path = "" } = props() ?? {}, s = this.state, w = worktrees().find(w => w.path === path), name = s?.branch ?? w?.branch ?? path.split("/").pop(), main = s?.main ?? w?.main;
    if (w) this.color = colorOf(w); // its card is gone before the dialog is
    const color = this.color ?? t.dim, ready = this.ready;
    const button = (id, text, bg, fg, line, fn, over = s => s.opacity(0.85)) => press(h_flex().id(id).flex_none().h(30).px(14).items_center().rounded(8).text_size(12.5).font_medium().bg(bg).text_color(fg).border_1().border_color(line).hover(over).child(text), fn);
    // Herdr's frame is off (removeWorktree in data.js): this one is as tall as what it says, with the worktree's color around it.
    return v_flex().id("canopy-remove").track_focus(this.handle).size_full().p(16).justify_center().text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (!busy() && e.key === "escape") this.close(); cx.stop_propagation(); })
      .child(v_flex().w_full().max_h_full().overflow_hidden().rounded(12).border_2().border_color(color).bg(t.popover).shadow_lg()
        .child(h_flex().flex_none().h(48).px(16).gap(10).items_center().bg(color + TINT.wash).border_b(1).border_color(color + TINT.strong)
          .child(div().flex_none().text_size(14).font_semibold().child(main ? "Done with" : "Remove"))
          .child(h_flex().min_w(0).flex_shrink_1().h(24).px(9).gap(7).items_center().rounded(6).overflow_hidden().bg(color + TINT.medium).child(div().flex_none().w(9).h(9).rounded(5).bg(color))
            .child(div().min_w(0).flex_shrink_1().truncate().text_size(13).font_semibold().child(name))))
        .child(div().id("remove-body").min_h(0).flex_shrink_1().overflow_y_scroll().child(v_flex().p(16).gap(14)
          .when(busy(), el => el.child(progress(t)))
          .when(!busy() && !s && !this.error, el => el.child(h_flex().gap(8).items_center().text_size(12.5).text_color(t.dim).child(icon("spinner", 14, color).spin(900)).child("Looking for work that isn't saved anywhere else…")))
          .when(!busy() && Boolean(s), el => el.children(this.plan(s, t)))
          .when(!busy() && Boolean(this.error), el => el.child(div().flex_none().max_h(54).overflow_hidden().px(10).py(8).rounded(8).bg(t.blocked + TINT.soft).text_size(12).text_color(t.blocked).child(this.error)))))
        .when(!busy(), el => el.child(h_flex().flex_none().px(16).py(12).gap(8).justify_end().border_t(1).border_color(t.input).bg(t.chrome)
          .when(Boolean(w) && !asideOf(w), el => el.child(button("remove-aside", "Put on hold", t.chrome, t.muted, t.input, () => { setAside(w, true); this.close(); }).tooltip("Out of the header, into the list of worktrees on hold. Nothing is removed.")).child(div().flex_1()))
          .child(button("remove-cancel", this.stuck ? "Close" : "Keep it", t.raised, t.foreground, t.input, () => this.close(), this.stuck ? s => s.bg(t.blocked + TINT.strong).text_color(t.blocked) : undefined))
          .when(!this.stuck, el => el.child(button("remove-go", main ? `Switch to ${s?.default ?? "main"}` : "Remove worktree",
            !ready ? t.chrome : main ? t.solid : t.blocked, !ready ? t.dim : main ? t.solid_foreground : t.chrome, !ready ? t.input : main ? t.solid : t.blocked, (_e, cx) => this.go(cx)))))));
  }
}
