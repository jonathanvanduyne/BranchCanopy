// Text fields. The outline is blue while you type in one.
import { div } from "gpui-kit";
import { Input, Textarea, v_flex } from "gpui-base";
import { HEIGHT, ROUND, SPACE, TEXT } from "./sizes.js";

const box = (el, id, typing, t) =>
  el
    .id(id)
    .px(SPACE.roomy)
    .rounded(ROUND.control)
    .bg(t.background)
    .border_1()
    .border_color(typing ? t.accent : t.outline)
    .text_size(TEXT.control)
    .text_color(t.foreground)
    .cursor_text();
/** One line. `state`: its InputState, `typing`: does it have the keyboard. It is as wide as what it is in: give it `flex_1` or a width next to others. */
export const field = (id, state, typing, t) => box(div(), id, typing, t).flex_none().h(HEIGHT.field).child(Input.new(state).h_full());
/** Several lines. Its height is yours to give. */
export const area = (id, state, typing, t) => box(div(), id, typing, t).py(SPACE.normal).child(Textarea.new(state).size_full());
/** A field, or anything else to fill in, with its name above it and what to know about it below. */
export const labeled = (name, inside, t, note = null) =>
  v_flex()
    .flex_none()
    .gap(SPACE.tight)
    .child(div().text_size(TEXT.small).font_medium().text_color(t.muted).child(name))
    .child(inside)
    .when(Boolean(note), el =>
      el.child(
        div()
          .text_size(TEXT.small)
          .line_height("16px")
          .text_color(t.dim)
          .child(note ?? ""),
      ),
    );
