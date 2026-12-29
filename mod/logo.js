// The logo: an awning whose every stripe is a worktree, over a terminal's prompt. How to use it is in brand/README.md.
import { div } from "gpui-kit";
import { shared } from "herdr";
import { LOGO, themeOf } from "./colors.js";
import { icon } from "./data.js";

const STEP = 20 / 96; // from one stripe to the next, as a part of its size
/** The mark, `size` pixels wide and high. An icon has one color, so it is put together from its frame and four times the same stripe. */
export const logo = (size, t) => div().id("canopy-logo").relative().flex_none().w(size).h(size).tooltip("BranchCanopy: many branches under one roof")
  .children(LOGO[themeOf(shared("canopy.config")).light ? "light" : "dark"].map((color, i) => div().absolute().top(0).left(i * STEP * size).child(icon("mods/canopy/logo-stripe.svg", size, color))))
  .child(div().absolute().top(0).left(0).child(icon("mods/canopy/logo-frame.svg", size, t.foreground)));
