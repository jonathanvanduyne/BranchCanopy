// The dialog behind a card's ×: shows what would go with the worktree before anything does. Nothing on the code host changes.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, props } from "herdr";
import { button, option } from "./button.js";
import { agentName, asideOf, busy, colorOf, drafts, hold, hostName, job, stackOf, startJob, worktrees } from "./data.js";
import { backdrop, sheet } from "./dialog.js";
import { holdKeys } from "./keys.js";
import { ask, madeIn, progress } from "./jobs.js";
import { looking, wrong } from "./notice.js";
import { decision, heading, item } from "./row.js";
import { SPACE } from "./sizes.js";
import { UNCLEAN, plain } from "./stack.js";
import { theme } from "./theme.js";
import { check } from "./toggle.js";
import { many } from "./words.js";

export class Remove {
  init(_props, cx) {
    this.state = null;
    this.error = null;
    this.job = null;
    this.discard = false;
    this.unclean = null; // whether to go on without the cleanup command: null until that failed
    this.drop = null; // whether the local branch goes too: null until you decide
    holdKeys(this, cx);
    if (checking()) return;
    this.look(cx);
    cx.timer.every(150, cx => this.follow(cx));
  }

  look(cx) {
    this.state = null;
    this.discard = false;
    cx.spawn(async cx => {
      try {
        this.state = await ask("inspect", props().repo, props().path);
      } catch (e) {
        this.error = String(e.message ?? e);
      }
      cx.notify();
    });
  }

  follow(cx) {
    if (!this.job) return;
    const now = job();
    if (now?.id !== this.job) {
      this.job = null;
      this.close();
    } else if (now.state === "failed") {
      this.job = null;
      this.error = now.error;
      if (now.error?.startsWith(UNCLEAN)) this.unclean = false;
      this.look(cx);
      cx.notify();
    }
  }

  close() {
    if (!busy()) closeOverlay(props().overlay);
  }

  /** Work that would exist nowhere anymore. */
  get lost() {
    const s = this.state;
    return Boolean(s && !s.main && (s.files.length || (!s.branch && s.commits)));
  }
  get stuck() {
    const s = this.state;
    return Boolean(s?.main && (s.branch === s.default || (!s.branch && s.commits)));
  }
  /** What still waits for your answer, or null. Only a branch whose commits are all on the remote can go. */
  get open() {
    const s = this.state;
    return s?.droppable && this.drop === null ? "First decide about the local branch" : this.lost && !this.discard ? "First tick what may be discarded" : null;
  }
  get ready() {
    return Boolean(this.state && !busy() && !this.stuck && !this.open);
  }

  go(cx) {
    if (!this.ready) return;
    const s = this.state,
      { repo, path } = props();
    this.error = null;
    this.job = startJob({
      kind: "remove",
      repo,
      path,
      name: s.branch ?? path.split("/").pop(),
      main: s.main,
      to: s.default,
      seen: s.seen,
      discard: this.discard,
      unclean: this.unclean === true,
      drop: this.drop === true && s.droppable,
    });
    cx.notify();
  }

  /** The local branch, where it can go or stay: a row with both to pick from, which stays with it when a pick moves it to the other section. */
  branch(t) {
    const pick = (id, words, value, color) =>
        option(`branch-${id}`, words, this.drop === value, color, t, (_e, cx) => {
          this.drop = value;
          cx.notify();
        }),
      color = this.drop === null ? t.warning : this.drop ? t.negative : t.positive;
    return decision(
      "git-compare",
      color,
      "The local branch",
      `All its commits are on ${hostName(props().repo)}`,
      [pick("delete", "Delete the branch", true, t.negative), pick("keep", "Keep the branch", false, t.positive)],
      t,
    );
  }

