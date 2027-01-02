// The logo: an awning whose every stripe is a worktree, over a terminal's prompt, and the name beside it. How to use it is in brand/README.md.
import { div, svg } from "gpui-kit";

import { LOGO, themeOf } from "./colors.js";
import { icon } from "./data.js";
import { kept } from "./kept.js";

const ALL = 96,
  STEP = 20 / ALL,
  WORD = [112 / ALL, 368 / ALL]; // as parts of its height: from one stripe to the next, and where the name starts and how wide it is
/** How much room it takes, `size` pixels high. */
export const logoWidth = (size, words) => Math.ceil(words ? size * (WORD[0] + WORD[1]) : size);
/** Its colors on a dark ground, or on a light one. */
export const logoColors = () => LOGO[themeOf(kept.config.get()).light ? "light" : "dark"];
/** The logo, `size` pixels high, with its name or without. An icon has one color, so it is put together from its frame, four times the same stripe, and the
 * name. */
export function logo(size, t, words = false) {
  const { stripes, ink } = logoColors(),
    at = (left, el) => div().absolute().top(0).left(left).child(el);
  return div()
    .id("canopy-logo")
    .relative()
    .flex_none()
    .w(logoWidth(size, words))
    .h(size)
    .tooltip("Many branches under one roof")
    .children(stripes.map((color, i) => at(i * STEP * size, icon("mods/canopy/logo-stripe.svg", size, color))))
    .child(at(0, icon("mods/canopy/logo-frame.svg", size, ink)))
    .when(words, el =>
      el.child(
        at(
          WORD[0] * size,
          svg("mods/canopy/logo-word.svg")
            .w(WORD[1] * size)
            .h(size)
            .flex_none()
            .text_color(ink),
        ),
      ),
    );
}
