// The explorer's Search tab: text search in the shown worktree (git grep: tracked and new files, nothing ignored).
import { div } from "gpui-kit";
import { Input, InputState, Scrollbar, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { TINT } from "./colors.js";
import { nothingYet, press, script } from "./data.js";
import { writes } from "./keys.js";
import { legible } from "./palette.js";
import { MAX_HITS, PER_FILE, parseHits } from "./parse.js";
import { ROUND, TEXT } from "./sizes.js";
import { many } from "./words.js";

const MAX_BYTES = 600000,
  ROW = 24;
// The exit code goes to stderr: the pipe hides it, and cutting a flood of results short must not look like a failure.
const SCRIPT = `{ git --no-optional-locks grep "$@"; echo "$?" >&2; } | head -c ${MAX_BYTES}`;

export class Search {
  /** `open(path, line)` shows a hit. */
  init(open, _cx) {
    this.open = open;
    this.query = "";
    this.run = 0;
    this.rows = [];
    this.count = 0;
    this.files = 0;
    this.matchCase = false;
    this.regex = false;
    this.input = InputState.new({ placeholder: "Search in this worktree" });
    this.input.on("change", (_e, cx) => {
      this.query = this.input.value();
      this.search(cx, 250);
    });
    this.input.on("submit", (_e, cx) => this.search(cx, 0));
    this.input.on("focus", (_e, cx) => {
      writes("search", this.input, true);
      this.typing = true;
      cx.notify();
    });
    this.input.on("blur", (_e, cx) => {
      writes("search", this.input, false);
      this.typing = false;
      cx.notify();
    });
  }

  /** Another worktree: the same search, there. */
  visit(folder, cx) {
    this.root = folder;
    this.rows = [];
    this.count = 0;
    this.search(cx, 0);
  }

  search(cx, wait) {
    const id = ++this.run,
      query = this.query,
      cwd = this.root;
    this.error = null;
    if (query.trim().length < 2 || !cwd) {
      this.rows = [];
      this.count = 0;
      this.busy = false;
      cx.notify();
      return;
    }
    this.busy = true;
    cx.notify();
    cx.spawn(async cx => {
      try {
        await cx.sleep(wait);
        if (id !== this.run) return;
        const flags = [
          "-n",
          "-z",
          "-I",
          "--no-color",
          "--untracked",
          "-m",
          String(PER_FILE),
          this.regex ? "-E" : "-F",
          ...(this.matchCase ? [] : ["-i"]),
          "-e",
          query,
        ];
        const r = await script(SCRIPT, flags, { cwd });
        if (id !== this.run) return;
        const err = r.stderr.trim().split("\n"),
          code = Number(err.pop());
        if (code > 1 && code !== 141)
          throw new Error(
            /not a git repository/i.test(r.stderr) ? "Open a worktree to search in it" : err.join(" ").replace(/^fatal: /, "") || "Search failed",
          );
        const { files, count } = parseHits(r.stdout);
        this.rows = files.flatMap(f => [{ path: f.path, n: `${f.hits.length}${f.more ? "+" : ""}` }, ...f.hits.map(h => ({ ...h, file: f.path }))]);
        this.count = count;
        this.files = files.length;
        this.limited = count >= MAX_HITS || code === 141 || files.some(f => f.more);
      } catch (e) {
        if (id === this.run) {
          this.rows = [];
          this.count = 0;
          this.error = String(e.message ?? e);
        }
      } finally {
        if (id === this.run) this.busy = false;
        cx.notify();
      }
    });
  }

  /** The hit with its match marked, cut so the match is in view. */
  marked(text, t) {
    let at = -1,
      size = this.query.length;
    try {
      const m = this.regex ? new RegExp(this.query, this.matchCase ? "" : "i").exec(text) : null;
      at = this.regex ? (m?.index ?? -1) : this.matchCase ? text.indexOf(this.query) : text.toLowerCase().indexOf(this.query.toLowerCase());
      if (m) size = m[0].length;
    } catch {
      /* a pattern git knows and JavaScript doesn't: no mark */
    }
    if (at < 0 || !size) return div().flex_1().min_w(0).truncate().child(text);
    const from = at > 24 ? at - 18 : 0;
    return h_flex()
      .flex_1()
      .min_w(0)
      .overflow_hidden()
      .whitespace_nowrap()
      .child(
        div()
          .flex_none()
          .child((from ? "…" : "") + text.slice(from, at)),
      )
      .child(
        div()
          .flex_none()
          .rounded(ROUND.hair)
          .bg(t.accent + TINT.strong)
          .text_color(t.foreground)
          .child(text.slice(at, at + size)),
      )
      .child(
        div()
          .flex_none()
          .child(text.slice(at + size, at + size + 300)),
      );
  }

  row(r, i, t, shown) {
    if (r.path) {
      const parts = r.path.split("/"),
        name = parts.pop();
      return h_flex()
        .w_full()
        .h(ROW)
        .px(12)
        .gap(7)
        .items_center()
        .text_size(TEXT.control)
        .child(div().flex_none().text_color(t.foreground).child(name))
        .child(div().flex_1().min_w(0).truncate().text_size(TEXT.small).text_color(t.dim).child(parts.join("/")))
        .child(div().flex_none().px(6).rounded(ROUND.control).bg(t.raised).text_size(TEXT.badge).text_color(t.muted).child(r.n));
    }
    // No click handler here: a virtual list allows none in its rows and reports clicks itself.
    return h_flex()
      .id(`hit-${i}`)
      .cursor_pointer()
      .w_full()
      .h(ROW)
      .pl(12)
      .pr(12)
      .gap(10)
      .items_center()
      .text_size(TEXT.body)
      .text_color(t.muted)
      .bg(shown?.path === r.file && shown.line === r.line ? t.selected : t.background)
      .hover(s => s.bg(t.hover))
      .child(div().flex_none().w(36).text_right().text_size(TEXT.note).text_color(t.dim).child(String(r.line)))
      .child(this.marked(r.text, t));
  }

  render(t, shown) {
    const at = this.root;
    const toggle = (id, text, tip) =>
      press(
        div()
          .id(`search-${id}`)
          .flex_none()
          .px(5)
          .py(2)
          .rounded(ROUND.chip)
          .text_size(TEXT.small)
          .bg(this[id] ? t.accent + TINT.medium : t.canvas)
          .text_color(this[id] ? legible(t.accent, t, t.accent + TINT.medium) : t.dim)
          .hover(s => s.text_color(t.foreground))
          .tooltip(tip)
          .child(text),
        (_e, cx) => {
          this[id] = !this[id];
          this.search(cx, 0);
        },
      );
    const note =
      this.error ??
      (this.busy && !this.rows.length
        ? "Searching…"
        : !at
          ? nothingYet()
          : this.query.trim().length < 2
            ? "Type at least two characters"
            : this.count
              ? `${this.count}${this.limited ? "+" : ""} ${this.count === 1 ? "result" : "results"} in ${many(this.files, "file")}`
              : "No results");
    return v_flex()
      .id("canopy-search")
      .flex_1()
      .min_h(0)
      .child(
        h_flex()
          .flex_none()
          .mx(10)
          .mt(10)
          .h(30)
          .pl(9)
          .pr(5)
          .gap(3)
          .items_center()
          .rounded(ROUND.control)
          .bg(t.canvas)
          .border_1()
          .border_color(this.typing ? t.accent : t.outline)
          .child(
            div()
              .id("search-box")
              .flex_1()
              .min_w(0)
              .h_full()
              .cursor_text()
              .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
              .child(Input.new(this.input).h_full().text_size(TEXT.control).text_color(t.foreground)),
          )
          .child(toggle("matchCase", "Aa", "Match case"))
          .child(toggle("regex", ".*", "Regular expression")),
      )
      .child(
        div()
          .flex_none()
          .px(12)
          .py(6)
          .text_size(TEXT.small)
          .text_color(this.error ? t.negative : t.dim)
          .child(note),
      )
      .child(
        div()
          .flex_1()
          .min_h(0)
          .relative()
          .child(
            div()
              .absolute()
              .inset_0()
              .child(
                v_virtual_list(
                  "search-results",
                  this.rows.length,
                  ROW,
                  i => String(i),
                  range => this.rows.slice(range.start, range.end).map((r, k) => this.row(r, range.start + k, t, shown)),
                )
                  .on_item_click((key, cx) => {
                    const hit = this.rows[Number(key)];
                    if (hit?.file) {
                      this.open(hit.file, hit.line);
                      cx.notify();
                    }
                  })
                  .size_full(),
              ),
          )
          .child(Scrollbar.vertical("search-results").viewport_from_layout().absolute().inset_0()),
      );
  }
}
