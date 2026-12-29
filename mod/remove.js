// The dialog behind a card's ×: shows what would go with the worktree before anything does. Nothing on the code host changes.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, props } from "herdr";
import { button } from "./button.js";
import { agentName, asideOf, busy, colorOf, drafts, hold, hostName, job, startJob, worktrees } from "./data.js";
import { backdrop, sheet } from "./dialog.js";
import { ask, madeIn, progress } from "./jobs.js";
import { looking, wrong } from "./notice.js";
import { heading, item } from "./row.js";
import { SPACE } from "./sizes.js";
import { theme } from "./theme.js";
import { check } from "./toggle.js";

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

  close() { if (!busy()) closeOverlay(props().overlay); }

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

  /** What removing does, as rows under "Goes away" and "Stays". */
  plan(s, t) {
    if (this.stuck) return [item("git-branch", t.dim, s.branch ? "Nothing to remove" : "It has commits that are on no branch",
      s.branch ? `This is the repository's main checkout, and it is on ${s.default} already.` : "Give them a branch first, or they would be lost.", t)];
    const { path } = props(), { files, commits, main } = s, drop = s.droppable;
    const open = madeIn(path), chats = agents().filter(a => open.some(x => x.id === a.space)), active = chats.some(a => a.status === "working");
    const names = files.slice(0, 3).map(f => f.slice(3).split("/").pop()).join(", ") + (files.length > 3 ? ` and ${files.length - 3} more` : "");
    const goes = [], stays = [];
    if (main) goes.push(item("git-branch", t.accent, `The checkout switches to ${s.default}`, "It is the repository's main checkout, which Git can't remove. Its card no longer holds this branch.", t));
    else goes.push(item("folder", t.negative, "The worktree's folder", "With ignored files, such as .env and node_modules", t));
    if (open.length) goes.push(item("terminal", active ? t.warning : main ? t.accent : t.negative, open.length === 1 ? "Its chats and terminals" : `Its chats and terminals, in ${open.length} spaces`,
      active ? `${agentName()} is working in there right now` : `Closes ${open.map(x => x.name).join(", ")}`, t));
    if (files.length && !main) goes.push(item("file-text", t.negative, many(files.length, "uncommitted file"), names, t));
    const unsaved = Object.keys(drafts()).filter(f => f.startsWith(`${path}/`));
    if (unsaved.length && !main) goes.push(item("file-text", t.negative, `Unsaved edits in ${many(unsaved.length, "file")}`, unsaved.slice(0, 3).map(f => f.split("/").pop()).join(", "), t));
    if (commits && !s.branch) goes.push(item("git-compare", t.negative, `${many(commits, "commit")} on no branch`, null, t));
    if (files.length && main) stays.push(item("file-text", t.positive, many(files.length, "uncommitted file"), `${names}. Kept in a git stash: git stash pop brings them back.`, t));
    if (commits && s.branch) stays.push(item("git-compare", t.positive, `The local branch, with ${many(commits, "commit")} not on ${hostName(props().repo)}`, null, t));
    else if (s.branch && !s.asked) stays.push(item("git-compare", t.positive, "The local branch", `Couldn't ask ${hostName(props().repo)} whether it has all the commits`, t));
    stays.push(item("check", t.positive, `Everything on ${hostName(props().repo)}`, "The branch there and any pull request", t));
    return [
      v_flex().flex_none().gap(10).child(heading(main ? "What happens" : "Goes away", main ? t.accent : t.negative)).children(goes),
      div().flex_none().h(1).bg(t.input),
      v_flex().flex_none().gap(10).child(heading("Stays", t.positive)).children(stays),
      ...(drop ? [check("remove-branch", this.drop, "Delete the local branch too", `All its commits are on ${hostName(props().repo)}`, t.accent, t, () => { this.drop = !this.drop; })] : []),
      ...(this.lost ? [check("remove-discard", this.discard, files.length ? `Discard ${many(files.length, "uncommitted file")}` : "Discard these commits", "There is no other copy, and this can't be undone", t.negative, t, () => { this.discard = !this.discard; })] : []),
    ];
  }

  render() {
    const t = theme(), { path = "" } = props() ?? {}, s = this.state, w = worktrees().find(w => w.path === path), name = s?.branch ?? w?.branch ?? path.split("/").pop(), main = s?.main ?? w?.main;
    if (w) this.color = colorOf(w); // its card is gone before the dialog is
    const color = this.color ?? t.dim, ready = this.ready;
    return backdrop(this, "canopy-remove", t).child(sheet(this, {
      id: "remove", mark: "git-branch", title: main ? "Done with" : "Remove", w: { branch: name }, color, tip: busy() ? null : "Close, and keep it",
      rows: v_flex().gap(SPACE.button)
        .when(busy(), el => el.child(progress(t)))
        .when(!busy() && !s && !this.error, el => el.child(looking("Looking for work that isn't saved anywhere else…", t, color)))
        .when(!busy() && Boolean(s), el => el.children(this.plan(s, t)))
        .when(!busy() && Boolean(this.error), el => el.child(wrong(this.error ?? "", t))),
      foot: busy() ? null : h_flex()
        .when(Boolean(w) && !asideOf(w), el => el.child(button("remove-aside", "Put on hold", "hold", t, () => { this.close(); hold(w); }, { tip: "Out of the header, into the list of worktrees on hold. Nothing is removed." })))
        .child(div().flex_1())
        .child(button("remove-cancel", this.stuck ? "Close" : "Keep it", "quiet", t, () => this.close()))
        .when(!this.stuck, el => el.child(button("remove-go", main ? `Switch to ${s?.default ?? "main"}` : "Remove worktree", main ? "main" : "destroy", t, (_e, cx) => this.go(cx), { on: ready }))),
    }, t));
  }
}
