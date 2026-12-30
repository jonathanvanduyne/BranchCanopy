// Your open tickets in + New Worktree, to pick one instead of pasting its link. A ticket that has a worktree already isn't offered.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { button } from "./button.js";
import { chip } from "./chip.js";
import { INK } from "./colors.js";
import { agentName, icon, press, ticketName, trackerName, worktrees } from "./data.js";
import { ask } from "./jobs.js";
import { looking, nothing, wrong } from "./notice.js";
import { ROUND, SPACE, TEXT } from "./sizes.js";

export class Mine {
  constructor() {
    this.found = null; // { tickets, ask }, as worktree.py's `mine` prints them
    this.error = null;
    this.asked = 0;
  }
  /** Looks them up. Where only Claude can read them that costs usage: then nothing is looked up unless you `insist`. */
  load(repo, cx, insist = false) {
    const id = ++this.asked;
    this.found = this.error = null;
    this.insisted = insist;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const found = await ask("mine", repo, ...(insist ? ["claude"] : []));
        if (id === this.asked) this.found = found;
      } catch (e) {
        if (id === this.asked) this.error = String(e.message ?? e);
      }
      cx.notify();
    });
  }
  /** Those without a worktree. */
  get open() {
    const taken = new Set(worktrees().flatMap(w => w.tickets ?? []));
    return (this.found?.tickets ?? []).filter(k => !taken.has(k.key));
  }

  /** `picked`: the key of the one that is filled in. `pick(ticket, cx)`: what a click does, `again(insist, cx)`: looks them up. */
  view({ picked, pick, again }, t) {
    const open = this.open;
    return v_flex()
      .flex_none()
      .gap(SPACE.tight)
      .child(
        div()
          .text_size(TEXT.small)
          .font_medium()
          .text_color(t.muted)
          .child(`Assigned to you${open.length ? `, ${open.length} without a worktree` : ""}`),
      )
      .child(
        v_flex()
          .id("new-mine")
          .h(152)
          .p(SPACE.tight)
          .rounded(ROUND.control)
          .border_1()
          .border_color(t.input)
          .overflow_y_scroll()
          .children(open.length ? open.map(k => this.row(k, k.key === picked, pick, t)) : [this.empty(again, t)]),
      );
  }
  row(k, on, pick, t) {
    return press(
      h_flex()
        .id(`mine-${k.key}`)
        .flex_none()
        .h(28)
        .px(SPACE.normal)
        .gap(SPACE.normal)
        .items_center()
        .rounded(ROUND.item)
        .bg(on ? t.selected : t.popover)
        .hover(s => s.bg(t.hover))
        .tooltip(k.title),
      (_e, cx) => pick(k, cx),
    )
      .child(icon(on ? "circle-check" : "file-text", 13, on ? t.positive : INK.ticket))
      .child(div().flex_none().text_size(TEXT.body).font_semibold().text_color(t.muted).child(ticketName(k.key)))
      .child(div().flex_1().min_w(0).truncate().text_size(TEXT.control).text_color(t.foreground).child(k.title))
      .child(chip(k.status, t.dim, t));
  }
  /** What there is instead of a list. */
  empty(again, t) {
    const inside = this.error
      ? [wrong(this.error, t), button("mine-again", "Try again", "quiet", t, (_e, cx) => again(this.insisted, cx))]
      : !this.found
        ? [looking(this.insisted ? `${agentName()} is asking ${trackerName()}…` : `Asking ${trackerName()}…`, t)]
        : this.found.ask
          ? [
              nothing(`${agentName()} can look up your tickets. That takes a moment and uses some of its usage.`, t),
              button("mine-ask", "Show my tickets", "quiet", t, (_e, cx) => again(true, cx)),
            ]
          : [
              nothing(
                this.found.tickets.length ? "All your open tickets have a worktree already." : `No open tickets are assigned to you in ${trackerName()}.`,
                t,
              ),
            ];
    return v_flex().p(SPACE.normal).gap(SPACE.normal).items_start().children(inside);
  }
}
