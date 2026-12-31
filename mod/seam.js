// The lines between the islands: drag one to resize, or click the little button in its middle to change the order. Also the handle in the chat's corner that
// drags both lines at once.
// Herdr has lines of its own, but nothing can lie on those.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { appHome, layout, readTextFile, run, settings, shared, writeTextFile } from "herdr";
import { dragged, foldsOf, measured, orderOf, squeezed, turned } from "./arrange.js";
import { INK } from "./colors.js";
import { icon, press, report } from "./data.js";
import { fold } from "./focus.js";
import { kept } from "./kept.js";
import { HEIGHT, ICON, ROUND } from "./sizes.js";
import { theme } from "./theme.js";

const LINE = 2,
  WIDE = 10; // the line, and the gap that it is in the middle of. The icon is as wide as the gap: a pixel more or less would put it beside the middle
/** The drag of a line or a corner. `axes`: what it resizes. The mouse is followed all over the window until its button is up. */
export class Drag {
  constructor(axes) {
    this.axes = axes;
    this.from = null;
  }
  get on() {
    return Boolean(this.from);
  }
  start(e, cx) {
    cx.stop_propagation();
    this.zoom = settings().zoom || 1;
    this.at = e.position;
    this.last = "";
    this.from = measured(layout(), (kept.wide.get() ?? 0) / this.zoom, (kept.high.get() ?? 0) / this.zoom);
    this.sizes = this.from ? dragged(this.from, 0, 0, this.axes) : [];
    cx.notify();
  }
  move(e, cx) {
    if (!this.from) return;
    if (e.pressed_button !== "left") {
      this.from = null;
      cx.notify();
      return;
    }
    const x = (e.position.x - this.at.x) / this.zoom,
      y = (e.position.y - this.at.y) / this.zoom,
      away = squeezed(this.from, x, y, this.axes);
    if (away) {
      // It gets back the size it had before you began, so that it can be used when it comes back.
      for (const size of this.sizes) run("layout.resize", size);
      this.from = null;
      fold({ [away]: true });
      return cx.notify();
    }
    const sizes = dragged(this.from, x, y, this.axes),
      now = JSON.stringify(sizes);
    if (now === this.last) return;
    this.last = now;
    for (const size of sizes) run("layout.resize", size);
  }
  /** Makes an element what is dragged. */
  hold(el) {
    return el.on_mouse_down("left", (e, cx) => this.start(e, cx)).when(this.on, el => el.on_window_mouse_move((e, cx) => this.move(e, cx)));
  }
}

/** Another order, with every island as big as it was. The chat, the terminals and the open file stay what they are. It goes into the layout's file, which
 * Herdr reads again by itself:
 *  its command for this, layout.set, takes nothing from a script that is as deep as this tree. */
async function turn(which) {
  const file = `${appHome()}/layouts/${shared("layout") ?? "BranchCanopy"}.json`;
  try {
    await writeTextFile(file, `${JSON.stringify(turned(layout(), which), null, 2)}\n`, await readTextFile(file));
  } catch (e) {
    report("Couldn't move the islands", e);
  }
}
const TIPS = { columns: ["mods/canopy/swap.svg", "Swap the columns"], rows: ["mods/canopy/flip.svg", "Swap the summary and the chat"] };

export class Seam {
  constructor(side) {
    this.side = side;
    this.drag = new Drag([side]);
  }

  render() {
    const t = theme(),
      side = this.side,
      tall = side === "columns",
      { on } = this.drag,
      [mark, tip] = TIPS[side],
      lit = on || this.over;
    const root = div()
        .id(`seam-${side}`)
        .relative()
        .size_full()
        .on_hover((over, cx) => {
          this.over = over;
          cx.notify();
        }),
      line = div()
        .absolute()
        .bg(lit ? t.accent : INK.clear);
    const shown = this.over || this.near; // the button only shows while the mouse is on the line
    // The one between the columns is as high as both rows together.
    return this.drag
      .hold(tall ? root.cursor_col_resize().on_size_change(size => remember(kept.high, size.height)) : root.cursor_row_resize())
      .child(
        tall
          ? line
              .top(0)
              .bottom(0)
              .left((WIDE - LINE) / 2)
              .w(LINE)
          : line
              .left(0)
              .right(0)
              .top((WIDE - LINE) / 2)
              .h(LINE),
      )
      .child(
        h_flex()
          .absolute()
          .inset_0()
          .items_center()
          .justify_center()
          .child(
            press(
              h_flex()
                .id(`turn-${side}`)
                .flex_none()
                .w(tall ? WIDE : HEIGHT.small)
                .h(tall ? HEIGHT.small : WIDE)
                .items_center()
                .justify_center()
                .rounded(ROUND.hair)
                .bg(shown ? t.chrome : INK.clear)
                .cursor_pointer()
                .tooltip(tip)
                .on_hover((over, cx) => {
                  this.near = over;
                  cx.notify();
                })
                .when(shown, el => el.child(icon(mark, WIDE, this.near ? t.foreground : t.dim))),
              () => turn(side),
            ),
          ),
      );
  }
}

/** How much room there is, for a drag to count with: in pixels of the screen, which stay the same at every zoom. */
export function remember(room, pixels) {
  const now = Math.round(pixels);
  if (room.get() !== now) room.set(now);
}

/** The corner of the chat that touches the other islands: "top right", or another one in another order. */
export function cornerOf(tree) {
  const { swapped, flipped } = orderOf(tree);
  return { top: !flipped, right: !swapped };
}
/** The same now. `none`: without the other islands there is no corner between them. */
export function cornerNow() {
  const tree = layout(),
    away = foldsOf(tree);
  return { ...cornerOf(tree), none: away.files || away.summary };
}
/** The handle in it. It lies over what is there, so leave it CORNER pixels. */
export const CORNER = 14;
export function corner(drag, { top, right }, t) {
  const el = div().id("chat-corner").absolute().w(CORNER).h(CORNER),
    at = right ? el.right(2) : el.left(2),
    across = top === right ? at.cursor_nesw_resize() : at.cursor_nwse_resize();
  return drag
    .hold((top ? across.top(2) : across.bottom(0)).tooltip("Drag to resize the chat both ways"))
    .child(icon(top === right ? "mods/canopy/diagonal.svg" : "mods/canopy/diagonal-down.svg", ICON.mini, drag.on ? t.accent : t.dim));
}
