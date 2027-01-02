// The handle at the top of an island: drag it to another place, or click it twice to arrange all of them. Once the mouse rests on it, it also
// has the buttons to arrange all of them, to undo the last change, and to put the island away. And the names over a place that several islands share.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, props, run } from "herdr";
import { ISLANDS, nameOf } from "./arrange.js";
import { iconButton } from "./button.js";
import { number } from "./chip.js";
import { icon, press } from "./data.js";
import { waiting } from "./focus.js";
import { ABOUT, arrangement, openArranger, putAway, startDrag, undo, undoable } from "./islands.js";
import { kept } from "./kept.js";
import { isQuiet } from "./keys.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { theme } from "./theme.js";

const FAR = 5, // so many pixels, and it isn't a click anymore
  TWICE = 700, // two drags right after each other are no double click
  SOON = 1000, // until then the cards are there, and hear it themselves
  DWELL = 120, // the mouse stays for a moment before the handle opens: what is below it can be reached past it
  OPEN = HEIGHT.compact; // as high as a row of tabs, so that no half of its words shows below it
/** Makes `el` what an island is dragged by. `self` remembers where the button went down. `twice`: does a double click arrange all of them? */
export function holds(self, id, el, twice = true) {
  const since = () => Date.now() - (self.dragged ?? 0),
    far = at => Math.hypot(at.x - self.held.at.x, at.y - self.held.at.y) > FAR,
    take = to => {
      const { at } = self.held;
      self.held = null;
      self.over = false; // the cards are over it from now on, so nobody says that the mouse has left
      self.dragged = Date.now();
      startDrag(id, at, to);
    };
  return (
    el
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        if (twice && e.click_count === 2 && since() > TWICE) {
          self.held = null; // of the first of the two clicks
          return openArranger();
        }
        self.held = { id, at: e.position };
        cx.notify();
      })
      // Let go before the cards are there, nobody else would hear of it.
      .on_window_mouse_up("left", ({ position: at, modifiers }, cx) => {
        if (self.held?.id === id) cx.notify(); // the handle is lit as long as it is held
        if (self.held?.id === id && far(at)) take(at); // so quick that the mouse wasn't followed yet
        if (self.held?.id === id) self.held = null;
        if (since() < SOON) kept.released.set({ when: Date.now() + 1, x: at.x, y: at.y, shift: Boolean(modifiers?.shift) });
      })
      .when(self.held?.id === id, el =>
        el.on_window_mouse_move((e, cx) => {
          if (!self.held || (e.pressed_button === "left" && !far(e.position))) return;
          if (e.pressed_button === "left") take(e.position);
          self.held = null;
          cx.notify();
        }),
      )
  );
}
/** The handle itself, over whatever is at the top of the island `id`. The island has to be `relative`. */
export function grip(self, id, t) {
  self.grip ??= {};
  const g = self.grip,
    over = g.over && !isQuiet(),
    going = kept.leaving.get(),
    leaving = going?.in === nameOf(layout()) && going.ids.includes(id) && !isQuiet(),
    alone = (arrangement()?.columns.flatMap(c => c.places) ?? []).length < 2,
    small = (name, mark, tip, fn) => iconButton(`${name}-${id}`, mark, tip, t, fn, { size: HEIGHT.chip, color: t.muted, over: t.hover });
  const whole = h_flex().absolute().top(0).left(0).right(0).items_start().justify_center();
  if (leaving)
    return whole.h(OPEN).child(
      h_flex()
        .id(`leaving-${id}`)
        .h(OPEN)
        .px(SPACE.button)
        .gap(SPACE.close)
        .items_center()
        .rounded_b(ROUND.item)
        .bg(t.warning)
        .text_size(TEXT.small)
        .font_medium()
        .text_color(t.background)
        .child(icon("minus", ICON.small, t.background))
        .child(`Let go to put ${ABOUT[id].name} away`),
    );
  return whole.h(over ? OPEN : SPACE.button).child(
    h_flex()
      .id(`grip-${id}`)
      .flex_none()
      .h_full()
      .min_w(72)
      .px(over ? SPACE.tight : 0)
      .gap(SPACE.tight)
      .items_center()
      .justify_center()
      .rounded_b(ROUND.item)
      .when(over, el => el.bg(t.popover).border_1().border_t(0).border_color(t.outline).shadow_lg())
      .on_hover((now, cx) => {
        g.near = now;
        if (!now) g.over = false;
        else
          cx.timer.after(DWELL, cx => {
            if (!g.near || g.held) return;
            g.over = true;
            cx.notify();
          });
        cx.notify();
      })
      // It covers what is below it, so a click beside its buttons does nothing there.
      .when(over, el => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_mouse_down("right", (_e, cx) => cx.stop_propagation()))
      // Nobody says that the mouse has left when something opened over it.
      .when(over, el =>
        el.on_window_mouse_move(({ local_position: at, bounds }, cx) => {
          if (at.x >= 0 && at.y >= 0 && at.x <= bounds.width && at.y <= bounds.height) return;
          g.over = g.near = false;
          cx.notify();
        }),
      )
      .children(over ? [small("arrange", "mods/canopy/islands.svg", "Arrange all islands", () => openArranger())] : [])
      .children(over && undoable() ? [small("undo", "mods/canopy/back.svg", "Undo the last change of the islands", () => undo())] : [])
      .child(
        holds(
          g,
          id,
          h_flex()
            .id(`hold-${id}`)
            .flex_1()
            .min_w(over ? 44 : 72)
            .h_full()
            .items_center()
            .justify_center()
            .cursor_grab()
            .tooltip(`Drag ${ABOUT[id].name} to another place\nClick twice to arrange all islands`),
        ).child(
          div()
            .w(over ? 28 : 36)
            .h(4)
            .rounded(circle(4))
            .bg(g.held ? t.accent : over ? t.muted : t.outline), // it answers as soon as you take it
        ),
      )
      .children(
        over && !alone
          ? [small("away", "minus", `Put ${ABOUT[id].name} away\nIt waits in the bar at the edge, and comes back to its place`, () => putAway([id]))]
          : [],
      ),
  );
}

