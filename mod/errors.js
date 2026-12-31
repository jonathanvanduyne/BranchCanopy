// The Errors tab in Updates: everything that went wrong, in any worktree, until you clear it. Each error can be copied, handed to the
// worktree's chat, or cleared. `report` in data.js puts them here.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

import { button, closeX } from "./button.js";
import { TINT } from "./colors.js";
import { agentOf, ago, colorOf, current, forgetErrors, icon, lookAgain, mono, openSetup, press, worktrees } from "./data.js";
import { kept } from "./kept.js";
import { errorPrompt, errorText, gist, trouble } from "./mistakes.js";
import { ROUND, TEXT } from "./sizes.js";
import { askAgent } from "./work.js";

export const mistakes = () => kept.errors.get() ?? [];
/** How many there are, with the one that is going on now: the code host can't be read. */
export const howMany = () => mistakes().length + (kept.remote.get()?.error ? 1 : 0);

export class Errors {
  constructor() {
    this.done = new Map();
    this.open = new Set();
  } // error id -> "copied", "busy" or "sent"; the ones shown in full

  /** What a button just did, shown on it for a moment. */
  mark(e, what, cx) {
    this.done.set(e.id, what);
    cx.timer.after(2500, cx => {
      if (this.done.get(e.id) === what) {
        this.done.delete(e.id);
        cx.notify();
      }
    });
    cx.notify();
  }
  /** Hands an error to the chat of its worktree, or of the one you are in when that is gone. */
  send(e, cx) {
    const w = worktrees().find(x => x.path === e.path) ?? current();
    if (!w || this.done.get(e.id) === "busy") return;
    this.done.set(e.id, "busy");
    cx.spawn(async cx => {
      if (await askAgent(w, errorPrompt(e))) this.mark(e, "sent", cx);
      else {
        this.done.delete(e.id);
        cx.notify();
      }
    });
  }

  /** One of the small buttons at a row's end. */
  tool(id, mark, color, tip, t, fn) {
    return press(
      h_flex()
        .id(id)
        .flex_none()
        .size(20)
        .items_center()
        .justify_center()
        .rounded(ROUND.chip)
        .hover(s => s.bg(color + TINT.medium))
        .tooltip(tip),
      (e, cx) => {
        cx.stop_propagation();
        fn(e, cx);
      },
    ).child(mark === "spinner" ? icon(mark, 12, color).spin(900) : icon(mark, 12, color));
  }

