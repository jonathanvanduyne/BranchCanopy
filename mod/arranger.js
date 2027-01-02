// The way from one arrangement of the islands to another. The islands become cards with the same on them, which make room for each other, and at the end the real
// ones are in the places where the cards are. Moving the real ones bit by bit would wrap the chat's lines anew at every step. Herdr moves the cards by itself:
// this draws again only when something changes.
//
// It does three things (`mode`): "glide" goes to another arrangement, "drag" has one island on the mouse until it is let go, and "edit" is the view to arrange
// all of them in, with the ones to add and the saved arrangements.
//
// An island on the mouse floats over the place where it would land, almost as large as it would be there, and the others lie around it as they would. It leans
// towards the mouse, as if a rubber band held it: so it moves with every move of the hand, and still says where it goes. That is the dotted place below it.
// What you see is always what you get, and it only depends on where the mouse is: nothing has to be aimed at while it moves.
import { div } from "gpui-kit";
import { InputState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, focused, pickFiles, pickFolder, props, readTextFile, run, writeTextFile } from "herdr";
import {
  GAP,
  ISLANDS,
  RAIL,
  TABS,
  alike,
  barOf,
  caughtBy,
  dragged,
  fitted,
  hiding,
  lineAt,
  nearest,
  nudged,
  placesFor,
  rectsOf,
  removed,
  resized,
  sound,
  visible,
  whereIs,
} from "./arrange.js";
import { button, closeX, iconButton } from "./button.js";
import { TINT } from "./colors.js";
import { Copy } from "./copies.js";
import { frameColor, icon, moves, press, report } from "./data.js";
import { field } from "./field.js";
import {
  ABOUT,
  READY,
  arrangement,
  arrived,
  chose,
  failed,
  forget,
  keep,
  layouts,
  named,
  offered,
  possible,
  remember,
  room,
  same,
  save,
  showing,
  step,
  stillThere,
  topOf,
  unused,
  want,
  withIsland,
  withoutIsland,
  mouseAt,
} from "./islands.js";
import { kept } from "./kept.js";
import { aloud, atRest, before, behind, holdKeys, reach, writeOn } from "./keys.js";
import { legible } from "./palette.js";
import { rule } from "./seam.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT } from "./sizes.js";
import { theme } from "./theme.js";

const GLIDE = { response: 220, damping: 1 }, // nothing bounces. The same for all of them: with another one, a card would begin anew from somewhere else
  SETTLES = 340, // so long until a card stands still
  FADES = 130,
  LATEST = 3000; // Herdr should have the new layout by then
const LIFT = 0.88, // how large the one on the mouse is, of its place
  LOOSE = 220, // so far away from where you took it, the mouse alone says where it goes
  REACH = 120, // how far it can lean out of its place, towards a mouse that is far away
  SMALL = { w: 240, h: 150 }, // one that is about to be put away
  DOCK = 112, // what the view to arrange in has below the cards
  TILE = { w: 74, h: 42 }; // a layout as a picture
const ENDING = ".canopy-layout.json";

/** Between `from` and `to`. Beyond them it only goes a little further: an edge gives way, and isn't a wall. */
const gives = (at, from, to) => (at < from ? from - (from - at) / 5 : at > to ? to + (at - to) / 5 : at);
/** Where a point of the window is among the islands, in the frame `f`. */
const inFrame = (f, x, y) => ({ x: (x - f.left) / f.scale, y: (y - f.top) / f.scale });

/** How far something on a rubber band goes along when it is pulled by `pull`: all the way at first, and less and less. */
const leans = pull => (pull * REACH) / (REACH + Math.abs(pull));

