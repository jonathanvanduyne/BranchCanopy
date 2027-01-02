// The viewer's text editor. Herdr's own editor does the editing (cursor, typing, selecting, undo, copy), with its text
// invisible: the same text is drawn over it with the colors of the review and the indent rainbow, which Herdr's editor
// lacks (it has no colors for TypeScript and JSX). Both stand still at full height; what moves is the box around them.
import { div } from "gpui-kit";
import { Editor, EditorState, h_flex } from "gpui-base";
import { settings } from "herdr";
import { INK, RAINBOW, TINT } from "./colors.js";
import { PAD, TAB, carry, drawable, tabbed } from "./columns.js";
import { mono, prefers, zoomed } from "./data.js";
import { indentOf, stepOf } from "./indent.js";
import { writes } from "./keys.js";
import { ROUND } from "./sizes.js";
import { colors, editorSyntax, highlightJob, highlightStep, renderLine } from "./syntax.js";
import { theme } from "./theme.js";

const BAR = 10;
/** What Herdr's own editor calls a language of ours, where a file's ending doesn't tell it. */
const NATIVE = { js: "js", json: "json", html: "html", toml: "yaml" };
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

export class CodeEditor {
  /** `changed(cx)` is called when the user edits. */
  constructor(changed) {
    this.changed = changed;
    this.size = { w: 0, h: 0 };
    this.x = this.y = 0;
  }

  get font() {
    return prefers("code_size");
  }
  /** Sizes in the app's own pixels. A row is a whole number of window pixels, as the editor rounds it. */
  measure() {
    const zoom = settings().zoom || 1,
      font = this.font;
    return { font, row: Math.round(Math.ceil(font * 1.5) * zoom) / zoom, char: this.char ?? font * 0.6, pad: PAD / zoom, tab: TAB / zoom };
  }

  open(text, lang, ext, readonly, cx) {
    this.close();
    const m = this.measure(),
      zoom = settings().zoom || 1,
      lines = text.split("\n");
    this.lang = lang;
    this.text = text;
    this.mark = null;
    this.x = this.y = 0;
    this.seen = null;
    this.drag = null;
    this.colored = false;
    this.plain = !drawable(lines, m.char * zoom);
    const rows = lines.map(text => ({ kind: " ", text })),
      tabs = lines.filter(l => l[0] === "\t").length,
      hard = tabs > lines.filter(l => l.startsWith("  ")).length;
    this.step = stepOf(rows);
    this.code = EditorState.new({
      value: text,
      readonly,
      font_family: mono(),
      font_size: m.font,
      tab_size: hard ? clamp(Math.round(TAB / (m.char * zoom)), 1, 16) : this.step,
      hard_tabs: hard,
      folding: false,
      ...(this.plain ? { language: NATIVE[lang] ?? ext, syntax: editorSyntax(theme()) } : { language: "txt", line_numbers: false }),
    });
    this.code.on("change", (_e, cx) => {
      const now = this.code?.value();
      if (now === undefined || now === this.text) return;
      this.mark = null;
      this.take(now, cx);
      this.changed(cx);
      cx.notify();
    });
    const { code } = this;
    for (const event of ["focus", "blur"]) code.on(event, () => writes("editor", code, event === "focus"));
    this.lines = null;
    this.take(text, cx);
  }
  close() {
    if (this.code) writes("editor", this.code, false);
    this.code?.release();
    this.code = null;
    this.lines = null;
  }

  /** Other text for the same file, from outside: the cursor and the view stay where they were. */
  replace(text, cx) {
    const { start, end } = this.code.selected_range(),
      y = this.y;
    this.text = text;
    this.code.set_value(text);
    this.take(text, cx);
    try {
      this.code.set_selected_range({ start: Math.min(start, text.length), end: Math.min(end, text.length) });
    } catch {
      /* would land inside a character */
    }
    this.seen = this.code.selected_range();
    this.y = y;
    this.move(0, 0);
  }

  /** Lines, and their colors: at once where nothing changed, the rest in small steps. */
  take(text, cx) {
    this.text = text;
    if (this.plain) return;
    const lines = text.split("\n"),
      kept = this.lines ? carry(this.lines, lines, this.spans) : { spans: lines.map(() => []) };
    if (this.lines && lines.length - kept.top - kept.end <= 40) {
      // a guess for the edited lines, from themselves alone
      const part = lines.slice(kept.top, lines.length - kept.end).map(text => ({ kind: "+", text }));
      (highlightStep(highlightJob(part, this.lang), 5) ?? []).forEach((s, i) => {
        kept.spans[kept.top + i] = s;
      });
    }
    this.lines = lines;
    this.spans = kept.spans;
    this.starts = [0];
    this.longest = 0;
    for (const l of lines) {
      this.starts.push(this.starts[this.starts.length - 1] + l.length + 1);
      this.longest = Math.max(this.longest, l.length + 4 * (l.split("\t").length - 1));
    }
    cx.spawn(async cx => {
      if (this.colored) await cx.sleep(120); // not on every key
      const job =
        this.lines === lines &&
        highlightJob(
          lines.map(text => ({ kind: "+", text })),
          this.lang,
        );
      for (let done = null; job && !done && this.lines === lines;) {
        done = highlightStep(job, 8);
        if (done) {
          this.spans = done;
          this.colored = true;
          cx.notify();
        } else await cx.sleep(1);
      }
    });
  }

