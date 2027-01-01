// The way from one arrangement of the islands to another. The islands become cards, which follow the mouse and make room for each other, and at the end the real
// ones are in the places where the cards are. Moving the real ones bit by bit would wrap the chat's lines anew at every step. Herdr moves the cards by itself:
// this draws again only when something changes.
//
// It does three things (`mode`): "glide" goes to another arrangement, "drag" has one island on the mouse until it is let go, and "edit" is the view to arrange
// all of them in, with the ones to add and the saved arrangements.
import { div } from "gpui-kit";
import { InputState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, pickFiles, pickFolder, props, readTextFile, writeTextFile } from "herdr";
import { ISLANDS, TABS, alike, fits, hiding, moved, nudged, rectsOf, sound, targetAt, whereIs } from "./arrange.js";
import { button, closeX, iconButton } from "./button.js";
import { dot } from "./chip.js";
import { TINT } from "./colors.js";
import { frameColor, icon, moves, press, report } from "./data.js";
import { field } from "./field.js";
import {
  ABOUT,
  READY,
  arrangement,
  arrived,
  failed,
  forget,
  keep,
  layouts,
  named,
  offered,
  possible,
  room,
  save,
  topOf,
  unused,
  withIsland,
  withoutIsland,
  zoom,
} from "./islands.js";
import { atRest, before, behind, holdKeys } from "./keys.js";
import { legible } from "./palette.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { theme } from "./theme.js";

const GLIDE = { response: 330, damping: 1 }, // nothing bounces
  FOLLOW = { response: 70, damping: 1 },
  SETTLES = 380, // so long until a card stands still
  FADES = 130,
  RESTS = 110,
  LATEST = 3000; // Herdr should have the new layout by then
const HELD = { w: 300, h: 190 }, // an island on the mouse: small, so that you see where it goes
  DOCK = 112 /* what the view to arrange in has below the cards */,
  SMALL = { w: 74, h: 42 }; // a layout as a picture
const ENDING = ".canopy-layout.json";

const bar = (w, h, color) => div().flex_none().h(h).w(w).rounded(ROUND.hair).bg(color);
const rows = (widths, color, gap = 11) =>
  v_flex()
    .gap(gap)
    .overflow_hidden()
    .children(
      widths.map(([w, mark = color]) =>
        h_flex()
          .gap(SPACE.normal)
          .items_center()
          .child(dot(mark, 8))
          .child(bar(w, 7, color)),
      ),
    );
/** What is in an island, in a few strokes: a card looks like what it stands for, and nobody reads it. */
function sketch(id, t) {
  const c = t.raised,
    page = v_flex().absolute().inset_0().p(SPACE.button).gap(SPACE.button).overflow_hidden(),
    head = (...widths) =>
      h_flex()
        .flex_none()
        .gap(SPACE.normal)
        .children(widths.map(w => bar(w, 14, c)));
  if (id === "summary")
    return page
      .child(
        h_flex()
          .flex_none()
          .gap(SPACE.roomy)
          .children([0, 1].map(() => div().flex_1().h(56).rounded(ROUND.item).bg(c))),
      )
      .child(head(44, 60, 90))
      .child(rows([["62%"], ["48%"], ["70%"], ["40%"]], c, 16));
  if (id === "files")
    return page.child(head(54, 110, 60)).child(
      h_flex()
        .flex_1()
        .min_h(0)
        .items_start()
        .gap(SPACE.page)
        .child(
          div()
            .w("28%")
            .child(rows([["70%"], ["58%"], ["80%"], ["64%"], ["46%"], ["72%"]], c)),
        )
        .child(
          v_flex()
              .flex_1()
              .gap(11)
              .children([[0, "46%"], [0, "38%"], [0, "52%"], [18, "30%"], [18, "44%"], [36, "36%"], [36, "50%"], [18, "20%"], [0, "8%"]].map(([x, w]) => div().pl(x).child(bar(w, 7, c)))), // prettier-ignore
        ),
    );
  if (id === "plan")
    return page
      .child(
        h_flex()
          .flex_none()
          .gap(3)
          .children([t.positive, t.accent, c, c].map(color => div().flex_1().h(4).rounded(circle(4)).bg(color).opacity(0.6))),
      )
      .child(rows([["60%", t.positive], ["72%", t.accent], ["50%"], ["56%"]], c, 14))
      .child(div().flex_none().h(80).rounded(ROUND.item).bg(c));
  return page
    .child(head(70, 70))
    .child(rows([["64%", t.positive], ["40%"], ["72%", t.positive], ["56%"]], c, 14))
    .child(div().flex_1())
    .child(div().flex_none().h(36).rounded(ROUND.item).border_1().border_color(c));
}

