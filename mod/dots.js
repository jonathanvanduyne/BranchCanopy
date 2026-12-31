// The three dots that open a worktree's menu: on its card, and on the origin for a main checkout. While the menu is open they are an arrow up.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { icon, moves } from "./data.js";
import { HEIGHT, ICON, ROUND } from "./sizes.js";

const MARK = 16,
  INSET = (HEIGHT.chip - MARK) / 2; // the icon, and the same whole number of pixels on every side of it: anything else would blur it

/** Their square box, for the worktree at `path`. `open`: is its menu open, then the one icon fades into the other. `busy`: something runs there that you
 * wait for, so they are a spinner. */
export const dots = (path, color, { open, busy }) =>
  h_flex()
    .relative()
    .flex_none()
    .size(HEIGHT.chip)
    .items_center()
    .justify_center()
    .rounded(ROUND.chip)
    .children(
      busy
        ? [icon("spinner", ICON.mini, color).spin(900)]
        : [
            ["card-menu", !open],
            ["card-menu-open", open],
          ].map(([file, shown]) =>
            div()
              .id(`${file}-${path}`)
              .absolute()
              .left(INSET)
              .top(INSET)
              .opacity(shown ? 1 : 0)
              .when(moves(), el => el.transition("opacity", 160))
              .child(icon(`mods/canopy/${file}.svg`, MARK, color)),
          ),
    );