  /** The furthest the view can go: a few empty rows after the last line, some room after the longest. */
  reach() {
    const m = this.measure();
    return { x: Math.max(0, this.wide(m) - this.width(m)), y: Math.max(0, (this.lines.length + 3) * m.row - this.size.h) };
  }
  gutter(m) {
    return Math.ceil(Math.max(2, String(this.lines.length).length) * m.char) + 20;
  }
  width(m) {
    return Math.max(0, this.size.w - this.gutter(m));
  }
  wide(m) {
    return m.pad + (this.longest + 8) * m.char;
  }
  move(dx, dy) {
    if (this.plain || !this.lines) return;
    const most = this.reach();
    this.x = clamp(this.x + dx, 0, most.x);
    this.y = clamp(this.y + dy, 0, most.y);
  }

  lineOf(at) {
    let low = 0,
      high = this.lines.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.starts[mid] <= at) low = mid;
      else high = mid - 1;
    }
    return low;
  }
  /** Follows the cursor, or the moving end of a selection, out of view. Called often; does nothing while it stands still. */
  follow(cx) {
    if (!this.code || this.plain || !this.lines) return;
    const now = this.code.selected_range(),
      was = this.seen;
    if (was && was.start === now.start && was.end === now.end) return;
    this.seen = now;
    if (!was) return;
    const m = this.measure(),
      at = now.end !== was.end ? now.end : now.start,
      line = this.lineOf(at),
      x = m.pad + this.across(line, at - this.starts[line], m),
      y = line * m.row;
    const { x: x0, y: y0 } = this,
      w = this.width(m);
    if (y < this.y) this.y = y;
    else if (y + 2 * m.row > this.y + this.size.h) this.y = y + 2 * m.row - this.size.h;
    if (x - 3 * m.char < this.x) this.x = x - 3 * m.char;
    else if (x + 4 * m.char > this.x + w) this.x = x + 4 * m.char - w;
    this.move(0, 0);
    if (this.x !== x0 || this.y !== y0) cx.notify();
  }
  across(line, col, m) {
    return tabbed(this.lines[line].slice(0, col), [], m.tab, m.char).reduce((x, p) => x + (p.width ?? p.text.length * m.char), 0);
  }

  /** The cursor's line, counted from 1. */
  get row() {
    const at = this.code.selected_range().end;
    return this.lines ? this.lineOf(at) + 1 : this.text.slice(0, at).split("\n").length;
  }
  /** Puts a line (from 1) in the middle and the cursor on it. */
  go(line) {
    const lines = this.lines ?? this.text.split("\n"),
      n = clamp(line, 1, lines.length);
    const at = lines.slice(0, n - 1).reduce((sum, l) => sum + l.length + 1, 0);
    this.code.set_selected_range({ start: at, end: at });
    this.seen = this.code.selected_range();
    this.mark = n;
    if (this.plain) {
      this.code.focus();
      return;
    }
    const m = this.measure();
    this.x = 0;
    this.y = (n - 1) * m.row - (this.size.h - m.row) / 2;
    this.move(0, 0);
  }

  bars(t, m, most) {
    const w = this.width(m),
      h = this.size.h,
      tall = h + most.y,
      wide = w + most.x,
      out = [];
    const bar = (id, on, long, all, axis, el, thumb) => {
      const size = Math.max(28, (long * long) / all),
        room = long - size,
        at = most[axis] ? (this[axis] / most[axis]) * room : 0;
      out.push(
        thumb(
          el
            .id(id)
            .absolute()
            .on_mouse_down("left", (e, cx) => {
              cx.stop_propagation();
              const p = e.local_position?.[axis] / (settings().zoom || 1) || 0;
              if (p < at || p > at + size) {
                this[axis] = ((p - size / 2) / room) * most[axis];
                this.move(0, 0);
              }
              this.drag = { axis, from: e.position[axis], at: this[axis], per: most[axis] / room / (settings().zoom || 1) };
              cx.notify();
            }),
          div()
            .absolute()
            .rounded(ROUND.hair)
            .bg((on ? t.muted : t.dim) + (on ? TINT.bar : TINT.line))
            .hover(s => s.bg(t.muted + TINT.bar)),
          at,
          size,
        ),
      );
    };
    if (most.y)
      bar("editor-down", this.drag?.axis === "y", h, tall, "y", div().top(0).right(0).w(BAR).h(h), (el, th, at, size) =>
        el.child(th.left(2).w(6).top(at).h(size)),
      );
    if (most.x)
      bar("editor-across", this.drag?.axis === "x", w, wide, "x", div().left(this.gutter(m)).bottom(0).h(BAR).w(w), (el, th, at, size) =>
        el.child(th.top(2).h(6).left(at).w(size)),
      );
    return out;
  }

  line(n, m, c, rainbow) {
    const text = this.lines[n].replace(/\r$/, ""),
      spans = this.spans[n] ?? [],
      band = (el, level) => (rainbow && level !== null ? el.bg(RAINBOW[level % RAINBOW.length]) : el);
    if (text.includes("\t"))
      return tabbed(text, spans, m.tab, m.char).flatMap(p =>
        p.text === undefined ? [band(div().flex_none().h(m.row).w(p.width), p.level)] : renderLine(div, p.text, p.spans, c),
      );
    if (!rainbow) return renderLine(div, text, spans, c);
    const { levels, rest, spans: left } = indentOf(text, spans, this.step);
    return [
      ...levels.map((s, i) =>
        band(
          div()
            .flex_none()
            .h(m.row)
            .w(s.length * m.char),
          i,
        ),
      ),
      ...renderLine(div, rest, left, c),
    ];
  }

  render(t) {
    const m = this.measure();
    if (this.plain) return Editor.new(this.code).font_family(mono()).text_size(m.font).flex_1().min_h(0);
    const c = colors(t),
      rainbow = prefers("indent_rainbow"),
      count = this.lines.length,
      gutter = this.gutter(m),
      most = this.reach();
    const from = clamp(Math.floor(this.y / m.row) - 2, 0, count),
      to = Math.min(count, Math.ceil((this.y + Math.max(this.size.h, 900)) / m.row) + 2);
    const shown = Array.from({ length: to - from }, (_, i) => from + i),
      at = n =>
        div()
          .absolute()
          .top(n * m.row - this.y)
          .h(m.row)
          .line_height(`${m.row}px`)
          .whitespace_nowrap();
    const mark =
      this.mark &&
      div()
        .absolute()
        .left(0)
        .right(0)
        .top((this.mark - 1) * m.row - this.y)
        .h(m.row)
        .bg(t.accent + TINT.medium);
    return (
      div()
        .id("editor")
        .flex_1()
        .min_h(0)
        .relative()
        .overflow_hidden()
        .font_family(mono())
        .text_size(m.font)
        .on_size_change((size, cx) => {
          this.size = zoomed(size);
          this.move(0, 0);
          cx.notify();
        })
        .on_mouse_move((e, cx) => {
          if (!this.drag) return;
          const d = this.drag;
          if (e.pressed_button !== "left") this.drag = null;
          else {
            this[d.axis] = d.at + (e.position[d.axis] - d.from) * d.per;
            this.move(0, 0);
          }
          cx.notify();
        })
        .on_window_mouse_up("left", (_e, cx) => {
          if (this.drag) {
            this.drag = null;
            cx.notify();
          }
        })
        .child(
          div()
            .absolute()
            .left(gutter)
            .right(0)
            .top(0)
            .bottom(0)
            .overflow_hidden()
            // A little more line height than a whole pixel, so the editor's rounding down lands on the row.
            .child(
              div()
                .absolute()
                .top(-this.y)
                .left(-this.x)
                .w(Math.max(this.width(m), this.wide(m) + 40 * m.char))
                .h(Math.max(this.size.h, (count + 3) * m.row) + 200)
                .child(
                  Editor.new(this.code)
                    .font_family(mono())
                    .text_size(m.font)
                    .line_height(`${m.row + 0.02}px`)
                    .text_color(INK.clear)
                    .size_full(),
                ),
            )
            .child(
              div()
                .absolute()
                .inset_0()
                .children(
                  shown.map(n =>
                    at(n)
                      .flex()
                      .left(m.pad - this.x)
                      .children(this.line(n, m, c, rainbow)),
                  ),
                ),
            ),
        )
        .when(Boolean(mark), el => el.child(mark))
        .child(
          div()
            .absolute()
            .left(0)
            .top(0)
            .bottom(0)
            .w(gutter)
            .children(
              shown.map(n =>
                at(n)
                  .left(0)
                  .w(gutter - 10)
                  .text_right()
                  .text_color(t.dim)
                  .child(String(n + 1)),
              ),
            ),
        )
        .child(
          h_flex()
            .absolute()
            .top(0)
            .left(0)
            .opacity(0)
            .child(
              div()
                .id("editor-char")
                .flex_none()
                .whitespace_nowrap()
                .on_size_change((size, cx) => {
                  const char = zoomed(size).w / 100;
                  if (Math.abs(char - (this.char ?? 0)) > 0.001) {
                    this.char = char;
                    cx.notify();
                  }
                })
                .child("0".repeat(100)),
            ),
        )
        // On top, so that the wheel moves this view and never the editor inside it. It has no other handler: clicks go through.
        .child(
          div()
            .absolute()
            .inset_0()
            .on_scroll_wheel((e, cx) => {
              const zoom = settings().zoom || 1,
                { x, y } = e.delta,
                side = Math.abs(x) > Math.abs(y);
              this.move(side ? -x / zoom : 0, side ? 0 : -y / zoom);
              cx.stop_propagation();
              cx.notify();
            }),
        )
        .children(this.bars(t, m, most))
    );
  }
}
