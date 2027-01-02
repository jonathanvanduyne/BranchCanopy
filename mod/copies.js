// The islands once more, to look at: what is on the cards while they move. Each is drawn by its own code, from what the parts share, and nothing in it can be
// clicked. A copy is a view of its own, so moving a card doesn't draw again what is on it.
import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { layout, panes, readTextFile, settings, spaces, terminalRows } from "herdr";
import { find } from "./arrange.js";
import { Board } from "./board.js";
import { Chat } from "./chat.js";
import { Checks } from "./checks-view.js";
import { wear } from "./colors.js";
import { drafts, mono, opened, prefers, zoomed } from "./data.js";
import { Explorer } from "./explorer.js";
import { drawing, kept } from "./kept.js";
import { quietly } from "./keys.js";
import { dress } from "./palette.js";
import { ancestors } from "./parse.js";
import { Status } from "./status.js";
import { colors, firstLineOf, highlightJob, highlightStep, langOf, renderLine } from "./syntax.js";
import { theme } from "./theme.js";
import { Viewer } from "./viewer.js";

const PARTS = { summary: [Status], plan: [Board], checks: [Checks], files: [Explorer, Viewer], chat: [Chat] };
const LINES = 64, // of a file, and of the chat: more than a window is high
  WIDE = 300, // letters of a line: some files have all they say in one
  HEAD = 42; // above the chat's terminal

/** What the terminal says that shows in the chat. Without its colors: Herdr doesn't tell them. */
function said() {
  const space = spaces().find(s => s.active),
    tab = space?.tabs?.find(tab => tab.active) ?? space?.tabs?.[0],
    { terminal } = panes().find(p => p.tab === tab?.id && p.terminal) ?? {},
    total = terminal ? terminalRows(terminal, 0, 1)?.total : 0;
  if (!total) return [];
  const rows = terminalRows(terminal, Math.max(0, total - LINES), LINES)?.rows ?? [];
  const lines = rows.map(row =>
    row.cells
      .map(c => c.text || " ")
      .join("")
      .trimEnd(),
  );
  return lines.slice(0, lines.findLastIndex(Boolean) + 1); // below the last one there can be a screen full of nothing
}

export class Copy extends View {
  init({ id }, cx) {
    this.id = id;
    // A part looks at the world by itself, again and again. A copy only looks once.
    const still = {
      notify: () => cx.notify(),
      focus_handle: () => cx.focus_handle(),
      spawn() {},
      sleep: async () => {},
      timer: { every() {}, after() {} },
    };
    try {
      this.parts = quietly(() =>
        PARTS[id].map(Part => {
          const part = new Part();
          part.init?.(null, still);
          if (part.repo) part.repo.data = kept.git.get(); // the one that looks is the island's own
          return part;
        }),
      );
    } catch {
      return; // the card stays empty, and can be moved like the others
    }
    if (id === "chat") this.said = said();
    if (id === "files") cx.spawn(cx => this.read(cx));
  }
  /** What the lists have to read, and the open file, from its first line. */
  async read(cx) {
    const root = kept.git.get()?.root,
      open = root && opened(root),
      [explorer] = this.parts;
    if (!root) return;
    if (kept.tab.get() === "changes") explorer.source.look(cx);
    explorer.folders = new Set(ancestors(open?.path ?? ""));
    explorer.reload(cx).then(() => cx.notify());
    if (!open) return;
    try {
      const full = `${root}/${open.path}`,
        text = drafts()[full]?.text ?? (await readTextFile(full)) ?? "",
        all = text.split("\n"),
        lines = all.slice(0, LINES).map(line => line.slice(0, WIDE));
      if (text.includes("\0")) return; // a picture, or something else that nobody reads
      this.spans = highlightStep(highlightJob(lines.map(text => ({ kind: "+", text })), langOf(open.path, firstLineOf(lines))), 30); // prettier-ignore
      this.lines = lines;
      this.digits = Math.max(2, String(all.length).length);
      // In the place of the editor, which would begin to keep drafts of its own.
      Object.assign(this.parts[1], { full: true, note: null, editor: { render: t => this.code(t) }, byline: () => div() });
      cx.notify();
    } catch {
      // it is only a picture: without the text it has its name
    }
  }
  code(t) {
    const font = prefers("code_size"),
      row = Math.ceil(font * 1.5),
      c = colors(t);
    return v_flex()
      .flex_1()
      .min_h(0)
      .overflow_hidden()
      .font_family(mono())
      .text_size(font)
      .children(
        this.lines.map((text, i) =>
          h_flex()
            .flex_none()
            .h(row)
            .child(
              div()
                .flex_none()
                .w(this.digits * font * 0.6 + 20)
                .pr(14)
                .text_right()
                .text_color(t.dim)
                .child(String(i + 1)),
            )
            .children(renderLine(div, text.replaceAll("\t", "  "), this.spans?.[i] ?? [], c)),
        ),
      );
  }
  terminal(t) {
    const { font_size: size = 14 } = settings(),
      row = Math.round(size * 1.3),
      room = (this.high ?? 400) - HEAD - 35;
    return (
      v_flex()
        .absolute()
        .left(14)
        .right(0)
        // As a terminal does it: from the top, until there is more than fits.
        .map(el => (this.said.length * row > room ? el.bottom(29) : el.top(HEAD + 12)))
        .font_family(mono())
        .text_size(size)
        .text_color(t.foreground)
        .opacity(0.8) // the terminal's own color is a little quieter, and Herdr doesn't tell it
        .children(this.said.map(text => div().flex_none().h(row).whitespace_nowrap().child(text)))
    );
  }
  render(cx) {
    // Still at it: then Herdr stopped the last try because it took too long. Another one would take as long.
    if (!this.parts || this.trying) return div();
    this.trying = true;
    let picture = div();
    try {
      picture = this.draw(cx);
    } catch {
      // without it, the card has its name
    }
    this.trying = false;
    return picture;
  }
  draw(cx) {
    return drawing(() =>
      quietly(() => {
        wear(kept.config.get());
        const t = theme();
        dress(t);
        const [first, second] = this.parts.map(p => (p.draw ? p.draw(cx) : p.render(cx))),
          whole = div().relative().size_full().overflow_hidden().text_color(t.foreground);
        if (this.id === "chat")
          return whole
            .on_size_change((size, cx) => {
              this.high = zoomed(size).h;
              cx.notify();
            })
            .bg(t.background)
            .children(this.said.length ? [this.terminal(t)] : [])
            .child(div().absolute().left(0).right(0).top(0).h(HEAD).bg(t.background).child(first));
        if (!second) return whole.child(first);
        const wide = find(layout(), "explorer")?.size?.px ?? 310;
        return whole.child(
          h_flex()
            .size_full()
            .child(div().flex_none().w(wide).h_full().child(first))
            .child(div().relative().flex_1().min_w(0).h_full().overflow_hidden().child(second)),
        );
      }),
    );
  }
}
