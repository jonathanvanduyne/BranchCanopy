// The frame that the dialogs about one worktree share: its color around them, its name on top, a body that scrolls, and a row of buttons.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { TINT } from "./colors.js";
import { closeX, icon } from "./data.js";

/** The whole dialog window. It stops Escape only: a key that is stopped is not typed into a field either. `self` is its part of the window: it has a `handle` for the keyboard, a `menu` that Escape closes first, and close(). */
export function backdrop(self, id, t) {
  return v_flex().id(id).track_focus(self.handle).size_full().p(16).justify_center().text_size(13).text_color(t.foreground)
    .on_key_down((e, cx) => { if (e.key === "escape") { if (self.menu) self.menu = false; else self.close(); cx.notify(); cx.stop_propagation(); } });
}
export const gone = (text, t) => div().p(16).rounded(12).bg(t.popover).text_color(t.dim).child(text);

/** The dialog in it. `rows` are what its body holds, `foot` its buttons, if it has any. */
export function sheet(self, { id, mark, title, w, color, tip = "Close", rows, foot }, t) {
  return v_flex().w_full().max_h_full().overflow_hidden().rounded(12).border_2().border_color(color).bg(t.popover).shadow_lg()
    .child(h_flex().flex_none().h(48).pl(16).pr(10).gap(10).items_center().bg(color + TINT.wash).border_b(1).border_color(color + TINT.strong)
      .child(icon(mark, 15, color)).child(div().flex_none().text_size(14).font_semibold().child(title))
      .child(h_flex().min_w(0).flex_shrink_1().h(24).px(9).items_center().rounded(6).overflow_hidden().bg(color + TINT.medium).child(div().min_w(0).truncate().text_size(13).font_semibold().child(w.branch ?? "detached HEAD")))
      .child(div().flex_1())
      .child(closeX(`${id}-close`, 26, tip, t, () => self.close())))
    .child(div().id(`${id}-body`).min_h(0).flex_shrink_1().overflow_y_scroll().child(rows.p(16)))
    .when(Boolean(foot), el => el.child(foot?.flex_none().px(16).py(12).gap(8).border_t(1).border_color(t.input).bg(t.chrome)));
}

/** What went wrong, in red. */
export const wrong = (text, t) => div().max_h(54).overflow_hidden().px(10).py(8).rounded(8).bg(t.blocked + TINT.soft).text_size(12).text_color(t.blocked).child(text);