export class Arranger {
  init(_props, cx) {
    const p = props() ?? {};
    this.mode = p.mode ?? "edit";
    this.still = !moves();
    this.now = p.from ?? arrangement(); // what the cards show
    this.was = this.now; // and what there was
    this.seen = this.still;
    this.held = null;
    if (this.mode === "drag") this.held = { id: p.id, ...p.grab };
    if (this.mode !== "glide") holdKeys(this, cx);
    if (checking()) return;
    // The cards are first drawn where the islands are: from there they can move.
    cx.timer.after(16, cx => {
      this.seen = true;
      if (this.mode === "glide") this.land({ n: p.n, arr: p.to }, cx);
      else if (this.mode === "edit") {
        this.spread = true;
        this.now = hiding(this.now);
      }
      cx.notify();
    });
  }
  close() {
    closeOverlay(props().overlay);
  }

  /** The cards go to their last places, and this goes away once the real islands are there. `to`: what `keep` said, or without `n` what there is already. */
  land({ n = null, arr }, cx) {
    const began = Date.now();
    this.landing = true;
    this.held = null;
    this.spread = false;
    this.naming?.release();
    this.naming = null;
    this.now = arr;
    const look = cx => {
      const since = Date.now() - began,
        lost = n !== null && failed(n);
      if (lost && this.now !== this.was) {
        this.now = this.was; // it couldn't be written: back to where the real ones still are
        cx.notify();
      }
      if (since < (this.still ? 0 : SETTLES) || (n !== null && !lost && !arrived(n) && since < LATEST)) return cx.timer.after(40, look);
      if (this.still) return this.close();
      this.leaving = true;
      cx.notify();
      cx.timer.after(FADES + 30, () => this.close());
    };
    cx.timer.after(40, look);
    cx.notify();
  }
  /** Lets go of everything, and keeps the arrangement that shows. */
  finish(cx) {
    if (this.landing) return;
    const same = JSON.stringify(sound(this.now)) === JSON.stringify(sound(this.was));
    this.land(same ? { arr: arrangement() } : keep(this.now), cx);
  }
  /** Back to how it was before. */
  cancel(cx) {
    if (!this.landing) this.land({ arr: arrangement() }, cx);
  }

