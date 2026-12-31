// What a dialog says instead of, or next to, what it is for: it is looking, there is nothing, something went wrong, or everything has to wait.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { TINT } from "./colors.js";
import { button } from "./button.js";
import { icon, job, openSetup } from "./data.js";
import { legible } from "./palette.js";
import { ICON, ROUND, SPACE, TEXT } from "./sizes.js";

/** The same with a button, when it is something that a button helps against. `fix`: what helps, as the error had it: see `trouble`. `again`: tries it once
 * more, if that is possible. */
export function wrongAndNow(id, words, fix, t, again = null) {
  return v_flex()
    .flex_none()
    .gap(SPACE.normal)
    .items_start()
    .child(wrong(words, t))
    .when(fix === "sign-in", el => el.child(button(`${id}-sign-in`, "Sign in to GitHub", "quiet", t, () => openSetup("host"), { size: "compact" })))
    .when(fix !== "sign-in" && Boolean(again), el => el.child(button(`${id}-again`, "Try again", "quiet", t, (_e, cx) => again(cx), { size: "compact" })));
}
/** What went wrong, in red, with what to do about it. */
export const wrong = (words, t) =>
  div()
    .flex_none()
    .max_h(54)
    .overflow_hidden()
    .px(SPACE.roomy)
    .py(SPACE.normal)
    .rounded(ROUND.control)
    .bg(t.negative + TINT.soft)
    .text_size(TEXT.body)
    .text_color(legible(t.negative, t, t.negative + TINT.soft))
    .child(words);
/** While something is being looked up: what. */
export const looking = (words, t, color = t.accent) =>
  h_flex()
    .gap(SPACE.normal)
    .items_center()
    .text_size(TEXT.control)
    .text_color(t.dim)
    .child(icon("spinner", ICON.small, color).spin(900))
    .child(words);
/** An empty list: that it is empty, and how something gets into it. */
export const nothing = (words, t) => div().text_size(TEXT.control).line_height("19px").text_color(t.muted).child(words);
/** Nothing else can be clicked for now. It has to be seen: the rest of the window looks as always. */
export const locked = t =>
  h_flex()
    .flex_none()
    .px(SPACE.wide)
    .py(SPACE.roomy)
    .gap(SPACE.wide)
    .items_center()
    .rounded(ROUND.card)
    .border_1()
    .border_color(t.warning + TINT.line)
    .bg(t.warning + TINT.soft)
    .child(
      h_flex()
        .flex_none()
        .w(32)
        .h(32)
        .items_center()
        .justify_center()
        .rounded(ROUND.control)
        .bg(t.warning)
        .child(icon("mods/canopy/lock.svg", ICON.large, t.chrome)),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(
          div()
            .text_size(TEXT.title)
            .font_bold()
            .text_color(legible(t.warning, t, t.warning + TINT.soft))
            .child("The window is locked"),
        )
        .child(
          div()
            .text_size(TEXT.body)
            .text_color(t.foreground)
            .child(`It unlocks by itself as soon as this is done${job()?.kind === "create" && !job().cancel ? ". The × at the top cancels it" : ""}`),
        ),
    );
