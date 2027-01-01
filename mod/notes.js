// Sticky notes, one drawer per worktree. Closed, only the ends of a few papers hang into the worktree's card. The drawer comes
// down over the window: peel a paper off the pad, write on it, throw it away when it's done.
import { div } from "gpui-kit";
import { Textarea, TextareaState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props } from "herdr";
import { INK, PAPER, TINT } from "./colors.js";
import { agentName, colorOf, fullName, headerHeight, icon, inNoteFont, moves, openNotes, prefers, press, worktrees } from "./data.js";
import { kept } from "./kept.js";
import { ROUND, TEXT, circle } from "./sizes.js";
import { theme } from "./theme.js";
import { many } from "./words.js";
import { askAgent } from "./work.js";

const HEIGHT = 300,
  SPARE = 20 /* of the drawer, always behind the header */,
  WIDTH = 196,
  SHOWN = 4 /* papers on a card */,
  TALL = 188,
  DROPS = [6, 14, 2, 10, 4, 16]; // the papers don't hang in a straight line
const COLORS = Object.keys(PAPER);
const notesOf = path => kept.notes.get()?.[path] ?? [];

/** The first line of each of a worktree's notes, or null when you don't use notes. */
export const noteLines = w => (prefers("notes") ? notesOf(w.path).map(n => n.text.trim().split("\n")[0]) : null);
/** The papers that hang into a worktree's card, one for each note. Without any there is nothing: the first one is written from the menu on the card. */
export function noteTabs(w) {
  const lines = noteLines(w),
    color = colorOf(w);
  if (!lines?.length) return null;
  return press(
    h_flex()
      .id(`notes-${w.path}`)
      .flex_none()
      .h_full()
      .px(4)
      .gap(2)
      .items_start()
      .hover(s => s.bg(color + TINT.medium))
      .tooltip(
        [
          many(lines.length, "sticky note"),
          ...lines
            .filter(Boolean)
            .slice(0, SHOWN)
            .map(l => `• ${l.slice(0, 60)}`),
        ].join("\n"),
      ),
    (_e, cx) => {
      cx.stop_propagation();
      openNotes(w);
    },
  ).children(
    notesOf(w.path)
      .slice(0, SHOWN)
      .map((n, i) =>
        div()
          .w(8)
          .h(i % 2 ? 11 : 14)
          .rounded_b(ROUND.hair)
          .bg(PAPER[n.color] ?? PAPER.sun),
      ),
  );
}
/** How much room they take on a card. */
export const noteRoom = w => (prefers("notes") ? Math.min(SHOWN, notesOf(w.path).length) * 10 + (notesOf(w.path).length ? 12 : 0) : 0);