export class Arranger {
  init(_props, cx) {
    aloud();
    const p = props() ?? {};
    this.mode = p.mode ?? "edit";
    this.still = !moves();
    this.now = p.from ?? arrangement(); // what the cards show
    this.was = this.now; // and what there was
    this.steps = []; // what Undo goes back to, in the view to arrange in
    this.seen = false;
    this.held = null;
    this.line = null; // the line between two cards that is on the mouse
    this.marked = []; // what just moved: it has a colored frame until it has arrived
    // Who had the keyboard gets it back: a field on an island, or the chat.
    this.field = p.field ?? null;
    if (this.mode !== "glide") writeOn(null); // who just asked for it has to wait
    this.typed = this.mode === "glide" ? null : focused()?.terminal;
    if (this.mode !== "glide") holdKeys(this, cx);
    if (checking()) return;
    cx.timer.every(1000, () => stillThere(p.overlay));
    this.copies = Object.fromEntries(
      Object.keys(ISLANDS)
        .filter(id => this.mode === "edit" || p.id === id || [this.now, p.to].some(a => a && whereIs(a, id)))
        .map(id => [id, cx.new(Copy, { id })]),
    );
    if (this.mode === "drag") {
      this.lift(p.id, p.grab.x, p.grab.y);
      Object.assign(this.held, p.hand); // a quick hand is somewhere else by now
      this.aim();
      for (const ms of [60, 200, 500])
        cx.timer.after(ms, cx => {
          if (this.released()) this.letGo(cx);
        });
    }
    // The cards are first drawn where the islands are: from there they can move.
    cx.timer.after(16, cx => {
      this.seen = true;
      if (this.mode === "glide") {
        this.marked = Object.keys(ISLANDS).filter(id => visible(p.to, id) && !visible(this.now, id));
        this.land({ n: p.n, arr: p.to }, cx);
      } else if (this.mode === "edit") {
        this.spread = true;
        this.now = hiding(this.now);
      }
      cx.notify();
    });
  }
  close() {
    closeOverlay(props().overlay);
    stillThere(props().overlay, false);
    if (this.field) {
      if (this.mode === "edit" || kept.writing.get() !== this.field) writeOn(this.field);
      return;
    }
    // Not if you went to another worktree in the meantime: that would take you back.
    if (this.typed && focused()?.terminal === this.typed) run("pane.focus", { terminal: this.typed });
  }

