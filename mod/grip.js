// The handle at the top of an island: drag it to another place, or click it twice to arrange all of them. Under the mouse it also has the button that puts the
// island away. And the names over a place that several islands share.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { props, run } from "herdr";
import { ISLANDS } from "./arrange.js";
import { closeX } from "./button.js";
import { badge } from "./chip.js";
import { INK } from "./colors.js";
import { icon, press } from "./data.js";
import { waiting } from "./focus.js";
import { ABOUT, arrangement, openArranger, putAway, startDrag, zoom } from "./islands.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { theme } from "./theme.js";

const WIDE = 76; // with its × beside it
const FAR = 5; // so many pixels, and it isn't a click anymore
/** Makes `el` what an island is dragged by. `self` remembers where the button went down. */
export function holds(self, id, el) {
  return el
    .on_mouse_down("left", (e, cx) => {
      cx.stop_propagation();
      if (e.click_count === 2) {
        self.held = null; // of the first of the two clicks
        return openArranger();
      }
      self.held = { id, at: e.position };
      cx.notify();
    })
    .when(self.held?.id === id, el =>
      el.on_window_mouse_move((e, cx) => {
        const from = self.held?.at;
        if (!from) return;
        const moved = Math.hypot(e.position.x - from.x, e.position.y - from.y) > FAR;
        if (e.pressed_button === "left" && !moved) return;
        self.held = null;
        self.over = false; // the cards are over it from now on, so nobody says that the mouse has left
        if (e.pressed_button === "left") startDrag(id, e.position);
        cx.notify();
      }),
    );
}
/** The handle itself, over whatever is at the top of the island `id`. The island has to be `relative`. */
export function grip(self, id, t) {
  self.grip ??= {};
  const over = self.grip.over,
    alone = (arrangement()?.columns.flatMap(c => c.places) ?? []).length < 2;
  return h_flex()
    .absolute()
    .top(0)
    .left(0)
    .right(0)
    .h(HEIGHT.chip + 2)
    .items_start()
    .justify_center()
    .child(
      h_flex()
        .id(`grip-${id}`)
        .flex_none()
        .h(over ? HEIGHT.chip + 2 : SPACE.wide)
        .w(over ? WIDE : 56)
        .px(SPACE.tight)
        .items_center()
        .justify_center()
        .gap(SPACE.tight)
        .rounded_b(ROUND.item)
        .bg(over ? t.raised : INK.clear)
        .on_hover((now, cx) => {
          self.grip.over = now;
          cx.notify();
        })
        // Nobody says that the mouse has left when something opened over it.
        .when(over, el =>
          el.on_window_mouse_move(({ local_position: at }, cx) => {
            if (at.x >= 0 && at.y >= 0 && at.x <= WIDE * zoom() && at.y <= (HEIGHT.chip + 2) * zoom()) return;
            self.grip.over = false;
            cx.notify();
          }),
        )
        .children(over ? [div().w(HEIGHT.chip - 2)] : [])
        .child(
          holds(
            self.grip,
            id,
            h_flex()
              .id(`hold-${id}`)
              .flex_1()
              .h_full()
              .items_center()
              .justify_center()
              .cursor_grab()
              .tooltip(`Drag to move ${ABOUT[id].name}\nClick twice to arrange all islands`),
          ).child(
            div()
              .w(over ? 22 : 28)
              .h(3)
              .rounded(circle(3))
              .bg(over ? t.muted : t.outline),
          ),
        )
        .children(
          over && !alone
            ? [closeX(`away-${id}`, HEIGHT.chip - 2, `Put ${ABOUT[id].name} away\nIt keeps its place in the bar at the edge`, t, () => putAway([id]))]
            : over
              ? [div().w(HEIGHT.chip - 2)]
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
          return holds(
            this,
            id,
            press(
              h_flex()
                .id(`tab-${id}`)
                .relative()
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
              () => run("layout.select", { stack, child: ISLANDS[id].node }),
            ),
          )
            .child(icon(ABOUT[id].mark, ICON.small, on ? t.accent : t.muted))
            .child(ABOUT[id].name)
            .child(closeX(`tab-away-${id}`, HEIGHT.chip - 2, `Put ${ABOUT[id].name} away`, t, (_e, cx) => (cx.stop_propagation(), putAway([id]))))
            .children(n ? [badge(n, color, t.chrome, t)] : []);
        }),
      );
  }
}