export class Notes {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.path = props()?.path ?? "";
    this.down = checking();
    this.gone = null;
    this.fields = new Map();
    this.notes = notesOf(this.path).map(n => ({ ...n }));
    this.notes.forEach(n => this.write(n));
    if (checking()) return;
    this.handle.focus();
    cx.timer.after(20, cx => {
      this.down = true;
      cx.notify();
    });
    cx.timer.every(500, () => this.save()); // not on each key: every part of the window hears of it
  }
  /** Gives a note its text field. */
  write(note) {
    const field = TextareaState.new({ placeholder: "Write it down…", value: note.text });
    field.on("change", () => {
      note.text = field.value();
      this.changed = true;
    });
    this.fields.set(note.id, field);
    return field;
  }
  save() {
    if (!this.changed) return;
    this.changed = false;
    const { [this.path]: _before, ...rest } = kept.notes.get() ?? {};
    kept.notes.set(this.notes.length ? { ...rest, [this.path]: this.notes.map(({ id, color, text }) => ({ id, color, text })) } : rest);
  }
  peel(color, cx) {
    const note = { id: `${Date.now()}`, color, text: "", falling: true };
    this.notes.unshift(note);
    this.changed = true;
    const field = this.write(note);
    cx.timer.after(20, cx => {
      note.falling = false;
      field.focus();
      cx.notify();
    });
    cx.notify();
  }
  /** Throws a note away. The last one can be taken back out of the bin. An empty one is just gone. */
  bin(note, cx) {
    const at = this.notes.indexOf(note);
    note.leaving = true;
    cx.notify();
    cx.timer.after(180, cx => {
      this.notes = this.notes.filter(n => n !== note);
      note.leaving = false;
      this.changed = true;
      this.fields.get(note.id)?.release();
      this.fields.delete(note.id);
      if (note.text.trim()) this.gone = { note, at };
      this.handle.focus();
      cx.notify();
    });
  }
  back(cx) {
    const { note, at } = this.gone;
    this.gone = null;
    this.notes.splice(at, 0, note);
    this.write(note);
    this.changed = true;
    cx.notify();
  }
  close(cx) {
    this.save();
    this.down = false;
    cx.notify();
    cx.timer.after(160, () => closeOverlay(props().overlay));
  }

  paper(note, i, w, t) {
    const color = PAPER[note.color] ?? PAPER.sun,
      small = (id, name, tip, fn) =>
        press(
          h_flex()
            .id(`${id}-${note.id}`)
            .size(22)
            .items_center()
            .justify_center()
            .rounded(ROUND.chip)
            .opacity(0.55)
            .hover(s => s.opacity(1).bg(INK.pencil + TINT.soft))
            .tooltip(tip)
            .child(icon(name, 12, INK.pencil)),
          fn,
        );
    return div()
      .relative()
      .flex_none()
      .w(WIDTH)
      .h(TALL + 18)
      .child(
        v_flex()
          .absolute()
          .left(0)
          .top(note.falling ? -70 : note.leaving ? 60 : DROPS[i % DROPS.length])
          .w(WIDTH)
          .h(TALL)
          .rounded(ROUND.hair)
          .bg(color)
          .shadow_lg()
          .opacity(note.falling || note.leaving ? 0 : 1)
          .when(moves(), el => el.spring("top"))
          .when(moves(), el => el.transition("opacity", 160))
          .child(
            h_flex()
              .flex_none()
              .h(28)
              .pl(8)
              .pr(4)
              .items_center()
              .bg(INK.pencil + TINT.wash)
              .children(
                COLORS.map(c =>
                  press(
                    div()
                      .id(`ink-${c}-${note.id}`)
                      .w(11)
                      .h(11)
                      .mr(4)
                      .rounded(circle(11))
                      .bg(PAPER[c])
                      .border_1()
                      .border_color(INK.pencil + (c === note.color ? TINT.heavy : TINT.soft))
                      .hover(s => s.border_color(INK.pencil))
                      .tooltip("This color"),
                    (_e, cx) => {
                      note.color = c;
                      this.changed = true;
                      cx.notify();
                    },
                  ),
                ),
              )
              .child(div().flex_1())
              .child(
                small("note-ask", "square-pen", `Hand it to ${agentName()}`, (_e, cx) => {
                  if (note.text.trim()) {
                    askAgent(w, note.text.trim());
                    this.close(cx);
                  }
                }),
              )
              .child(small("note-bin", "x", "Done: throw it away", (_e, cx) => this.bin(note, cx))),
          )
          .child(
            inNoteFont(div().flex_1().min_h(0).px(11).py(8).text_size(TEXT.heading).line_height("21px").text_color(INK.pencil)).child(
              Textarea.new(this.fields.get(note.id)).size_full(),
            ),
          ),
      );
  }
  /** The pad: a sheet of each color, to peel off. */
  pad(t) {
    return v_flex()
      .flex_none()
      .w(112)
      .h(TALL)
      .mt(6)
      .gap(6)
      .child(div().text_size(TEXT.small).text_color(t.dim).child("Peel one off"))
      .children(
        COLORS.map(c =>
          press(
            div()
              .id(`pad-${c}`)
              .w(84)
              .h(27)
              .rounded(ROUND.hair)
              .bg(PAPER[c])
              .opacity(0.85)
              .shadow_sm()
              .when(moves(), el => el.transition("width", 140))
              .hover(s => s.w(108).opacity(1))
              .tooltip("New note"),
            (_e, cx) => this.peel(c, cx),
          ),
        ),
      );
  }

  render() {
    const t = theme(),
      w = worktrees().find(w => w.path === this.path);
    const line = w ? colorOf(w) : t.border;
    return div()
      .id("canopy-notes")
      .relative()
      .size_full()
      .track_focus(this.handle)
      .text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          this.close(cx);
          cx.stop_propagation();
        }
      }) // a key that is stopped here is not typed either
      .child(
        div()
          .id("notes-away")
          .absolute()
          .left(0)
          .right(0)
          .top(headerHeight() + HEIGHT)
          .bottom(0)
          .on_click((_e, cx) => this.close(cx)),
      )
      .child(
        div()
          .id("notes-header")
          .absolute()
          .left(0)
          .right(0)
          .top(0)
          .h(headerHeight())
          .on_click((_e, cx) => this.close(cx)),
      )
      .child(
        div()
          .absolute()
          .left(0)
          .right(0)
          .top(headerHeight())
          .h(HEIGHT)
          .overflow_hidden()
          .child(
            v_flex()
              .id("notes-drawer")
              .absolute()
              .left(24)
              .right(24)
              .top(this.down ? -SPARE : -HEIGHT - SPARE)
              .h(HEIGHT + SPARE)
              .pt(SPARE)
              .when(moves(), el => el.transition("top", { duration: 200, easing: "ease-out" }))
              .rounded(ROUND.dialog)
              .border_2()
              .border_color(line)
              .bg(t.popover)
              .child(
                h_flex()
                  .flex_none()
                  .h(42)
                  .pl(18)
                  .pr(10)
                  .gap(8)
                  .items_center()
                  .child(inNoteFont(div().text_size(TEXT.heading)).child("Notes to self"))
                  .child(
                    div()
                      .min_w(0)
                      .truncate()
                      .text_size(TEXT.body)
                      .text_color(t.dim)
                      .child(w ? fullName(w) : ""),
                  )
                  .child(div().flex_1())
                  .when(Boolean(this.gone), el =>
                    el.child(
                      press(
                        h_flex()
                          .id("notes-back")
                          .h(24)
                          .px(10)
                          .items_center()
                          .rounded(circle(24))
                          .text_size(TEXT.small)
                          .bg(t.raised)
                          .hover(s => s.bg(t.hover))
                          .child("Take the last one back out of the bin"),
                        (_e, cx) => this.back(cx),
                      ),
                    ),
                  )
                  .child(
                    press(
                      h_flex()
                        .id("notes-close")
                        .flex_none()
                        .size(28)
                        .items_center()
                        .justify_center()
                        .rounded(ROUND.control)
                        .hover(s => s.bg(t.hover))
                        .tooltip("Slide the drawer back up"),
                      (_e, cx) => this.close(cx),
                    ).child(icon("mods/canopy/up.svg", 18, t.muted)),
                  ),
              )
              .child(
                h_flex()
                  .id("notes-row")
                  .flex_none()
                  .h(TALL + 30)
                  .px(18)
                  .gap(18)
                  .items_start()
                  .overflow_x_scroll()
                  .child(this.pad(t))
                  .children(this.notes.map((n, i) => this.paper(n, i, w, t)))
                  .when(!this.notes.length, el =>
                    el.child(inNoteFont(div().mt(70).ml(20).text_size(TEXT.heading).text_color(t.dim)).child("Nothing to remember here. Lucky you.")),
                  ),
              ),
          ),
      );
  }
}
