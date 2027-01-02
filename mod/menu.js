// The menu behind the three dots on a card, or on the origin for a main checkout. It drops out from under the header, right below them, like the drawer with
// the notes.
// By mouse, or with the arrows and Enter, or by the number of a row.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, notify, props } from "herdr";
import { button } from "./button.js";
import { dot, repoNote } from "./chip.js";
import { checksOpen } from "./checking.js";
import { choices } from "./choices.js";
import { INK, TINT } from "./colors.js";
import {
  colorOf,
  endedOf,
  fullName,
  goTo,
  hold,
  hostName,
  headerHeight,
  isDefault,
  isHome,
  moves,
  openNotes,
  openStack,
  openTests,
  openUrl,
  ownerOf,
  prOf,
  prefers,
  removeWorktree,
  repoOf,
  press,
  stackOf,
  testsOf,
  ticketOf,
  ticketUrl,
  titleOf,
  trackerName,
  worktrees,
  zoomed,
} from "./data.js";
import { busyHomes, goHome, stirring } from "./home.js";
import { kept } from "./kept.js";
import { noteLines } from "./notes.js";
import { legible } from "./palette.js";
import { tile } from "./row.js";
import { ROUND, TEXT } from "./sizes.js";
import { askStop, stackState, stackTab } from "./stack.js";
import { ask } from "./tests.js";
import { theme } from "./theme.js";
import { openPr } from "./work.js";

const WIDTH = 336,
  ROW = 54,
  SPARE = 24; /* of the menu, always behind the header: its spring may swing past */
const OUT = 160; // how long it takes to go

/** What a worktree's menu is made from. Nobody works in a main checkout, so its menu is only about what goes on there, and leads to the other ones. */
export function about(w) {
  const s = stackOf(w),
    app = {
      stack: s && stackState(s, stackTab(w)),
      stoppable: Boolean(s?.running && !s.stopping),
      stopping: Boolean(s?.stopping),
      starting: Boolean(s?.alive && !s.running && !s.stopping),
    };
  if (isHome(w)) {
    const others = busyHomes().filter(o => o.path !== w.path);
    return {
      ...app,
      home: true,
      on: s?.running ? ["stack"] : [],
      doing: stirring(w),
      others: others.map(o => ({ path: o.path, title: titleOf(o), doing: stirring(o) })),
    };
  }
  const pr = prOf(w),
    keys = [...new Set([...(w.tickets ?? []), ...(pr?.tickets ?? [])])];
  return {
    on: prefers("card_icons"),
    tickets: keys.map(k => [k, ticketOf(k)]),
    pr,
    ended: endedOf(w),
    canOpen: Boolean(w.branch) && !isDefault(w) && !ownerOf(w) && hostName(w.repo) !== "the remote",
    ...app,
    tests: testsOf(w),
    stamp: w.stamp,
    notes: noteLines(w),
    tracker: trackerName(),
    host: hostName(w.repo),
    ticketUrl,
  };
}