  /** The room that the islands have, in this window's own pixels, and how much smaller it is drawn in the view to arrange in. */
  frame() {
    const r = room(this.now) ?? { x: 10, w: 1420, h: 820 },
      top = topOf(),
      scale = this.spread ? (r.h - DOCK) / r.h : 1;
    return { ...r, top, scale, left: r.x + (r.w * (1 - scale)) / 2 };
  }
  move(e, cx) {
    if (!this.held || this.landing) return;
    if (e.pressed_button !== "left") return this.drop(cx);
    const x = e.local_position.x / zoom(),
      y = e.local_position.y / zoom(),
      f = this.frame();
    Object.assign(this.held, { x, y });
    // They make room once the mouse rests for a moment. If they did it for every island that it only passes, the one you mean would run away.
    const to = targetAt(this.now, this.held.id, (x - f.left) / f.scale, (y - f.top) / f.scale, f.w, f.h),
      aim = to && JSON.stringify(to);
    if (aim !== this.aim) {
      this.aim = aim;
      if (aim) cx.timer.after(RESTS, cx => this.room(aim, cx));
    }
    cx.notify();
  }
  /** Makes room at `aim`, if the mouse still means that place. */
  room(aim, cx) {
    if (!this.held || this.landing || this.aim !== aim) return;
    const f = this.frame(),
      next = moved(this.now, this.held.id, JSON.parse(aim), f.w, f.h);
    this.aim = null;
    if (alike(next, this.now) || !fits(next, f.w, f.h)) return;
    this.now = next;
    cx.notify();
  }
  /** The mouse goes down on a card: once it moves, the card is on it. */
  takes(id, e, cx) {
    cx.stop_propagation();
    this.press = { id, x: e.position.x / zoom(), y: e.position.y / zoom() };
    cx.notify();
  }
  drop(cx) {
    if (!this.held) return;
    if (this.aim) this.room(this.aim, cx);
    this.held = null;
    this.aim = null;
    if (this.mode === "drag") this.finish(cx);
    cx.notify();
  }
  key(e, cx) {
    const f = this.frame(),
      { key } = e;
    if (this.naming) {
      if (key === "escape") this.unname();
      else if (key === "enter") this.keepName();
      else return;
    } else if (key === "escape") this.cancel(cx);
    else if (this.mode !== "edit" || !atRest(this.handle))
      return; // the key is for the button that the keyboard is on
    else if (key === "enter") this.finish(cx);
    else if (/^(left|right|up|down)$/.test(key) && this.picked) this.now = nudged(this.now, this.picked, key, f.w, f.h);
    else if ((key === "delete" || key === "backspace") && this.picked) this.away(this.picked);
    else if (/^[1-9]$/.test(key) && layouts()[key - 1]) this.choose(layouts()[key - 1]);
    else return;
    cx.notify();
    cx.stop_propagation();
  }
  away(id) {
    this.now = withoutIsland(this.now, id);
    if (!whereIs(this.now, this.picked)) this.picked = null;
  }
  choose(one) {
    this.now = possible(one.arr) ?? this.now;
    this.picked = null;
  }
  keepName() {
    if (save(this.naming.value(), this.now)) this.unname();
  }
  /** The field for the name goes, and the keys are this view's again. */
  unname() {
    this.naming.release();
    this.naming = null;
    this.handle.focus();
  }
  share(one, cx) {
    cx.spawn(async () => {
      try {
        const folder = await pickFolder({ prompt: "Save here" });
        if (!folder) return;
        const name = one.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "layout";
        for (let i = 1; ; i++) {
          const file = `${folder}/${i > 1 ? `${name} ${i}` : name}${ENDING}`;
          if ((await readTextFile(file)) !== null) continue; // nothing is written over
          await writeTextFile(file, `${JSON.stringify(one, null, 2)}\n`);
          return;
        }
      } catch (e) {
        report("Couldn't save the layout", e);
      }
    });
  }
  take(cx) {
    cx.spawn(async cx => {
      try {
        const [path] = (await pickFiles({ prompt: "Use this layout" })) ?? [];
        if (!path) return;
        const got = JSON.parse((await readTextFile(path)) ?? ""),
          arr = sound(got?.arr);
        if (!arr) throw Error("There is no layout in this file");
        // Nothing is kept by only looking at it: under `Save this` it has its name already.
        this.choose({ arr });
        this.called = named(got.name ?? "");
        cx.notify();
      } catch (e) {
        report("Couldn't read the layout", e);
      }
    });
  }

