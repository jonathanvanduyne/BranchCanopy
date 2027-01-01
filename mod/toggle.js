// What is on or off. A switch counts at once, a tick counts when you press the dialog's button.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { TINT } from "./colors.js";
import { icon, moves, press } from "./data.js";
import { reach } from "./keys.js";
import { ICON, ROUND, SPACE, TEXT, circle } from "./sizes.js";

/** The switch itself. What it is about stands left of it, and the whole row can be pressed. */
export const toggle = (on, t) =>
  div()
    .relative()
    .flex_none()
    .w(34)
    .h(20)
    .rounded(circle(20))
    .bg(on ? t.accent : t.input)
    .border_1()
    .border_color(on ? t.accent : t.outline)
    .child(
      div()
        .absolute()
        .top(1)
        .left(on ? 15 : 1)
        .w(16)
        .h(16)
        .rounded(circle(16))
        .bg(on ? t.solid_foreground : t.muted)
        .when(moves(), el => el.transition("left", 120)),
    );
/** The box of a tick. `color`: red when it lets something be lost. */
export const tick = (on, color, t) =>
  h_flex()
    .flex_none()
    .w(16)
    .h(16)
    .items_center()
    .justify_center()
    .rounded(ROUND.mark)
    .border_1()
    .border_color(on ? color : t.dim)
    .when(on, el => el.bg(color).child(icon("check", ICON.mini, t.chrome)));
/** A tick with what it does, as a row that can be pressed anywhere. */
export const check = (id, on, title, about, color, t, fn) =>
  press(
    reach(
      h_flex()
        .id(id)
        .flex_none()
        .px(SPACE.roomy)
        .py(SPACE.normal)
        .gap(SPACE.roomy)
        .items_center()
        .rounded(ROUND.control)
        .border_1()
        .border_color(on ? color + TINT.heavy : t.input)
        .bg(on ? color + TINT.wash : t.background)
        .hover(s => s.border_color(color)),
      t,
    ),
    fn,
  )
    .child(tick(on, color, t))
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(div().text_size(TEXT.control).font_medium().text_color(t.foreground).child(title))
        .child(div().text_size(TEXT.small).line_height("16px").text_color(t.muted).child(about)),
    );
