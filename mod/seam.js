// The lines between the islands: drag one to resize, or click the little button in its middle to turn the two around. Also the handle in the chat's corner that
// drags both lines at once.
// Herdr has lines of its own, but nothing can lie on those.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, run } from "herdr";
import { caughtBy, cornerOf, dragged, lineAt, marksOf, nameOf, squeezed } from "./arrange.js";
import { INK } from "./colors.js";
import { icon, press } from "./data.js";
import { arrangement, putAway, room, settled, step, turn, zoom } from "./islands.js";
import { kept } from "./kept.js";
import { HEIGHT, ICON, ROUND } from "./sizes.js";
import { theme } from "./theme.js";

export const LINE = 2,
  CAUGHT = 4; // while it stays at a size that it likes: see `marksOf`
const WIDE = 10; // the line, and the gap that it is in the middle of. The icon is as wide as the gap: a pixel more or less would put it beside the middle
/** The drag of a line, or of two from a corner. `lines`: which ones, as arrange.js names them. The mouse is followed all over the window until its button is up. */
export class Drag {
  constructor(lines) {
    this.lines = lines;
    this.from = null;
    this.away = null; // what goes if you let go now
    this.caught = false; // does a line stay on one of its marks?
  }
  get on() {
    return Boolean(this.from);
  }
  start(e, cx) {
    cx.stop_propagation();
    const now = arrangement(),
      r = now && settled() && room(now);
    this.before = now;
    this.name = nameOf(layout());
    this.zoom = zoom();
    this.at = e.position;
    this.last = "";
    if (kept.leaving.get()) kept.leaving.set(null);
    this.from = r
      ? this.lines.flatMap(line => {
          const from = lineAt(now, line, r.w, r.h);
          return from ? [{ from, down: line.row !== undefined, marks: marksOf(now, line, from, r.w, r.h) }] : [];
        })
      : null;
    this.first = JSON.stringify((this.from ?? []).flatMap(line => dragged(line.from, 0)));
    cx.notify();
  }
  move(e, cx) {
    if (!this.from) return;
    // Another arrangement came in between: what was dragged has another name now.
    if (e.pressed_button !== "left" || nameOf(layout()) !== this.name) {
      return this.end(cx);
    }
    const by = ({ down }) => (down ? e.position.y - this.at.y : e.position.x - this.at.x) / this.zoom,
      away = this.from.map(line => squeezed(line.from, by(line))).find(Boolean) ?? null;
    if (String(away) !== String(this.away)) {
      this.away = away;
      kept.leaving.set(away && { in: this.name, ids: away }); // the island says it itself: see grip.js
    }
    const to = this.from.map(line => caughtBy(line.marks, by(line))),
      caught = to.some(one => one.why),
      sizes = this.from.flatMap((line, i) => dragged(line.from, to[i].by)),
      now = JSON.stringify(sizes);
    if (caught !== this.caught) {
      this.caught = caught;
      cx.notify();
    }
    if (now === this.last) return;
    this.last = now;
    for (const size of sizes) run("layout.resize", size);
  }
  /** The button is up. */
  end(cx) {
    if (!this.from) return;
    const { away, before } = this;
    this.from = this.away = null;
    this.caught = false;
    if (away) kept.leaving.set(null);
    if (nameOf(layout()) !== this.name) return cx.notify();
    if (away)
      putAway(away, before); // with the sizes from before you began, so that it can be used when it comes back
    else if (this.last && this.last !== this.first) step(before);
    cx.notify();
  }
  /** Makes an element what is dragged. */
  hold(el) {
    return el
      .on_mouse_down("left", (e, cx) => this.start(e, cx))
      .when(this.on, el => el.on_window_mouse_move((e, cx) => this.move(e, cx)).on_window_mouse_up("left", (_e, cx) => this.end(cx)));
  }
}

export class Seam {
  /** `line`: { col } or { col, row }, as arrange.js names them. */
  constructor(side, line) {
    this.side = side;
    this.line = line;
    this.drag = new Drag([line]);
  }

  render() {
    const t = theme(),
      side = this.side,
      tall = side === "columns",
      { on, caught } = this.drag,
      lit = on || this.over,
      thick = caught ? CAUGHT : LINE;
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
    return this.drag
      .hold(tall ? root.cursor_col_resize() : root.cursor_row_resize())
      .child(
        tall
          ? line
              .top(0)
              .bottom(0)
              .left((WIDE - thick) / 2)
              .w(thick)
          : line
              .left(0)
              .right(0)
              .top((WIDE - thick) / 2)
              .h(thick),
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
                .id(`turn-${side}-${this.line.col}-${this.line.row ?? ""}`)
                .flex_none()
                .w(tall ? WIDE : HEIGHT.small)
                .h(tall ? HEIGHT.small : WIDE)
                .items_center()
                .justify_center()
                .rounded(ROUND.hair)
                .bg(shown ? t.chrome : INK.clear)
                .cursor_pointer()
                .tooltip("Swap these two")
                .on_hover((over, cx) => {
                  this.near = over;
                  cx.notify();
                })
                .when(shown, el => el.child(icon(tall ? "mods/canopy/swap.svg" : "mods/canopy/flip.svg", WIDE, this.near ? t.foreground : t.dim))),
              () => turn(this.line),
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

/** The chat's corner where two lines meet: { top, right }, or null without one. */
export function cornerNow(drag) {
  const at = cornerOf(arrangement());
  if (at && !drag.on) drag.lines = at.lines;
  return at;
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