  glides(el, policy = GLIDE) {
    return this.still ? el : ["left", "top", "width", "height"].reduce((el, what) => el.spring(what, policy), el);
  }
  /** An island as a card. `r`: where it is, `back`: behind another one in the same place. */
  card(id, r, { held = false, gone = false, back = false }, t) {
    const color = frameColor(t),
      edit = this.mode === "edit" && !this.landing,
      on = edit && this.picked === id;
    const el = v_flex()
      .id(`card-${id}`)
      .absolute()
      .left(r.x)
      .top(r.y)
      .w(Math.max(1, r.w))
      .h(Math.max(1, r.h))
      .overflow_hidden()
      .rounded(ROUND.card)
      .border_2()
      .border_color(held || on ? t.accent : color)
      .bg(t.background)
      .opacity(gone || (back && !held) ? 0 : held ? 0.94 : 1)
      .when(held, el => el.shadow_lg())
      .child(sketch(id, t))
      .child(
        h_flex()
          .absolute()
          .inset_0()
          .items_center()
          .justify_center()
          .child(
            v_flex()
              .px(SPACE.page)
              .py(SPACE.roomy)
              .gap(SPACE.tight)
              .items_center()
              .rounded(ROUND.dialog)
              .bg(t.background)
              .child(icon(ABOUT[id].mark, 24, held || on ? t.accent : t.muted))
              .child(div().text_size(TEXT.heading).font_semibold().text_color(t.foreground).child(ABOUT[id].name)),
          ),
      );
    return this.glides(this.still ? el : el.transition("opacity", FADES), held ? FOLLOW : GLIDE)
      .when(edit && !gone, el =>
        (this.held || this.press ? el : el.tooltip(ABOUT[id].words)).cursor_grab().on_mouse_down("left", (e, cx) => {
          this.picked = id;
          this.takes(id, e, cx);
        }),
      )
      .children(
        edit && !held && !gone && !back
          ? [
              div()
                .absolute()
                .top(SPACE.normal)
                .right(SPACE.normal)
                .child(closeX(`card-away-${id}`, HEIGHT.small, `Put ${ABOUT[id].name} away`, t, () => this.away(id))),
            ]
          : [],
      );
  }
  cards(f, t) {
    const at = r => ({ x: f.left + r.x * f.scale, y: f.top + r.y * f.scale, w: r.w * f.scale, h: r.h * f.scale }),
      rects = rectsOf(this.now, f.w, f.h),
      all = Object.keys(ISLANDS).filter(id => whereIs(this.was, id) || whereIs(this.now, id));
    const out = all.map(id => {
      const r = rects.find(r => r.p.islands.includes(id)),
        held = this.held?.id === id;
      if (held) return [id, { x: this.held.x - HELD.w / 2, y: this.held.y - 14, ...HELD }, { held }];
      if (!r) return [id, { x: f.left + (f.w * f.scale) / 2, y: f.top + f.h * f.scale, w: 1, h: 1 }, { gone: true }];
      const shares = r.p.islands.length > 1 ? TABS * f.scale : 0,
        box = at(r);
      return [
        id,
        { ...box, y: box.y + shares, h: box.h - shares },
        { back: r.p.shown !== id && !(this.held && r.p.shown === this.held.id && r.p.islands.find(i => i !== this.held.id) === id) },
      ];
    });
    const slot = this.held && rects.find(r => r.p.islands.includes(this.held.id)),
      shared = rects.filter(r => r.p.islands.length > 1);
    return [
      ...(slot ? [this.slot(at(slot), t)] : []),
      ...out.filter(([, , how]) => !how.held).map(([id, r, how]) => this.card(id, r, how, t)),
      ...shared.map(r => this.names(r, at(r), t)),
      ...out.filter(([, , how]) => how.held).map(([id, r, how]) => this.card(id, r, how, t)),
    ];
  }
  /** Where the one on the mouse would land. */
  slot(r, t) {
    return this.glides(
      div()
        .id("slot")
        .absolute()
        .left(r.x)
        .top(r.y)
        .w(r.w)
        .h(r.h)
        .rounded(ROUND.card)
        .border_2()
        .border_dashed()
        .border_color(t.accent)
        .bg(t.accent + TINT.wash),
    );
  }
  names(r, at, t) {
    return h_flex()
      .id(`names-${r.p.islands.join("-")}`)
      .absolute()
      .left(at.x)
      .top(at.y)
      .h(TABS * 0.8)
      .gap(SPACE.close)
      .children(
        r.p.islands.map(id =>
          h_flex()
            .h_full()
            .px(SPACE.roomy)
            .gap(SPACE.close)
            .items_center()
            .rounded(ROUND.item)
            .bg(id === (this.held?.id ?? r.p.shown) ? t.selected : t.background)
            .text_size(TEXT.body)
            .text_color(t.foreground)
            .child(icon(ABOUT[id].mark, ICON.small, t.muted))
            .child(ABOUT[id].name),
        ),
      );
  }

