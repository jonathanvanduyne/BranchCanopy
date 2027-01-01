// The frame that dialogs share: a color around them, their name on top, a body that scrolls, and a row of buttons.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeX } from "./button.js";
import { repoNote } from "./chip.js";
import { TINT } from "./colors.js";
import { icon, nameOf, repoOf } from "./data.js";
import { before, behind } from "./keys.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT } from "./sizes.js";

/** The whole dialog window. It stops Escape only: a key that is stopped is not typed into a field either. `self` is its part of the window: it has a `handle`
 * for the keyboard, a `menu` that Escape closes first, and close(). */
export function backdrop(self, id, t) {
  return v_flex()
    .id(id)
    .when(!self.ends, el => el.track_focus(self.handle))
    .size_full()
    .p(SPACE.page)
    .justify_center()
    .text_size(TEXT.lead)
    .text_color(t.foreground)
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        if (self.menu) self.menu = false;
        else self.close();
        cx.notify();
        cx.stop_propagation();
      }
    })
    .when(Boolean(self.ends), el => el.children(before(self)));
}
const body = (id, bar) => {
  const el = div().id(`${id}-body`).min_h(0).flex_shrink_1();
  return bar ? el.overflow_y_scrollbar() : el.overflow_y_scroll();
};
export const gone = (text, t) => div().p(SPACE.page).rounded(ROUND.dialog).bg(t.popover).text_color(t.dim).child(text);

/** The dialog in it. `rows` are what its body holds, `foot` its buttons, if it has any. About a worktree, it has that one's color and its name: give `w`.
 * `count`: how many there are, in a dialog that is a list.
 *  `fill`, `line` and `edge` are for a color that has its own, like On hold; `dashed` is for work that isn't yours; `flush` leaves the space around the rows
 * to them. `beside`: what stands at the right of the name. `bar`: a scroll bar
 *  that shows, for a dialog that is long. `tip`: of the ×, or null for a dialog without one. */
export function sheet(
  self,
  {
    id,
    mark,
    title,
    w = null,
    count = null,
    color,
    fill = color + TINT.wash,
    line = color + TINT.strong,
    edge = color,
    dashed = false,
    flush = false,
    bar = false,
    beside = null,
    tip = "Close",
    rows,
    foot,
  },
  t,
) {
  return v_flex()
    .w_full()
    .max_h_full()
    .overflow_hidden()
    .rounded(ROUND.dialog)
    .border_2()
    .border_color(edge)
    .when(dashed, el => el.border_dashed())
    .bg(t.popover)
    .shadow_lg()
    .child(
      h_flex()
        .flex_none()
        .h(HEIGHT.header)
        .pl(SPACE.page)
        .pr(SPACE.roomy)
        .gap(SPACE.roomy)
        .items_center()
        .bg(fill)
        .border_b(1)
        .border_color(line)
        .child(icon(mark, ICON.normal, color))
        .child(div().flex_none().text_size(TEXT.title).font_semibold().child(title))
        .when(Boolean(w), el =>
          el.child(
            h_flex()
              .min_w(0)
              .flex_shrink_1()
              .h(HEIGHT.small)
              .px(SPACE.normal)
              .items_center()
              .rounded(ROUND.item)
              .overflow_hidden()
              .bg(color + TINT.medium)
              .child(
                div()
                  .min_w(0)
                  .truncate()
                  .text_size(TEXT.lead)
                  .font_semibold()
                  .child(w ? nameOf(w) : ""),
              ),
          ),
        )
        .children(repoNote(w && !w.main ? repoOf(w) : null, t))
        .when(count !== null, el => el.child(div().flex_none().text_color(t.muted).child(String(count))))
        .child(div().flex_1())
        .children(beside ? [beside] : [])
        .when(Boolean(tip), el => el.child(closeX(`${id}-close`, 26, tip ?? "", t, () => self.close()))),
    )
    .child(body(id, bar).child(flush ? rows : rows.p(SPACE.page)))
    .when(Boolean(foot), el => el.child(foot?.flex_none().px(SPACE.page).py(SPACE.wide).gap(SPACE.normal).border_t(1).border_color(t.input).bg(t.chrome)))
    .when(Boolean(self.ends), el => el.child(behind(self)));
}
