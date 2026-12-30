// What a new worktree starts from, in + New Worktree: the default branch, or another one, for a release or for work that builds on work.
import { div } from "gpui-kit";
import { InputState, Popover, h_flex, v_flex } from "gpui-base";
import { icon, press, worktrees } from "./data.js";
import { field } from "./field.js";
import { ask } from "./jobs.js";
import { looking, nothing, wrong } from "./notice.js";
import { HEIGHT, ROUND, SPACE, TEXT } from "./sizes.js";

const WIDTH = 420;

export class Based {
  constructor() {
    this.found = null; // { default, branches: [{ name, local }] }, as worktree.py's `bases` prints them
    this.error = null;
    this.chosen = null; // null: the default branch
    this.open = false;
    this.search = InputState.new({ placeholder: "Find a branch" });
    this.search.on("change", (_e, cx) => cx.notify());
  }
  load(repo, cx) {
    this.repo = repo;
    this.found = this.error = this.chosen = null;
    cx.spawn(async cx => {
      try {
        const found = await ask("bases", repo);
        if (repo === this.repo) this.found = found;
      } catch (e) {
        if (repo === this.repo) this.error = String(e.message ?? e);
      }
      cx.notify();
    });
  }
  get name() {
    return this.chosen ?? this.found?.default ?? "the default branch";
  }
  /** What fits what you typed: the default branch, then those of your worktrees, then the ones that changed last. */
  get list() {
    const { default: home, branches = [] } = this.found ?? {},
      here = new Set(worktrees().flatMap(w => (w.repo === this.repo && w.branch ? [w.branch] : []))),
      wanted = this.search.value().trim().toLowerCase(),
      rank = b => (b.name === home ? 0 : here.has(b.name) ? 1 : 2);
    return branches
      .filter(b => b.name.toLowerCase().includes(wanted))
      .map(b => ({ ...b, note: b.name === home ? "Default" : b.local ? "Only on this computer" : here.has(b.name) ? "Your worktree" : null }))
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 50);
  }

  row(b, t) {
    return press(
      h_flex()
        .id(`base-${b.name}`)
        .flex_none()
        .h(28)
        .px(SPACE.normal)
        .gap(SPACE.normal)
        .items_center()
        .rounded(ROUND.item)
        .hover(s => s.bg(t.hover)),
      () => {
        this.chosen = b.name === this.found.default ? null : b.name;
        this.open = false;
        this.search.set_value("");
      },
    )
      .child(div().flex_1().min_w(0).truncate().text_size(TEXT.control).text_color(t.foreground).child(b.name))
      .when(Boolean(b.note), el => el.child(div().flex_none().text_size(TEXT.small).text_color(t.muted).child(b.note)))
      .when(b.name === this.name, el => el.child(icon("check", 13, t.accent)));
  }
  view(t) {
    const list = this.list;
    return Popover.new("new-base")
      .anchor("bottom_right")
      .open(this.open)
      .on_open_change((open, cx) => {
        this.open = open;
        cx.notify();
      })
      .trigger(
        h_flex()
          .id("new-base-open")
          .w_full()
          .h(HEIGHT.field)
          .px(SPACE.roomy)
          .gap(SPACE.normal)
          .items_center()
          .rounded(ROUND.control)
          .bg(t.background)
          .border_1()
          .border_color(this.open ? t.accent : t.outline)
          .text_size(TEXT.control)
          .cursor_pointer()
          .hover(s => s.border_color(t.dim))
          .child(icon("git-branch", 13, t.positive))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(this.name))
          .child(icon("chevron-down", 12, t.dim)),
      )
      .content(
        v_flex()
          .w(WIDTH)
          .p(SPACE.close)
          .gap(SPACE.close)
          .rounded(ROUND.control)
          .bg(t.popover)
          .border_1()
          .border_color(t.border)
          .shadow_lg()
          .child(field("new-base-search", this.search, true, t))
          .child(
            v_flex()
              .id("new-base-list")
              .h(200)
              .gap(1)
              .overflow_y_scroll()
              .children(
                this.error
                  ? [wrong(this.error, t)]
                  : !this.found
                    ? [looking("Reading the branches…", t)]
                    : list.length
                      ? list.map(b => this.row(b, t))
                      : [nothing("No branch has that in its name", t)],
              ),
          ),
      );
  }
}