  /** What removing does, as rows under "Goes away" and "Stays", with what you have to answer first between them. */
  plan(s, t) {
    if (this.stuck)
      return [
        item(
          "git-branch",
          t.dim,
          s.branch ? "Nothing to remove" : "It has commits that are on no branch",
          s.branch ? `This is the repository's main checkout, and it is on ${s.default} already.` : "Give them a branch first, or they would be lost.",
          t,
        ),
      ];
    const { path } = props(),
      { files, commits, main } = s;
    const open = madeIn(path),
      chats = agents().filter(a => open.some(x => x.id === a.space)),
      active = chats.some(a => a.status === "working");
    const names =
      files
        .slice(0, 3)
        .map(f => f.slice(3).split("/").pop())
        .join(", ") + (files.length > 3 ? ` and ${files.length - 3} more` : "");
    const first = [], // to do before it
      goes = [],
      stays = [];
    if (s.using?.length && !main)
      first.push(
        item(
          "terminal",
          t.warning,
          `${s.using.length > 1 ? "Other programs are" : "Another program is"} still in this folder`,
          `${s.using.slice(0, 4).join(", ")}${s.using.length > 4 ? ` and ${s.using.length - 4} more` : ""}. ${s.using.length > 1 ? "They would be" : "It would be"} left in a folder that is gone.`,
          t,
        ),
      );
    if (main)
      goes.push(
        item(
          "git-branch",
          t.accent,
          `The checkout switches to ${s.default}`,
          "It is the repository's main checkout, which Git can't remove. Its card no longer holds this branch.",
          t,
        ),
      );
    else goes.push(item("folder", t.negative, "The worktree's folder", "With ignored files, such as .env and node_modules", t));
    if (open.length)
      goes.push(
        item(
          "terminal",
          active ? t.warning : main ? t.accent : t.negative,
          open.length === 1 ? "Its chats and terminals" : `Its chats and terminals, in ${open.length} spaces`,
          active ? `${agentName()} is working in there right now` : `Closes ${open.map(x => x.name).join(", ")}`,
          t,
        ),
      );
    const cleanup = !main && stackOf({ path })?.cleanup;
    if (cleanup && !this.unclean) goes.push(item("server", t.negative, "Its app's data", `Runs ${plain(cleanup, stackOf({ path }))}`, t));
    if (files.length && !main) goes.push(item("file-text", t.negative, many(files.length, "uncommitted file"), names, t));
    const unsaved = Object.keys(drafts()).filter(f => f.startsWith(`${path}/`));
    if (unsaved.length && !main)
      goes.push(
        item(
          "file-text",
          t.negative,
          `Unsaved edits in ${many(unsaved.length, "file")}`,
          unsaved
            .slice(0, 3)
            .map(f => f.split("/").pop())
            .join(", "),
          t,
        ),
      );
    if (commits && !s.branch) goes.push(item("git-compare", t.negative, `${many(commits, "commit")} on no branch`, null, t));
    if (files.length && main)
      stays.push(item("file-text", t.positive, many(files.length, "uncommitted file"), `${names}. Kept in a git stash: git stash pop brings them back.`, t));
    if (commits && s.branch)
      stays.push(item("git-compare", t.positive, `The local branch, with ${many(commits, "commit")} not on ${hostName(props().repo)}`, null, t));
    else if (s.branch && !s.asked)
      stays.push(item("git-compare", t.positive, "The local branch", `Couldn't ask ${hostName(props().repo)} whether it has all the commits`, t));
    if (s.droppable && this.drop !== null) (this.drop ? goes : stays).push(this.branch(t));
    stays.push(item("check", t.positive, `Everything on ${hostName(props().repo)}`, "The branch there and any pull request", t));
    const decide = [
      ...(this.unclean !== null
        ? [
            check(
              "remove-unclean",
              this.unclean,
              "Remove it without cleaning up",
              "The cleanup command failed. What it would have deleted stays, and is yours to find",
              t.warning,
              t,
              () => {
                this.unclean = !this.unclean;
              },
            ),
          ]
        : []),
      ...(s.droppable && this.drop === null ? [this.branch(t)] : []),
      ...(this.lost
        ? [
            check(
              "remove-discard",
              this.discard,
              files.length ? `Discard ${many(files.length, "uncommitted file")}` : "Discard these commits",
              "There is no other copy, and this can't be undone",
              t.negative,
              t,
              () => {
                this.discard = !this.discard;
              },
            ),
          ]
        : []),
    ];
    const line = () => div().flex_none().h(1).bg(t.input),
      part = (name, color, rows) => v_flex().flex_none().gap(SPACE.roomy).child(heading(name, color)).children(rows);
    return [
      ...(first.length ? [part("Close first", t.warning, first), line()] : []),
      part(main ? "What happens" : "Goes away", main ? t.accent : t.negative, goes),
      line(),
      ...(decide.length ? [part("Decide", t.warning, decide), line()] : []),
      part("Stays", t.positive, stays),
    ];
  }

  render() {
    const t = theme(),
      { path = "" } = props() ?? {},
      s = this.state,
      w = worktrees().find(w => w.path === path),
      name = s?.branch ?? w?.branch ?? path.split("/").pop(),
      main = s?.main ?? w?.main;
    if (w) this.color = colorOf(w); // its card is gone before the dialog is
    const color = this.color ?? t.dim,
      ready = this.ready;
    return backdrop(this, "canopy-remove", t).child(
      sheet(
        this,
        {
          id: "remove",
          mark: "git-branch",
          title: main ? "Done with" : "Remove",
          w: { branch: name, path, repo: props()?.repo },
          color,
          tip: busy() ? null : "Close, and keep it",
          rows: v_flex()
            .gap(SPACE.button)
            .when(busy(), el => el.child(progress(t)))
            .when(!busy() && !s && !this.error, el => el.child(looking("Looking for work that isn't saved anywhere else…", t, color)))
            .when(!busy() && Boolean(s), el => el.children(this.plan(s, t)))
            .when(!busy() && Boolean(this.error), el => el.child(wrong(this.error ?? "", t))),
          foot: busy()
            ? null
            : h_flex()
                .when(Boolean(w) && !asideOf(w), el =>
                  el.child(
                    button(
                      "remove-aside",
                      "Put on hold",
                      "hold",
                      t,
                      () => {
                        this.close();
                        hold(w);
                      },
                      { tip: "Out of the header, into the list of worktrees on hold. Nothing is removed." },
                    ),
                  ),
                )
                .child(div().flex_1())
                .child(button("remove-cancel", this.stuck ? "Close" : "Keep it", "quiet", t, () => this.close()))
                .when(!this.stuck, el =>
                  el.child(
                    button("remove-go", main ? `Switch to ${s?.default ?? "main"}` : "Remove worktree", main ? "main" : "destroy", t, (_e, cx) => this.go(cx), {
                      on: ready,
                      tip: this.open,
                    }),
                  ),
                ),
        },
        t,
      ),
    );
  }
}
