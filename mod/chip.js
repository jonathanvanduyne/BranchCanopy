// The small things that say something about what they are next to. None can be pressed: that is a button.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { TINT } from "./colors.js";
import { legible } from "./palette.js";
import { HEIGHT, ROUND, SPACE, TEXT, circle } from "./sizes.js";

/** A word or two about a row: its state, or whose it is. `ground`: what the row looks like, if it has a color. A solid one: put a
 * see-through one over what is behind it first. */
export const chip = (words, color, t, ground = null) =>
  h_flex()
    .flex_none()
    .h(HEIGHT.chip)
    .px(SPACE.close)
    .items_center()
    .rounded(ROUND.chip)
    .bg(color + TINT.soft)
    .text_size(TEXT.badge)
    .text_color(legible(color, t, color + TINT.soft, { ground }))
    .whitespace_nowrap()
    .child(words);
/** The one chip in a list that has to be seen first. */
export const strongChip = (words, t) =>
  h_flex()
    .flex_none()
    .h(HEIGHT.chip)
    .px(SPACE.close)
    .items_center()
    .rounded(ROUND.chip)
    .bg(t.solid)
    .text_size(TEXT.badge)
    .font_semibold()
    .text_color(t.solid_foreground)
    .whitespace_nowrap()
    .child(words);
/** A number beside the words that it counts something for, in the same row. */
export const number = (n, color, ink) =>
  h_flex()
    .flex_none()
    .h(SPACE.page)
    .min_w(SPACE.page)
    .px(SPACE.tight)
    .items_center()
    .justify_center()
    .rounded(circle(SPACE.page))
    .bg(color)
    .text_size(TEXT.mini)
    .font_semibold()
    .text_color(ink)
    .child(n > 99 ? "99+" : String(n));
/** A number on the corner of a card or a button: how much waits there. `line`: what is behind the corner, so that it stands free. It goes beside
 *  what it is on, in a box without an outline: Herdr draws an element's outline over what is in it. */
export const badge = (n, color, line, t, ink = t.chrome) =>
  h_flex()
    .absolute()
    .top(-6)
    .right(-5)
    .h(HEIGHT.chip)
    .min_w(HEIGHT.chip)
    .px(SPACE.tight)
    .items_center()
    .justify_center()
    .rounded(circle(HEIGHT.chip))
    .bg(color)
    .border_2()
    .border_color(line)
    .text_size(TEXT.mini)
    .font_bold()
    .text_color(ink)
    .child(n > 99 ? "99+" : String(n));
/** The repository of what stands before it, quietly. Nothing with only one repository: see `repoOf` in data.js. */
export const repoNote = (name, t, ground = null) =>
  name
    ? [
        div()
          .flex_none()
          .max_w(140)
          .truncate()
          .text_size(TEXT.small)
          .text_color(legible(t.dim, t, null, { ground }))
          .child(name),
      ]
    : [];
/** A round dot in the color of a worktree or of a state. The words next to it say what it means. */
export const dot = (color, size = 9) => div().flex_none().w(size).h(size).rounded(circle(size)).bg(color);