export class Menu {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.path = props()?.path ?? "";
    this.down = checking();
    this.at = -1;
    this.shown = checking() ? 99 : 0;
    if (checking()) return;
    this.handle.focus();
    this.tell();
    cx.timer.every(700, () => this.tell());
    cx.timer.after(20, cx => {
      this.down = true;
      cx.notify();
    });
    for (let i = 1; i <= 12; i++)
      cx.timer.after(60 + i * 35, cx => {
        this.shown = i;
        cx.notify();
      }); // one row after the other
  }
  /** Says that it is open, for the dots on its card. */
  tell() {
    if (!this.leaving) kept.menu.set({ path: this.path, at: Date.now() });
  }
  get w() {
    return worktrees().find(w => w.path === this.path);
  }
  get rows() {
    return this.w ? choices(about(this.w)) : [];
  }

  close(cx, then) {
    if (this.leaving) return;
    this.leaving = true;
    this.down = false;
    kept.menu.set(null);
    cx.notify();
    // What it opens comes at once; only without that it slides away.
    if (then) {
      closeOverlay(props().overlay);
      then();
    } else cx.timer.after(OUT, () => closeOverlay(props().overlay));
  }
  pick(row, cx) {
    const w = this.w;
    if (!w || !row) return;
    if (row.other) {
      this.path = row.other;
      this.at = -1;
      this.tell();
      return cx.notify();
    }
    if (row.id === "go") return this.close(cx, () => goHome(w));
    // The island Checks has all of it, for the worktree that you are in.
    if (row.id === "stack") return this.close(cx, () => (checksOpen() && !row.go && !isHome(w) ? goTo(w) : openStack(w, row.go)));
    if (row.id === "pull" && !row.url) return this.close(cx, () => openPr(w));
    if (row.id === "notes") return this.close(cx, () => openNotes(w));
    if (row.id === "remove") return this.close(cx, () => removeWorktree(w));
    if (row.id === "tests")
      return this.close(cx, () => {
        if (!checksOpen()) return openTests(w, row.go);
        goTo(w);
        if (row.go && !ownerOf(w) && kept.config.get()?.tests?.[w.repo]?.length) ask(w);
      });
    if (row.url) openUrl(cx, row.url);
    if (row.id === "hold") {
      hold(w);
      notify({ title: `${fullName(w)} is on hold`, body: "Find it under On hold, at the top right.", level: "info", timeout: 5000 });
    }
    this.close(cx);
  }
  /** The button in the app's row. */
  stop(cx) {
    askStop(this.w);
    this.close(cx);
  }
  key(e, cx) {
    const rows = this.rows,
      step = { down: 1, up: -1 }[e.key];
    if (e.key === "escape") this.close(cx);
    else if (step) this.at = (this.at + step + (this.at < 0 && step < 0 ? 1 : 0) + rows.length) % rows.length;
    else if (e.key === "enter") this.pick(rows[this.at], cx);
    else if (/^[1-9]$/.test(e.key))
      this.pick(
        rows.find(r => r.key === Number(e.key)),
        cx,
      );
    else if (e.key === "s" && rows.some(r => r.stop)) this.stop(cx);
    else return;
    cx.notify();
    cx.stop_propagation();
  }

  row(r, i, color, t) {
    const tone = r.tone === "hold" ? INK.hold : r.tone ? t[r.tone] : color,
      fill = r.tone === "hold" ? INK.holdFill : tone + TINT.soft,
      on = this.at === i,
      here = this.shown > i;
    return press(
      h_flex()
        .id(`menu-${r.id}`)
        .relative()
        .h(ROW)
        .px(8)
        .gap(12)
        .items_center()
        .rounded(ROUND.card)
        .left(here ? 0 : -18)
        .opacity(here ? 1 : 0)
        .when(moves(), el => el.transition("left", { duration: 180, easing: "ease-out" }))
        .when(on, el => el.bg(fill))
        .hover(s => s.bg(fill)),
      (_e, cx) => this.pick(r, cx),
    )
      .child(tile(r.icon, tone, { size: 36, fill, line: r.tone === "hold" ? INK.holdLine : tone + TINT.line }))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(1)
          .child(div().truncate().text_size(TEXT.lead).font_semibold().text_color(t.foreground).child(r.title))
          .child(
            div()
              .truncate()
              .text_size(TEXT.small)
              .text_color(legible(t.muted, t, fill))
              .child(r.about),
          ),
      )
      .when(Boolean(r.stop), el =>
        el.child(
          button(
            "menu-stop",
            "Stop",
            "danger",
            t,
            (_e, cx) => {
              cx.stop_propagation();
              this.stop(cx);
            },
            { size: "compact", tip: "Stops the app and everything it started (S)" },
          ),
        ),
      )
      .child(
        h_flex()
          .flex_none()
          .opacity(r.key ? 1 : 0)
          .w(18)
          .h(18)
          .items_center()
          .justify_center()
          .rounded(ROUND.chip)
          .border_1()
          .border_color(t.input)
          .text_size(TEXT.badge)
          .text_color(t.muted)
          .child(String(r.key ?? "")),
      );
  }

  render() {
    const t = theme(),
      w = this.w,
      rows = this.rows,
      color = !w ? t.border : isHome(w) ? t.positive /* like the line that starts there */ : colorOf(w),
      height = SPARE + 34 + rows.length * (ROW + 2) + 8;
    const left = Math.max(8, Math.min(props()?.x ?? 8, (this.wide ?? 1e6) - WIDTH - 8));
    return div()
      .id("canopy-menu")
      .relative()
      .size_full()
      .track_focus(this.handle)
      .text_color(t.foreground)
      .on_size_change((size, cx) => {
        this.wide = zoomed(size).w;
        cx.notify();
      })
      .on_key_down((e, cx) => this.key(e, cx))
      .child(
        div()
          .id("menu-away")
          .absolute()
          .inset_0()
          .on_click((_e, cx) => this.close(cx)),
      )
      .child(
        div()
          .absolute()
          .left(0)
          .right(0)
          .top(headerHeight())
          .bottom(0)
          .overflow_hidden()
          .child(
            div()
              .id("menu-below")
              .absolute()
              .inset_0()
              .on_click((_e, cx) => this.close(cx)),
          )
          .child(
            v_flex()
              .id("menu-sheet")
              .absolute()
              .left(left)
              .top(this.down ? -SPARE : -height - 20)
              .w(WIDTH)
              .h(height)
              .pt(SPARE)
              .px(8)
              .gap(2)
              .when(moves(), el => el.spring("top"))
              .rounded(ROUND.dialog)
              .border_2()
              .border_color(color)
              .bg(t.popover)
              .shadow_lg()
              .child(
                h_flex()
                  .flex_none()
                  .h(34)
                  .px(6)
                  .gap(8)
                  .items_center()
                  .child(dot(color))
                  .child(
                    div()
                      .min_w(0)
                      .truncate()
                      .text_size(TEXT.body)
                      .font_semibold()
                      .text_color(color)
                      .child(w ? titleOf(w) : "This worktree is gone"),
                  )
                  .children(repoNote(w && !w.main ? repoOf(w) : null, t)),
              )
              .children(rows.map((r, i) => this.row(r, i, color, t))),
          ),
      );
  }
}