  /** Two lines: what failed and where, then the one line that says why. A click opens the whole text. */
  row(e, t) {
    const state = this.done.get(e.id),
      at = worktrees().find(w => w.path === e.path),
      open = this.open.has(e.id),
      why = gist(e.text),
      ai = agentOf();
    const toggle = () => {
      if (open) this.open.delete(e.id);
      else this.open.add(e.id);
    };
    return v_flex()
      .id(`error-${e.id}`)
      .mx(6)
      .rounded(ROUND.item)
      .when(open, el => el.bg(t.hover))
      .child(
        press(
          h_flex()
            .id(`error-head-${e.id}`)
            .px(8)
            .py(5)
            .gap(8)
            .items_start()
            .rounded(ROUND.item)
            .hover(s => s.bg(t.hover))
            .tooltip(open ? "Fold it again" : "Show the whole error"),
          toggle,
        )
          .child(
            h_flex()
              .h(18)
              .items_center()
              .child(icon("mods/canopy/alert.svg", 13, t.negative)),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .child(
                h_flex()
                  .h(18)
                  .gap(6)
                  .items_center()
                  .text_size(TEXT.body)
                  .child(div().flex_shrink_1().min_w(0).truncate().font_semibold().child(e.title))
                  .when(e.times > 1, el => el.child(div().flex_none().text_size(TEXT.note).text_color(t.negative).child(`${e.times}×`)))
                  .when(Boolean(e.branch), el =>
                    el.child(
                      div()
                        .flex_shrink_1()
                        .min_w(0)
                        .truncate()
                        .text_size(TEXT.note)
                        .text_color(at ? colorOf(at) : t.dim)
                        .child(e.branch),
                    ),
                  ),
              )
              .when(Boolean(why) && !open, el => el.child(div().truncate().text_size(TEXT.note).text_color(t.dim).child(why))),
          )
          .child(
            h_flex()
              .flex_none()
              .h(18)
              .gap(2)
              .items_center()
              .child(div().pr(4).text_size(TEXT.note).text_color(t.dim).child(ago(e.at)))
              .child(
                state === "sent"
                  ? this.tool(`error-ask-${e.id}`, "check", t.positive, `Sent to ${ai.name}`, t, () => {})
                  : this.tool(`error-ask-${e.id}`, state === "busy" ? "spinner" : ai.icon, ai.color, `Ask ${ai.name} about it`, t, (_e, cx) =>
                      this.send(e, cx),
                    ),
              )
              .child(
                state === "copied"
                  ? this.tool(`error-copy-${e.id}`, "check", t.positive, "Copied", t, () => {})
                  : this.tool(`error-copy-${e.id}`, "mods/canopy/copy.svg", t.dim, "Copy", t, (_e, cx) => {
                      cx.write_to_clipboard(errorText(e));
                      this.mark(e, "copied", cx);
                    }),
              )
              .child(closeX(`error-clear-${e.id}`, 20, "Clear", t, () => forgetErrors(e.id))),
          ),
      )
      .when(open, el =>
        el.child(
          div()
            .id(`error-text-${e.id}`)
            .ml(29)
            .mr(8)
            .mb(8)
            .max_h(200)
            .overflow_y_scroll()
            .font_family(mono())
            .text_size(TEXT.badge)
            .line_height("15px")
            .text_color(t.muted)
            .child(e.text || "It gave no reason."),
        ),
      );
  }

  /** The tab's rows. */
  list(t) {
    const all = mistakes(),
      now = kept.remote.get()?.error;
    const look = now
      ? [
          h_flex()
            .id("errors-remote")
            .mx(6)
            .px(8)
            .py(5)
            .gap(8)
            .items_center()
            .child(icon("mods/canopy/alert.svg", 13, t.negative))
            .child(
              v_flex()
                .flex_1()
                .min_w(0)
                .child(div().text_size(TEXT.body).font_semibold().child("Couldn't refresh"))
                .child(div().text_size(TEXT.note).text_color(t.dim).child(gist(now))),
            )
            .child(
              trouble(now)?.fix === "sign-in"
                ? button("errors-sign-in", "Sign in", "quiet", t, () => openSetup("host"), { size: "compact" })
                : button("errors-again", "Look again", "quiet", t, () => lookAgain(), { size: "compact" }),
            ),
        ]
      : [];
    if (!all.length && look.length) return look;
    if (!all.length)
      return [
        h_flex()
          .h(40)
          .px(14)
          .gap(8)
          .items_center()
          .text_size(TEXT.control)
          .text_color(t.positive)
          .child(icon("circle-check", 15, t.positive))
          .child("No errors"),
      ];
    return [
      ...look,
      h_flex()
        .flex_none()
        .h(24)
        .pl(14)
        .pr(8)
        .items_center()
        .text_size(TEXT.note)
        .text_color(t.dim)
        .child(div().flex_1().child("From every worktree, newest first"))
        .child(
          press(
            h_flex()
              .id("errors-clear")
              .h(20)
              .px(6)
              .items_center()
              .rounded(ROUND.chip)
              .hover(s => s.bg(t.negative + TINT.strong).text_color(t.negative))
              .tooltip("Empty this list"),
            () => forgetErrors(),
          ).child("Clear all"),
        ),
      ...all.map(e => this.row(e, t)),
    ];
  }
}
