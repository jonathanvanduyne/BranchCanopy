// The cards that don't fit in the header, behind the button "+4" at the end of its row. They drop out from under it, like a card's menu.
// By mouse, or with the arrows and Enter, or by the number of a row.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props } from "herdr";
import { chip, dot, repoNote } from "./chip.js";
import { INK } from "./colors.js";
import {
  EYE,
  agentName,
  colorOf,
  endedOf,
  goTo,
  headerHeight,
  icon,
  newWorktree,
  openOn,
  ownerOf,
  prOf,
  press,
  prs,
  repoOf,
  rowOf,
  sinceOf,
  spaceOf,
  titleOf,
  turnOf,
  worktrees,
  zoomed,
} from "./data.js";
import { endOf, newOf } from "./order.js";
import { legible } from "./palette.js";
import { ROUND, SPACE, TEXT } from "./sizes.js";
import { theme } from "./theme.js";
import { many } from "./words.js";

const WIDTH = 380,
  MOST = 10; // rows before it scrolls

/** What a hidden card is called here: a worktree by its path, a pull request that has none by its page. */
export const nameFor = card => card.path ?? card.url;

export class More {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.at = -1;
    if (!checking()) this.handle.focus();
  }
  close() {
    closeOverlay(props().overlay);
  }
  /** One of them may be gone by now, or have been checked out. */
  get rows() {
    const all = worktrees();
    return (props()?.names ?? []).map(n => ({ w: all.find(w => w.path === n), pr: prs().find(p => p.url === n) })).filter(r => r.w || r.pr);
  }
  pick(r) {
    if (!r) return;
    this.close();
    if (r.w) goTo(r.w);
    else newWorktree(r.pr.repo, r.pr.branch);
  }
  key(e, cx) {
    const rows = this.rows,
      step = { down: 1, up: -1 }[e.key];
    if (e.key === "escape") this.close();
    else if (step && rows.length) this.at = (this.at + step + (this.at < 0 && step < 0 ? 1 : 0) + rows.length) % rows.length;
    else if (e.key === "enter") this.pick(rows[this.at]);
    else if (/^[1-9]$/.test(e.key)) this.pick(rows[Number(e.key) - 1]);
    else return;
    cx.notify();
    cx.stop_propagation();
  }

  /** What there is to know about it, the most pressing thing first: [words, color]. */
  about({ w, pr }, t) {
    const status = w && spaceOf(w)?.status,
      has = openOn(w ? prOf(w) : pr, w?.tickets ?? [], t);
    return [
      status === "blocked" && [`${agentName()} is asking you something`, t.negative],
      has.count > 0 && [has.words, has.color],
      status === "working" && [`${agentName()} is working`, t.muted],
      w?.dirty > 0 && [many(w.dirty, "uncommitted file"), t.warning],
      pr && !w && ["Yours, without a worktree", t.muted],
      w && endedOf(w) && [endOf(endedOf(w))[1], t.muted],
      w && sinceOf(w) && [newOf(sinceOf(w))[1], t.accent],
      w && ownerOf(w) && [`By ${ownerOf(w)}`, INK.review],
    ].filter(Boolean);
  }
  row(r, i, among, t) {
    const { w, pr } = r,
      color = w ? colorOf(w) : t.dim,
      on = this.at === i,
      ground = on ? t.selected : t.popover,
      about = this.about(r, t);
    return press(
      h_flex()
        .id(`more-${i}`)
        .flex_none()
        .h(rowOf(46))
        .px(SPACE.roomy)
        .gap(SPACE.roomy)
        .items_center()
        .rounded(ROUND.control)
        .bg(ground)
        .hover(s => s.bg(t.hover)),
      () => this.pick(r),
    )
      .child(!w ? icon("plus", 12, color) : ownerOf(w) ? icon(EYE, 13, color) : dot(color))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(1)
          .child(
            h_flex()
              .gap(SPACE.normal)
              .items_center()
              .child(
                div()
                  .min_w(0)
                  .truncate()
                  .text_size(TEXT.control)
                  .font_semibold()
                  .text_color(legible(w ? color : t.muted, t, null, { ground }))
                  .child(w ? titleOf(w) : pr.branch),
              )
              .children(repoNote(among && !w?.main ? repoOf(w ?? pr) : null, t, ground)),
          )
          .child(
            h_flex()
              .gap(SPACE.normal)
              .overflow_hidden()
              .text_size(TEXT.small)
              .children(
                (about.length ? about.slice(0, 2) : [["Nothing to do", t.dim]]).map(([words, c]) =>
                  div()
                    .flex_none()
                    .text_color(legible(c, t, null, { ground }))
                    .child(words),
                ),
              ),
          ),
      )
      .when(Boolean(w && turnOf(w)), el => el.child(chip("Your turn", t.positive, t, ground)));
  }

  render() {
    const t = theme(),
      rows = this.rows,
      among = new Set(rows.map(r => (r.w ?? r.pr).repo)).size > 1, // of several repositories: then each has its name
      left = Math.max(8, Math.min(props()?.x ?? 8, (this.wide ?? 1e6) - WIDTH - 8)),
      away = id =>
        div()
          .id(id)
          .absolute()
          .inset_0()
          .on_click(() => this.close());
    return div()
      .id("canopy-more")
      .relative()
      .size_full()
      .track_focus(this.handle)
      .text_color(t.foreground)
      .on_size_change((size, cx) => {
        this.wide = zoomed(size).w;
        cx.notify();
      })
      .on_key_down((e, cx) => this.key(e, cx))
      .child(away("more-away"))
      .child(
        v_flex()
          .id("more-sheet")
          .absolute()
          .left(left)
          .top(headerHeight() - 1)
          .w(WIDTH)
          .h(Math.min(rows.length, MOST) * (rowOf(46) + 2) + 2 * SPACE.normal + 4)
          .p(SPACE.normal)
          .gap(2)
          .overflow_y_scroll()
          .rounded_b(ROUND.dialog)
          .border_2()
          .border_color(t.input)
          .bg(t.popover)
          .shadow_lg()
          .children(rows.map((r, i) => this.row(r, i, among, t))),
      );
  }
}