  /** What is below the cards in the view to arrange in: the islands that aren't there, the layouts as pictures, and the way out. */
  dock(f, t) {
    const away = offered().filter(id => !whereIs(this.now, id)),
      all = layouts(),
      here = all.findIndex(s => alike(possible(s.arr) ?? s.arr, this.now)),
      quiet = legible(t.muted, t, null, { ground: t.chrome });
    const tile = (id, on, tip, fn, inside, name, holds = el => el) =>
      v_flex()
        .flex_none()
        .gap(SPACE.tight)
        .items_center()
        .child(
          holds(
            press(
              div()
                .id(id)
                .relative()
                .w(SMALL.w)
                .h(SMALL.h)
                .rounded(ROUND.item)
                .border_1()
                .border_color(on ? t.accent : t.input)
                .bg(on ? t.accent + TINT.soft : t.background)
                .hover(s => s.border_color(t.accent))
                .tooltip(tip),
              fn,
            ),
          ).children(inside),
        )
        .child(
          div()
            .max_w(SMALL.w + SPACE.normal)
            .truncate()
            .text_size(TEXT.small)
            .text_color(on ? legible(t.accent, t, null, { ground: t.chrome }) : quiet)
            .child(name),
        );
    const middle = (...inside) => h_flex().absolute().inset_0().items_center().justify_center().gap(SPACE.tight).children(inside);
    const missing = id =>
      tile(
        `add-${id}`,
        false,
        `${ABOUT[id].words}\nClick to add it, or drag it to its place`,
        () => {
          this.now = withIsland(this.now, id);
          this.picked = id;
        },
        [middle(icon("plus", ICON.mini, t.positive), icon(ABOUT[id].mark, ICON.large, t.muted))],
        ABOUT[id].name,
        el => el.cursor_grab().on_mouse_down("left", (e, cx) => this.takes(id, e, cx)),
      );
    /** A layout, as small as a stamp. Yours have their buttons over it while the mouse is there. */
    const stamp = (s, i) => {
      const own = i >= READY.length,
        over = own && this.over === s.name;
      return tile(
        `layout-${i}`,
        i === here,
        [s.words ?? s.name, i < 9 ? `Key ${i + 1}` : null].filter(Boolean).join("\n"),
        () => this.choose(s),
        [
          ...rectsOf(s.arr, f.w, f.h).map(r =>
            div()
              .absolute()
              .left(4 + (r.x / f.w) * (SMALL.w - 10))
              .top(4 + (r.y / f.h) * (SMALL.h - 10))
              .w((r.w / f.w) * (SMALL.w - 10))
              .h((r.h / f.h) * (SMALL.h - 10))
              .rounded(ROUND.hair)
              .bg(i === here ? t.accent : t.dim)
              .opacity(r.p.islands.includes("chat") ? 1 : 0.5),
          ),
          ...(over
            ? [
                h_flex()
                  .absolute()
                  .top(2)
                  .right(2)
                  .gap(SPACE.hair)
                  .rounded(ROUND.chip)
                  .bg(t.raised)
                  .child(
                    iconButton(`share-${i}`, "mods/canopy/external.svg", "Save it as a file, to share it", t, (_e, cx) => this.share(s, cx), {
                      size: HEIGHT.chip,
                    }),
                  )
                  .child(closeX(`forget-${i}`, HEIGHT.chip, `Forget ${s.name}`, t, () => forget(s.name))),
              ]
            : []),
        ],
        s.name,
      )
        .id(`stamp-${i}`)
        .when(own, el =>
          el.on_hover((now, cx) => {
            this.over = now ? s.name : this.over === s.name ? null : this.over;
            cx.notify();
          }),
        );
    };
    const line = () => div().flex_none().w(1).h(SMALL.h).bg(t.input);
    return h_flex()
      .absolute()
      .left(0)
      .right(0)
      .top(f.top + f.h * f.scale + 14)
      .h(DOCK)
      .px(SPACE.page)
      .gap(SPACE.page)
      .items_center()
      .justify_center()
      .children(away.length ? [h_flex().flex_none().gap(SPACE.normal).children(away.map(missing)), line()] : [])
      .child(h_flex().gap(SPACE.normal).min_w(0).overflow_x_scroll().id("layouts").children(all.map(stamp)))
      .children(
        this.naming
          ? [
              h_flex()
                .flex_none()
                .gap(SPACE.close)
                .items_center()
                .child(
                  div()
                    .w(150)
                    .child(field("layout-name", this.naming, true, t)),
                )
                .child(button("layout-keep", "Save", "quiet", t, () => this.keepName())),
            ]
          : [
              h_flex()
                .flex_none()
                .gap(SPACE.normal)
                .child(
                  tile(
                    "layout-save",
                    false,
                    "Keep what you see under a name",
                    () => {
                      this.naming = InputState.new({
                        placeholder: "A name for it",
                        value: this.called
                          ? unused(
                              this.called,
                              layouts().map(s => s.name),
                            )
                          : "",
                      });
                      this.called = null;
                      this.naming.focus();
                    },
                    [middle(icon("plus", ICON.normal, quiet))],
                    "Save this",
                  ),
                )
                .child(
                  tile(
                    "layout-open",
                    false,
                    "A layout that somebody shared with you",
                    (_e, cx) => this.take(cx),
                    [middle(icon("folder", ICON.normal, quiet))],
                    "Open a file",
                  ),
                ),
            ],
      )
      .child(line())
      .child(button("arrange-cancel", "Cancel", "quiet", t, (_e, cx) => this.cancel(cx)))
      .child(button("arrange-done", "Done", "main", t, (_e, cx) => this.finish(cx)));
  }
  /** What can be done now, over the cards. */
  hint(f, t) {
    return h_flex()
      .absolute()
      .left(0)
      .right(0)
      .top(f.top + f.h * f.scale + 2)
      .h(HEIGHT.small)
      .items_center()
      .justify_center()
      .text_size(TEXT.small)
      .text_color(legible(t.muted, t, null, { ground: t.chrome }))
      .child(
        this.picked
          ? `${ABOUT[this.picked].name}: the arrow keys move it, Delete puts it away`
          : "Drag a card to where you want it, or click it and use the arrow keys",
      );
  }