/** The names of the islands that share a place. One of them shows, the others have a number when something waits in them. */
export class Tabs {
  render() {
    const t = theme(),
      stack = props()?.stack,
      p = arrangement()
        ?.columns.flatMap(c => c.places)
        .find(p => p.id === stack?.replace("stack", "place"));
    if (!p) return div();
    return h_flex()
      .id("canopy-tabs")
      .size_full()
      .pb(SPACE.close)
      .gap(SPACE.close)
      .children(
        p.islands.map(id => {
          const on = p.shown === id,
            { n = 0, color } = on ? {} : waiting(id, t);
          return (
            holds(
              this,
              id,
              press(
                h_flex()
                  .id(`tab-${id}`)
                  .h_full()
                  .px(SPACE.roomy)
                  .gap(SPACE.close)
                  .items_center()
                  .rounded(ROUND.item)
                  .text_size(TEXT.body)
                  .text_color(on ? t.foreground : t.muted)
                  .bg(on ? t.selected : t.background)
                  .hover(s => s.bg(t.hover))
                  .tooltip(`${ABOUT[id].words}\nDrag it out to give it a place of its own`),
                () => {
                  this.came = Date.now();
                  run("layout.select", { stack, child: ISLANDS[id].node });
                },
              ),
            )
              .child(icon(ABOUT[id].mark, ICON.small, on ? t.accent : t.muted))
              .child(ABOUT[id].name)
              // Only what shows can be put away. Its button has the room that the number had, so nothing moves under the mouse, and the second of two clicks isn't for it.
              .child(
                h_flex()
                  .min_w(HEIGHT.small)
                  .justify_center()
                  .children(
                    on
                      ? [iconButton(`tab-away-${id}`, "minus", `Put ${ABOUT[id].name} away`, t, () => Date.now() - (this.came ?? 0) > SOON / 2 && putAway([id]), { size: SPACE.page, over: t.hover })] // prettier-ignore
                      : n
                        ? [number(n, color, t.chrome)]
                        : [],
                  ),
              )
          );
        }),
      );
  }
}