  /** The cards go to their last places, and this goes away once the real islands are there. `to`: what `keep` said, or without `n` what there is already. */
  land({ n = null, arr }, cx) {
    const began = Date.now();
    this.landing = true;
    this.held = this.line = null;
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
      if (since < (this.still ? 0 : SETTLES) || (n !== null && !lost && !arrived(n) && since < LATEST)) return cx.timer.after(30, look);
      if (this.still) return this.close();
      this.leaving = true;
      if (this.field && this.mode !== "edit") writeOn(this.field); // before this is gone, or the next key is for the chat
      cx.notify();
      cx.timer.after(FADES + 20, () => this.close());
    };
    cx.timer.after(30, look);
    cx.notify();
  }
  /** Lets go of everything, and keeps the arrangement that shows. */
  finish(cx) {
    if (this.landing) return;
    if (same(this.now, this.mode === "edit" ? hiding(this.was) : this.was)) return this.cancel(cx);
    step(this.was);
    this.land(keep(this.now), cx);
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

  // --- one on the mouse ----------------------------------------------------------------------

  /** Takes an island up. From here on, `base` is how they lay then: every place where it could go is worked out from that. */
  lift(id, x, y) {
    const f = this.frame(),
      at = inFrame(f, x, y);
    this.base = this.now;
    this.f = f;
    this.places = placesFor(this.base, id, f.w, f.h);
    const own = visible(this.base, id) && this.places[0];
    this.shares = placesFor(this.base, id, f.w, f.h, true);
    this.held = {
      id,
      x,
      y,
      from: at,
      // You hold it at its top, and mean its middle. That counts less the further it gets.
      to: own ? { x: own.x + own.w / 2 - at.x, y: own.y + own.h / 2 - at.y } : { x: 0, y: 0 },
    };
    this.aim();
  }
  /** Where the one on the mouse would go now. */
  aim() {
    const { id, x, y, from, to } = this.held,
      f = this.f,
      at = inFrame(f, x, y),
      far = Math.hypot(at.x - from.x, at.y - from.y),
      counts = Math.max(0, 1 - far / LOOSE),
      bar = this.mode === "drag" && barOf(this.base);
    // The card lets go of that slower than the mouse moves, or it would go up while you pull it down.
    this.held.holds = Math.max(0, 1 - far / (LOOSE + 2 * Math.hypot(to.x, to.y)));
    this.off = this.mode === "edit" ? at.y > f.h + SPACE.page / f.scale : bar === "left" ? at.x < -SPACE.normal : bar === "right" && at.x > f.w + SPACE.normal;
    if (this.off) {
      this.spot = null;
      this.now = removed(this.base, id, f.w, f.h);
      return;
    }
    const all = this.shift && this.shares.length ? this.shares : this.places;
    if (!all.length) return;
    const inside = (n, most) => Math.max(0, Math.min(most, n)); // beyond the edge still means the edge
    this.spot = nearest(all, inside(at.x + to.x * counts, f.w), inside(at.y + to.y * counts, f.h), this.spot);
    this.now = this.spot.arr;
  }
  move(e, cx) {
    if (!this.held || this.landing) return;
    if (e.pressed_button !== "left") return this.letGo(cx);
    Object.assign(this.held, mouseAt(e.position));
    this.shift = Boolean(e.modifiers?.shift);
    this.aim();
    cx.notify();
  }
  /** The mouse goes down on a card: once it moves, the card is on it. */
  takes(id, e, cx) {
    cx.stop_propagation();
    this.handle.focus();
    this.press = { id, ...mouseAt(e.position) };
    cx.notify();
  }
  /** Was the button let go before the cards were there? The handle heard it then, and where that was. */
  released() {
    const p = props(),
      up = kept.released.get();
    return this.mode === "drag" && up?.when > p.at ? up : null;
  }
  /** It goes where the mouse was let go, also when that was quicker than the cards. */
  letGo(cx, here) {
    if (!this.held) return;
    const up = this.released() ?? here;
    if (up) {
      Object.assign(this.held, mouseAt(up));
      this.shift = up.shift;
      this.aim();
    }
    this.drop(cx);
  }
  drop(cx) {
    if (!this.held) return;
    const { id } = this.held,
      { base } = this,
      at = whereIs(base, id);
    this.held = null;
    if (this.mode === "drag") this.marked = [id];
    if (this.off) this.now = at && !at.p.hidden ? withoutIsland(base, id) : base; // so that it knows its place
    if (this.mode === "drag") {
      if (at?.p.hidden && !this.off) want(id);
      this.finish(cx);
    } else if (this.now !== base) {
      this.steps.push(base);
      if (this.off) this.picked = null;
    }
    this.off = false;
    cx.notify();
  }

  // --- the view to arrange in ------------------------------------------------------------------

  /** Another arrangement, and the way back to this one. */
  change(arr) {
    if (!arr || JSON.stringify(arr) === JSON.stringify(this.now)) return;
    this.steps.push(this.now);
    this.now = arr;
    if (this.picked && !whereIs(arr, this.picked)) this.picked = null;
  }
  undo() {
    if (!this.steps.length) return;
    this.now = this.steps.pop();
    if (!whereIs(this.now, this.picked)) this.picked = null;
  }
  key(e, cx) {
    const f = this.frame(),
      { key } = e;
    if (this.line) {
      // It is on the mouse: the other keys wait.
      if (key === "escape") {
        this.now = this.line.base;
        this.line = null;
      }
    } else if (this.naming && !this.held) {
      if (key === "escape") this.unname();
      else if (key === "enter") this.keepName();
      else return;
    } else if (key === "escape" && this.held && this.spread) {
      this.now = this.base;
      this.held = this.press = null;
      this.off = false;
    } else if (key === "escape") this.cancel(cx);
    else if (this.mode !== "edit" || this.held) return;
    else if (/^(?:cmd|ctrl)-z$/.test(e.keystroke ?? "")) this.undo();
    else if (!atRest(this.handle))
      return; // the key is for the button that the keyboard is on
    else if (key === "enter") this.finish(cx);
    else if (/^(left|right|up|down)$/.test(key) && this.picked) this.change(nudged(this.now, this.picked, key, f.w, f.h));
    else if ((key === "delete" || key === "backspace") && this.picked) this.change(withoutIsland(this.now, this.picked));
    else if (/^[1-9]$/.test(key) && layouts()[key - 1]) this.choose(layouts()[key - 1]);
    else return;
    cx.notify();
    cx.stop_propagation();
  }
  choose(one) {
    const arr = possible(one.arr),
      r = arr && (room(arr) ?? this.frame()); // with the bar or without, as it will be
    this.change(arr && fitted(arr, r.w, r.h)); // it may have been made in a larger window
    this.picked = null;
    chose(one.name ?? null);
  }
  /** Puts an island there, or away. */
  toggle(id) {
    this.change(whereIs(this.now, id) ? withoutIsland(this.now, id) : withIsland(this.now, id));
    this.picked = whereIs(this.now, id) ? id : null;
  }
  front(id) {
    const to = hiding(this.now);
    whereIs(to, id).p.shown = id;
    this.now = to;
    this.picked = id;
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

  // --- drawing ---------------------------------------------------------------------------------

  glides(el) {
    return this.still ? el : ["left", "top", "width", "height"].reduce((el, what) => el.spring(what, GLIDE), el.transition("opacity", FADES));
  }
  /** An island as a card. `r`: where it is, `back`: behind another one in the same place. */
  card(id, r, { held = false, gone = false, back = false }, t) {
    const edit = this.spread,
      free = edit && !held && !gone && !back,
      on = free && this.picked === id;
    const el = div()
      .id(`card-${id}`)
      .absolute()
      .left(r.x)
      .top(r.y)
      .w(Math.max(1, r.w))
      .h(Math.max(1, r.h))
      .overflow_hidden()
      .rounded(ROUND.card)
      .border_2()
      .border_color(held || on || this.marked.includes(id) ? t.accent : frameColor(t))
      .bg(t.background)
      .opacity(gone || back ? 0 : 1)
      .when(held, el => el.shadow_lg())
      .children(this.copies ? [div().absolute().left(-2).top(-2).w(Math.max(1, r.w)).h(Math.max(1, r.h)).child(this.copies[id])] : []); // prettier-ignore
    if (back || gone) return this.glides(el);
    // Over what is on it: nothing of that can be clicked, and in the view to arrange in the name is what counts.
    const cover = h_flex()
      .id(`cover-${id}`)
      .on_mouse_down("right", (_e, cx) => cx.stop_propagation())
      .absolute()
      .inset_0()
      .items_center()
      .justify_center()
      .when(edit, el =>
        el
          .child(
            div()
              .absolute()
              .inset_0()
              .bg(t.background)
              .opacity(held ? 0.35 : 0.6),
          )
          .child(this.label(id, held || on, t)),
      );
    return this.glides(el)
      .child(
        free
          ? (this.press || this.line ? cover : cover.tooltip(ABOUT[id].words)).cursor_grab().on_mouse_down("left", (e, cx) => {
              this.picked = id;
              this.takes(id, e, cx);
            })
          : cover.on_mouse_down("left", (_e, cx) => cx.stop_propagation()),
      )
      .children(
        free
          ? [
              div()
                .absolute()
                .top(SPACE.normal)
                .right(SPACE.normal)
                .rounded(ROUND.item)
                .border_1()
                .border_color(t.outline)
                .bg(t.popover ?? t.raised)
                .child(
                  iconButton(`card-away-${id}`, "minus", `Put ${ABOUT[id].name} away`, t, () => this.change(withoutIsland(this.now, id)), {
                    size: HEIGHT.small,
                    color: t.muted,
                    over: t.hover,
                  }),
                ),
            ]
          : [],
      );
  }
  /** What an island is called, in the middle of its card. */
  label(id, on, t) {
    return h_flex()
      .relative()
      .px(SPACE.page)
      .py(SPACE.normal)
      .gap(SPACE.roomy)
      .items_center()
      .rounded(ROUND.dialog)
      .border_1()
      .border_color(on ? t.accent : t.outline)
      .bg(t.popover ?? t.raised)
      .shadow_lg()
      .child(icon(ABOUT[id].mark, ICON.large, on ? t.accent : t.muted))
      .child(div().text_size(TEXT.heading).font_semibold().text_color(t.foreground).child(ABOUT[id].name));
  }
  cards(f, t) {
    const rects = rectsOf(this.now, f.w, f.h),
      shared = rects.filter(r => r.p.islands.length > 1),
      all = Object.keys(ISLANDS).filter(id => whereIs(this.was, id) || whereIs(this.now, id) || this.held?.id === id);
    const at = r => {
      const names = r.p.islands.length > 1 ? TABS * f.scale : 0;
      return { x: f.left + r.x * f.scale, y: f.top + r.y * f.scale + names, w: r.w * f.scale, h: r.h * f.scale - names };
    };
    const out = all.map(id => {
      const r = rects.find(r => r.p.islands.includes(id)),
        held = this.held?.id === id;
      if (held && !r) return [id, { x: Math.min(this.held.x - SMALL.w / 2, f.x + f.w + RAIL - SMALL.w), y: this.held.y - SPACE.button, ...SMALL }, { held }];
      if (!r) return [id, { x: f.left + (f.w * f.scale) / 2 - 60, y: f.top + f.h * f.scale, w: 120, h: 60 }, { gone: true }];
      const whole = at(r);
      if (!held) return [id, whole, { back: r.p.shown !== id }];
      // Its middle is in the middle of its place, and leans towards the mouse. It counts from where you hold it at first, or it would jump when you take it up.
      const { x, y, to, holds } = this.held,
        w = whole.w * LIFT,
        h = whole.h * LIFT;
      const along = (mouse, start, size, own, first, room) => {
        const at = start + (size - own) / 2 + leans(mouse - start - size / 2);
        return gives(at, first, first + room - own);
      };
      return [
        id,
        {
          x: along(x + to.x * holds * f.scale, whole.x, whole.w, w, f.left, f.w * f.scale),
          y: along(y + to.y * holds * f.scale, whole.y, whole.h, h, f.top, f.h * f.scale),
          w,
          h,
        },
        { held },
      ];
    });
    const place = rects.find(r => r.p.islands.includes(this.held?.id));
    const draw = which => out.filter(([, , how]) => which(how)).map(([id, r, how]) => this.card(id, r, how, t));
    return [
      ...draw(how => how.back || how.gone),
      ...draw(how => !how.back && !how.gone && !how.held),
      ...shared.map(r => this.names(r, { x: f.left + r.x * f.scale, y: f.top + r.y * f.scale }, t)),
      ...(place ? [this.place(at(place), t)] : []),
      ...draw(how => how.held),
    ];
  }
  /** Where the one on the mouse would land. */
  place(r, t) {
    const el = div()
      .id("landing")
      .absolute()
      .left(r.x)
      .top(r.y)
      .w(r.w)
      .h(r.h)
      .rounded(ROUND.card)
      .border_2()
      .border_dashed()
      .border_color(t.accent)
      .bg(t.accent + TINT.wash);
    return this.glides(el);
  }
  /** The lines between the cards, in the view to arrange in: drag one to resize what is beside it. */
  lines(f, t) {
    const rects = rectsOf(this.now, f.w, f.h),
      wide = GAP * f.scale,
      on = this.line,
      all = rects.slice(1).map((r, i) => {
        const below = rects[i].col === r.col;
        return { r, below, at: below ? { col: r.col, row: r.row } : { col: r.col }, name: `line-${r.col}-${below ? r.row : ""}` };
      });
    if (!all.some(line => line.name === this.near)) this.near = null; // it went from under the mouse
    return all.map(({ r, below, at, name }) => {
      const held = on?.name === name;
      const hit = h_flex()
        .id(name)
        .absolute()
        .items_center()
        .justify_center()
        .left(f.left + r.x * f.scale - (below ? 0 : wide))
        .top(f.top + (below ? r.y * f.scale - wide : 0))
        .w(below ? r.w * f.scale : wide)
        .h(below ? wide : f.h * f.scale)
        .on_hover((over, cx) => {
          this.near = over ? name : this.near === name ? null : this.near;
          cx.notify();
        })
        .on_mouse_down("left", (e, cx) => this.grasp(name, at, e, cx));
      const lit = held || (!on && this.near === name);
      return this.glides(below ? hit.cursor_row_resize() : hit.cursor_col_resize()).child(rule(!below, lit, held && on.why, t));
    });
  }
  /** The mouse goes down on a line between two cards. */
  grasp(name, at, e, cx) {
    cx.stop_propagation();
    if (this.landing) return;
    this.handle.focus();
    const f = this.frame(),
      from = lineAt(this.now, at, f.w, f.h);
    if (!from) return;
    this.line = {
      name,
      from,
      base: this.now,
      by: 0,
      scale: f.scale,
      ...mouseAt(e.position),
    };
    cx.notify();
  }
  /** That line goes where the mouse is. */
  pull(e, cx) {
    const { from, base, scale, x, y } = this.line;
    if (e.pressed_button !== "left") return this.release(cx);
    const to = mouseAt(e.position),
      { by, why } = caughtBy(from, (from.row === undefined ? to.x - x : to.y - y) / scale);
    if (by === this.line.by && why === this.line.why) return;
    Object.assign(this.line, { by, why });
    const sizes = by => JSON.stringify(dragged(from, by));
    this.now = sizes(by) === sizes(0) ? base : resized(base, from, by);
    cx.notify();
  }
  release(cx) {
    const { now } = this,
      { base } = this.line;
    this.line = null;
    this.now = base;
    this.change(now);
    cx.notify();
  }
  /** The names over a place that several share. In the view to arrange in, a click brings one to the front, and each can be dragged out. */
  names(r, at, t) {
    const edit = this.spread;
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
            .id(`name-${id}`)
            .h_full()
            .px(SPACE.roomy)
            .gap(SPACE.close)
            .items_center()
            .rounded(ROUND.item)
            .bg(id === r.p.shown ? t.selected : t.background)
            .text_size(TEXT.body)
            .text_color(t.foreground)
            .when(edit, el =>
              el
                .cursor_grab()
                .hover(s => s.bg(t.hover))
                .on_mouse_down("left", (e, cx) => {
                  this.front(id);
                  this.takes(id, e, cx);
                }),
            )
            .child(icon(ABOUT[id].mark, ICON.small, t.muted))
            .child(ABOUT[id].name),
        ),
      );
  }

  /** What is below the cards in the view to arrange in: all islands, to put there or away, the layouts as pictures, and the way out. Nothing in it moves. */
  dock(f, t) {
    const all = layouts().map(s => ({ ...s, arr: possible(s.arr) ?? s.arr })),
      here = showing(all, this.now),
      quiet = legible(t.muted, t, null, { ground: t.chrome }),
      wide = f.w > 1100 ? TILE.w : 56;
    const tile = (id, on, tip, fn, inside, name, { w = TILE.w, holds = el => el } = {}) =>
      holds(
        press(
          reach(
            v_flex()
              .id(id)
              .flex_none()
              .p(SPACE.tight)
              .gap(SPACE.tight)
              .items_center()
              .rounded(ROUND.control)
              .hover(s => s.bg(t.hover))
              .tooltip(tip),
            t,
            { say: tip, line: false },
          ),
          fn,
        ),
      )
        .child(
          div()
            .relative()
            .w(w)
            .h(TILE.h)
            .rounded(ROUND.item)
            .border_1()
            .border_color(on ? t.accent : t.input)
            .bg(on ? t.accent + TINT.soft : t.background)
            .children(inside),
        )
        .child(
          div()
            .max_w(w)
            .truncate()
            .text_size(TEXT.small)
            .text_color(on ? legible(t.accent, t, null, { ground: t.chrome }) : quiet)
            .child(name),
        );
    const middle = (...inside) => h_flex().absolute().inset_0().items_center().justify_center().gap(SPACE.tight).children(inside);
    const island = id => {
      const there = Boolean(whereIs(this.now, id)) && !(this.off && this.held?.id === id);
      return tile(
        `island-${id}`,
        there,
        there ? `${ABOUT[id].words}\nClick to put it away` : `${ABOUT[id].words}\nClick to add it, or drag it to its place`,
        () => this.toggle(id),
        [middle(icon(there ? "check" : "plus", ICON.mini, there ? t.accent : t.positive), icon(ABOUT[id].mark, ICON.large, there ? t.accent : t.muted))],
        ABOUT[id].name,
        { w: wide, holds: el => (there ? el : el.cursor_grab().on_mouse_down("left", (e, cx) => this.takes(id, e, cx))) },
      );
    };
    /** A layout, as small as a stamp, with a sign for each island. Yours have their buttons over it while the mouse is there. */
    const stamp = (s, i) => {
      const own = i >= READY.length,
        over = own && this.over === s.name;
      return tile(
        `layout-${i}`,
        i === here,
        [s.words ?? s.name, i < 9 ? `Key ${i + 1}` : null].filter(Boolean).join("\n"),
        () => this.choose(s),
        [
          ...rectsOf(s.arr, f.w, f.h).map(r => {
            const w = (r.w / f.w) * (TILE.w - 10),
              h = (r.h / f.h) * (TILE.h - 10);
            return h_flex()
              .absolute()
              .left(4 + (r.x / f.w) * (TILE.w - 10))
              .top(4 + (r.y / f.h) * (TILE.h - 10))
              .w(w)
              .h(h)
              .items_center()
              .justify_center()
              .rounded(ROUND.hair)
              .bg(i === here ? t.accent + TINT.strong : t.raised)
              .children(w > 13 && h > 10 ? [icon(ABOUT[r.p.shown].mark, 10, i === here ? t.accent : t.muted)] : []);
          }),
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
                  .child(
                    closeX(`forget-${i}`, HEIGHT.chip, `Forget ${s.name}`, t, () => {
                      this.gone = { one: s, at: i - READY.length };
                      forget(s.name);
                    }),
                  ),
              ]
            : []),
        ],
        s.name,
      ).when(own, el =>
        el.on_hover((now, cx) => {
          this.over = now ? s.name : this.over === s.name ? null : this.over;
          cx.notify();
        }),
      );
    };
    // One that you forgot stays as an empty place, until this closes or you forget another.
    const back = () =>
      tile(
        "layout-back",
        false,
        `Bring ${this.gone.one.name} back`,
        () => {
          remember(this.gone.one, this.gone.at);
          this.gone = null;
        },
        [middle(icon("mods/canopy/back.svg", ICON.normal, quiet))],
        "Bring back",
      );
    const stamps = all.map(stamp);
    if (this.gone) stamps.splice(READY.length + this.gone.at, 0, back());
    const line = () => div().flex_none().w(1).h(TILE.h).bg(t.input);
    return h_flex()
      .id("canopy-dock")
      .absolute()
      .left(0)
      .right(0)
      .top(f.top + f.h * f.scale + 20)
      .h(DOCK - 12)
      .px(SPACE.page)
      .gap(SPACE.wide)
      .items_center()
      .justify_center()
      .child(h_flex().flex_none().gap(SPACE.hair).children(offered().map(island)))
      .child(line())
      .child(h_flex().id("layouts").min_w(0).gap(SPACE.hair).overflow_x_scroll().children(stamps))
      .child(line())
      .child(
        h_flex()
          .flex_none()
          .w(2 * wide + 20)
          .gap(SPACE.hair)
          .items_center()
          .children(
            this.naming
              ? [
                  div()
                    .flex_1()
                    .min_w(0)
                    .child(field("layout-name", this.naming, true, t)),
                  button("layout-keep", "Save", "quiet", t, () => this.keepName()),
                ]
              : [
                  tile(
                    "layout-save",
                    false,
                    "Keep what you see under a name",
                    () => {
                      aloud(); // or it could be a field that nobody can write in
                      this.naming = InputState.new({ placeholder: "Its name", value: this.called ? unused(this.called, layouts().map(s => s.name)) : "" }); // prettier-ignore
                      this.called = null;
                      this.naming.focus();
                    },
                    [middle(icon("plus", ICON.normal, quiet))],
                    "Save this",
                    { w: wide },
                  ),
                  tile("layout-open", false, "A layout that somebody shared with you", (_e, cx) => this.take(cx), [middle(icon("folder", ICON.normal, quiet))], "Open a file", { w: wide }), // prettier-ignore
                ],
          ),
      )
      .child(line())
      .child(
        h_flex()
          .flex_none()
          .gap(SPACE.normal)
          .items_center()
          .child(
            iconButton("arrange-undo", "mods/canopy/back.svg", this.steps.length ? "Undo" : "Nothing to undo yet", t, () => this.undo(), {
              size: HEIGHT.control,
              color: this.steps.length ? t.foreground : t.dim,
              over: t.hover,
            }),
          )
          .child(button("arrange-cancel", "Cancel", "quiet", t, (_e, cx) => this.cancel(cx)))
          .child(button("arrange-done", "Done", "main", t, (_e, cx) => this.finish(cx))),
      );
  }
  /** What can be done now. */
  get words() {
    if (this.off) {
      const at = whereIs(this.base, this.held.id),
        goes = at && !at.p.hidden && this.now !== this.base; // the last one stays
      return goes ? `Let go to put ${ABOUT[this.held.id].name} away` : "Let go to leave it as it was";
    }
    if (this.held) {
      if (this.shift) return "Let go to share this place";
      const share = this.shares.length ? "Hold Shift to share a place" : null,
        none = this.places.every(p => alike(p.arr, this.base)) ? "There is no room for it anywhere else in this window" : null;
      return [none ?? share, "Escape leaves it where it was"].filter(Boolean).join("   ·   ");
    }
    if (this.line) return { even: "Both the same size", beside: "In line with the one beside it" }[this.line.why] ?? "Escape puts the line back";
    return this.picked
      ? `${ABOUT[this.picked].name}: the arrow keys move it, Delete puts it away`
      : "Drag a card to move it, or the line between two to resize them   ·   Click a card to use the arrow keys";
  }
  hint(f, t) {
    const edit = this.mode === "edit";
    return h_flex()
      .absolute()
      .left(0)
      .right(0)
      .when(edit, el => el.top(f.top + f.h * f.scale + 4))
      .when(!edit, el => el.bottom(SPACE.page + SPACE.roomy))
      .h(HEIGHT.small)
      .items_center()
      .justify_center()
      .child(
        h_flex()
          .h_full()
          .px(SPACE.button)
          .items_center()
          .rounded(ROUND.control)
          .text_size(TEXT.small)
          .when(!edit, el =>
            el
              .bg(t.popover ?? t.raised)
              .border_1()
              .border_color(t.outline)
              .shadow_lg(),
          )
          .text_color(this.off ? legible(t.warning, t, null, { ground: t.chrome }) : legible(t.muted, t, null, { ground: t.chrome }))
          .child(this.words),
      );
  }

  render() {
    aloud();
    const t = theme();
    if (!this.now) return div();
    const f = this.frame();
    const root = div()
      .id("canopy-arranger")
      .relative()
      .size_full()
      .text_color(t.foreground)
      .opacity(this.seen && !this.leaving ? 1 : 0)
      .when(this.leaving && !this.still, el => el.transition("opacity", FADES))
      .on_mouse_down("left", (_e, cx) => {
        this.picked = null;
        if (this.mode !== "glide") this.handle.focus();
        cx.stop_propagation();
        cx.notify();
      })
      .on_window_mouse_move((e, cx) => {
        if (this.press && e.pressed_button === "left" && !this.held) {
          const { id, x, y } = this.press,
            to = mouseAt(e.position);
          if (Math.hypot(to.x - x, to.y - y) > 5) this.lift(id, x, y);
        }
        if (this.line) this.pull(e, cx);
        else this.move(e, cx);
      })
      .on_window_mouse_up("left", (e, cx) => {
        this.press = null;
        if (this.line) return this.release(cx);
        this.letGo(cx, { x: e.position.x, y: e.position.y, shift: Boolean(e.modifiers?.shift) });
      })
      .when(this.mode === "edit", el => {
        // The header waits: what is arranged here comes first.
        const shade = div()
          .absolute()
          .left(0)
          .right(0)
          .top(0)
          .h(f.top)
          .bg(t.chrome)
          .opacity(this.spread ? 0.6 : 0);
        return el.child(this.still ? shade : shade.transition("opacity", FADES));
      })
      .child(
        div()
          .absolute()
          .left(0)
          .right(0)
          .bottom(0)
          .top(f.top - SPACE.roomy)
          .bg(t.chrome),
      )
      // First, so that Tab goes from here to the buttons.
      .children(this.mode === "glide" ? [] : before(this))
      .children(this.cards(f, t))
      .children(this.spread && !this.held && !this.landing ? this.lines(f, t) : [])
      .children(this.spread ? [this.hint(f, t), this.dock(f, t)] : this.held ? [this.hint(f, t)] : []);
    if (this.mode === "glide") return root;
    return (
      root
        .on_key_down((e, cx) => this.key(e, cx))
        // Herdr closes a dialog by itself when Escape is pressed: at once, also when only a card or a name was to be put back.
        .on_action("overlay.close", (_e, cx) => this.key({ key: "escape" }, { notify: () => cx.notify(), timer: cx.timer, stop_propagation() {} }))
        .on_modifiers_changed((e, cx) => {
          if (!this.held || this.landing) return;
          this.shift = Boolean(e.modifiers.shift);
          this.aim();
          cx.notify();
        })
        .child(behind(this))
    );
  }
}