  render() {
    const t = theme();
    if (!this.now) return div();
    const f = this.frame();
    const root = div()
      .id("canopy-arranger")
      .relative()
      .size_full()
      .text_color(t.foreground)
      .opacity(this.seen && !this.leaving ? 1 : 0)
      .when(!this.still, el => el.transition("opacity", this.leaving ? FADES : FADES / 2))
      .on_mouse_down("left", (_e, cx) => {
        this.picked = null;
        cx.stop_propagation();
        cx.notify();
      })
      .on_window_mouse_move((e, cx) => {
        if (this.press && e.pressed_button === "left" && !this.held) {
          const { id, x, y } = this.press;
          if (Math.hypot(e.position.x / zoom() - x, e.position.y / zoom() - y) > 5) this.held = { id, x, y };
        }
        this.move(e, cx);
      })
      .on_window_mouse_up("left", (_e, cx) => {
        this.press = null;
        this.drop(cx);
      })
      .child(
        div()
          .absolute()
          .left(0)
          .right(0)
          .bottom(0)
          .top(f.top - 10)
          .bg(t.chrome),
      )
      .children(this.cards(f, t))
      .children(this.mode === "edit" && this.spread ? [this.hint(f, t), this.dock(f, t)] : []);
    if (this.mode === "glide") return root;
    return root
      .on_key_down((e, cx) => this.key(e, cx))
      .children(before(this))
      .child(behind(this));
  }
}
