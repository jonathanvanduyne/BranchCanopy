// Rows: an icon in a tile, what it is, and a line about it.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { TINT } from "./colors.js";
import { icon } from "./data.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT } from "./sizes.js";

/** An icon on a tint of its color. `fill` and `line` are for a color that has its own, like On hold. */
export const tile = (mark, color, { size = HEIGHT.compact, fill = color + TINT.soft, line = null } = {}) =>
  h_flex()
    .flex_none()
    .w(size)
    .h(size)
    .items_center()
    .justify_center()
    .rounded(size > HEIGHT.field ? ROUND.card : ROUND.control)
    .bg(fill)
    .when(Boolean(line), el => el.border_1().border_color(line))
    .child(icon(mark, size > HEIGHT.field ? ICON.large : ICON.normal, color));
/** One thing in a list that is only told about. */
export const item = (mark, color, title, about, t) =>
  h_flex()
    .flex_none()
    .gap(SPACE.roomy)
    .items_start()
    .child(tile(mark, color))
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(div().text_size(TEXT.control).line_height("17px").font_medium().text_color(t.foreground).child(title))
        .when(Boolean(about), el => el.child(div().text_size(TEXT.small).line_height("16px").text_color(t.dim).child(about))),
    );
/** The same with a choice to make at its end: `options` are what you can pick, as `option` from button.js. */
export const decision = (mark, color, title, about, options, t) =>
  h_flex()
    .flex_none()
    .gap(SPACE.normal)
    .items_center()
    .child(item(mark, color, title, about, t).flex_1().min_w(0))
    .children(options);
/** The name above a group of rows, in the color of what they have in common. */
export const heading = (words, color) => div().flex_none().text_size(TEXT.note).font_semibold().text_color(color).child(words);
