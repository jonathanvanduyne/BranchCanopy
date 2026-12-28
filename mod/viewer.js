// The code island's right half: the picked file, open for editing, or its diff against the last commit.
import { div } from "gpui-kit";
import { Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { checking, readTextFile, shared, theme, writeTextFile } from "herdr";
import { MARK, chip, drafts, frameColor, icon, keepDraft, mono, openFile, opened, press } from "./data.js";
import { CodeEditor } from "./editor.js";
import { git } from "./git.js";
import { RAINBOW, indentOf, stepOf } from "./indent.js";
import { colors, firstLineOf, highlightJob, highlightStep, langOf, renderLine } from "./syntax.js";

const MAX_CHARS = 400000, MAX_ROWS = 4000, MAX_LINE = 2000;
const untab = text => text.replace(/[^\t]*\t/g, s => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % 4 + 4));

/** Unified diff lines, from the first hunk on, as rows: {kind: "@" "+" "-" " ", text, old, now}. */
export function diffRows(lines) {
  let old = 0, now = 0;
  const rows = [];
  for (const line of lines) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)/.exec(line);
    if (hunk) { old = Number(hunk[1]); now = Number(hunk[2]); rows.push({ kind: "@", text: hunk[3].trim(), now }); continue; }
    const kind = line[0], text = untab(line.slice(1, MAX_LINE));
    if (kind === "+") rows.push({ kind, text, now: now++ });
    else if (kind === "-") rows.push({ kind, text, old: old++ });
    else if (kind === " ") rows.push({ kind, text, old: old++, now: now++ });
  }
  return rows;
}

export class Viewer {
  init(_props, cx) {
    this.list = VirtualListScrollHandle.new();
    this.keys = cx.focus_handle();
    this.places = new Map(); // where each file was scrolled to, to come back to it
    this.editor = new CodeEditor(() => { this.unkept = this.unkept || Date.now(); });
    if (checking()) return;
    cx.timer.every(200, cx => { this.sync(cx); if (this.unkept && Date.now() - this.unkept > 800) this.keep(); });
    cx.timer.every(40, cx => this.editor.follow(cx));
  }

  /** Loads when another file was picked, and again when the worktree changed under the shown one. */
  sync(cx) {
    const repo = shared("canopy.git"), open = repo && opened(repo.root), key = open ? [repo.root, open.path, open.mode].join("\0") : null;
    if (key === this.key && (!open || (open.at === this.at && repo.stamp === this.stamp))) return;
    const moved = key !== this.key, jump = open && open.at !== this.at;
    if (moved) this.leave();
    this.key = key; this.at = open?.at; this.stamp = repo?.stamp;
    if (moved) { this.rows = this.spans = this.text = null; this.list.scroll_to_item(0); this.note = open ? "Loading…" : null; }
    if (!open) { cx.notify(); return; }
    cx.spawn(async cx => {
      try {
        if (open.mode === "diff") await this.diff(repo, open, key, cx);
        else await this.file(repo, open, key, jump ? open.line : null, cx);
      } catch (e) { if (this.key === key) { this.leave(); this.rows = null; this.note = String(e.message ?? e); } }
      cx.notify();
    });
  }

  /** What the file would hold if it were saved now. Files with Windows line ends keep them. */
  get mine() { return this.crlf ? this.editor.text.replace(/\n/g, "\r\n") : this.editor.text; }
  get unsaved() { return Boolean(this.full && !this.locked && this.mine !== this.base); }

  /** Edits that aren't saved outlive another file, another worktree and a restart. */
  keep() { this.unkept = 0; if (this.full && !this.locked) keepDraft(this.full, this.unsaved ? { base: this.base, text: this.mine } : null); }
  leave() {
    if (!this.full) return;
    this.keep();
    this.places.set(this.full, { x: this.editor.x, y: this.editor.y });
    this.editor.close();
    this.full = this.outside = this.failed = null;
  }

  async file(repo, open, key, line, cx) {
    const full = `${repo.root}/${open.path}`;
    let disk;
    try { disk = await readTextFile(full); } catch { throw new Error("No preview: this file is binary, too large, or can't be read"); }
    if (this.key !== key || (this.saving && this.full === full)) return;
    if (this.full !== full) {
      const draft = drafts()[full], mine = draft && draft.text !== disk ? draft : null;
      if (disk === null && !mine) throw new Error("This file was deleted. Switch to Diff to see what it held.");
      if (disk?.includes("\0")) throw new Error("Binary file, no preview");
      const text = mine?.text ?? disk;
      this.locked = text.length > MAX_CHARS;
      this.base = mine ? mine.base : disk;
      this.outside = mine && mine.base !== disk ? { text: disk } : null;
      this.crlf = /\r\n/.test(text) && !/(^|[^\r])\n/.test(text);
      const shown = this.locked ? text.slice(0, MAX_CHARS) + "\n… (the rest is not shown)" : this.crlf ? text.replace(/\r\n/g, "\n") : text;
      this.editor.open(shown, langOf(open.path, shown.slice(0, 200).split("\n")[0]), open.path.includes(".") ? open.path.split(".").pop() : "txt", this.locked, cx);
      this.full = full; this.failed = null;
      if (draft && !mine) keepDraft(full, null);
      const place = this.places.get(full);
      if (place) this.editor.move(place.x, place.y);
    } else if (disk !== this.base && !this.locked) this.changed(disk, cx);
    else if (this.outside) this.outside = null; // it was put back
    this.note = null;
    if (line) this.editor.go(line);
  }

  /** The file changed on disk, by Claude or git: shown at once, unless that would throw away what was typed here. */
  changed(disk, cx) {
    if (disk === this.mine) { this.base = disk; this.outside = null; this.keep(); }
    else if (this.unsaved) this.outside = { text: disk };
    else if (disk === null) throw new Error("This file was deleted. Switch to Diff to see what it held.");
    else this.load(disk, cx);
  }
  load(disk, cx) {
    this.base = disk; this.outside = this.failed = null;
    this.crlf = /\r\n/.test(disk) && !/(^|[^\r])\n/.test(disk);
    this.editor.replace(this.crlf ? disk.replace(/\r\n/g, "\n") : disk, cx);
    this.keep();
  }

  save(cx, over = false) {
    if (!this.unsaved || this.saving) return;
    if (over) this.base = this.outside.text;
    else if (this.outside) return; // the bar asks which one to keep
    const { full, base, mine: text } = this;
    this.saving = true; this.failed = null;
    cx.spawn(async cx => {
      try {
        await writeTextFile(full, text, base); // refuses when the file is no longer `base`
        if (this.full === full) { this.base = text; this.outside = null; this.keep(); }
        else if (drafts()[full]?.text === text) keepDraft(full, null);
      } catch (e) {
        const disk = await readTextFile(full).catch(() => undefined);
        if (this.full === full) { if (disk !== undefined && disk !== base) this.outside = { text: disk }; else this.failed = String(e.message ?? e); }
      } finally { this.saving = false; }
      cx.notify();
    });
  }

  /** Over the text when it can't just be saved: what happened, and what to do about it. */
  bar(t) {
    const line = (color, words, ...buttons) => h_flex().flex_none().px(14).py(6).gap(8).items_center().bg(color + "1F").text_size(12).text_color(t.foreground)
      .child(div().flex_1().min_w(0).child(words)).children(buttons.map(([id, label, fn]) => press(h_flex().id(id).flex_none().h(22).px(9).items_center().rounded(6).text_size(11.5).bg(t.raised).hover(s => s.bg(t.hover)).child(label), fn)));
    if (this.outside) return line(t.working, this.outside.text === null ? "This file was deleted while you were editing it" : "This file changed on disk while you were editing it",
      ...(this.outside.text === null ? [] : [["outside-load", "Drop my edits", (_e, cx) => this.load(this.outside.text, cx)]]), ["outside-keep", "Save mine over it", (_e, cx) => this.save(cx, true)]);
    if (this.failed) return line(t.blocked, `Not saved: ${this.failed}`);
    return this.locked ? line(t.dim, "Too long to edit here: only the start is shown") : null;
  }

  async diff(repo, open, key, cx) {
    const f = repo.files.find(f => f.path === open.path);
    let lines = [];
    if (f?.fresh || (f && !repo.hasHead)) {
      const text = await readTextFile(`${repo.root}/${open.path}`).catch(() => null);
      if (text === null || text.includes("\0")) throw new Error("New file, no text to show");
      const all = text.slice(0, MAX_CHARS).replace(/\n$/, "").split("\n");
      lines = [`@@ -0,0 +1,${all.length} @@`, ...all.map(l => "+" + l)];
    } else if (f) {
      const r = await git(repo.root, ["diff", "HEAD", "--no-ext-diff", "--no-textconv", "--no-color", "--", open.path]);
      if (r.code !== 0) throw new Error(r.stderr.trim() || "git diff failed");
      const all = r.stdout.split("\n"), at = all.findIndex(l => l.startsWith("@@"));
      if (at < 0) throw new Error(f.binary ? "Binary file changed" : "Only the file's mode changed");
      lines = all.slice(at);
    }
    if (this.key !== key) return;
    if (!lines.length) throw new Error("No changes since the last commit");
    const text = lines.join("\n");
    if (text === this.text && this.rows) return;
    this.text = text;
    this.cut = lines.length > MAX_ROWS;
    this.note = null;
    this.show(diffRows(lines.slice(0, MAX_ROWS)), langOf(open.path, firstLineOf(lines)), cx);
  }

  /** Puts a diff's rows on screen at once; their colors follow in small steps. */
  show(rows, lang, cx) {
    this.rows = rows; this.spans = null; this.step = stepOf(rows);
    this.longest = rows.reduce((n, r) => Math.max(n, r.text.length), 0);
    cx.notify();
    cx.spawn(async cx => {
      const job = highlightJob(rows, lang);
      for (let done = null; !done && this.rows === rows;) {
        done = highlightStep(job, 10);
        if (done) { this.spans = done; cx.notify(); } else await cx.sleep(1);
      }
    });
  }

  size() { return shared("canopy.config")?.code_size ?? 11; }

  lines(t) {
    const size = this.size(), row = Math.ceil(size * 1.5), char = size * 0.64, rows = this.rows, c = colors(t), rainbow = shared("canopy.config")?.indent_rainbow !== false;
    const before = num => num * 2 + 22, digits = String(rows.reduce((n, r) => Math.max(n, r.now ?? 0, r.old ?? 0), 0)).length, num = Math.ceil(digits * char) + 10;
    const number = n => div().flex_none().w(num).pr(6).text_right().text_color(t.dim).child(n === undefined ? "" : String(n));
    const code = (text, spans) => {
      if (!rainbow) return renderLine(div, text, spans, c);
      const { levels, rest, spans: left } = indentOf(text, spans, this.step); // the spaces themselves are drawn, so the code keeps its columns
      return [...levels.map((s, i) => h_flex().flex_none().h_full().whitespace_nowrap().bg(RAINBOW[i % RAINBOW.length]).child(s)), ...renderLine(div, rest, left, c)];
    };
    const list = v_virtual_list("viewer-diff", rows.length, row, i => String(i), range => rows.slice(range.start, range.end).map((r, k) => {
      if (r.kind === "@") return h_flex().w_full().h(row).pl(before(num)).items_center().bg(t.raised).text_color(t.dim).whitespace_nowrap().text_size(size - 1.5).child(`Line ${r.now}${r.text ? `  ·  ${r.text}` : ""}`);
      const tone = r.kind === "+" ? t.ansi2 : r.kind === "-" ? t.ansi1 : null;
      return h_flex().w_full().h(row).items_center().when(Boolean(tone), el => el.bg(tone + "1F"))
        .child(number(r.old)).child(number(r.now)).child(div().flex_none().w(20).text_center().text_color(tone ?? t.dim).child(r.kind))
        .children(code(r.text, this.spans?.[range.start + k] ?? []));
    })).size_full().track_scroll(this.list);
    return div().flex_1().min_h(0).relative().font_family(mono()).text_size(size)
      .child(div().id("viewer-wide").size_full().overflow_x_scrollbar().child(div().w_full().min_w(before(num) + 24 + this.longest * char).h_full().child(list)))
      .child(Scrollbar.vertical("viewer-diff").viewport_from_layout().absolute().inset_0());
  }

  empty(t, title, body) {
    return v_flex().flex_1().min_h(0).items_center().justify_center().gap(6).px(24).text_center()
      .child(icon("file-text", 26, t.input)).child(div().text_size(13).text_color(t.muted).child(title)).child(div().text_size(12).text_color(t.dim).child(body));
  }

  render() {
    const t = theme(), repo = shared("canopy.git"), open = repo && opened(repo.root), f = open && repo.files.find(f => f.path === open.path);
    const root = v_flex().id("canopy-viewer").size_full().min_h(0).overflow_hidden().border_t(2).border_r(2).border_b(2).rounded_tr(10).rounded_br(10).border_color(frameColor(t)).text_color(t.foreground)
      .track_focus(this.keys).on_key_down((e, cx) => { if (e.keystroke === "cmd-s" || e.keystroke === "ctrl-s") { this.save(cx); cx.stop_propagation(); cx.notify(); } });
    if (!open) return root.child(this.empty(t, "No file open", "Pick a file, a search result or a change on the left"));
    const at = open.path.lastIndexOf("/"), bar = this.full && this.bar(t);
    const mode = (id, label) => press(h_flex().id(`mode-${id}`).h(20).px(9).items_center().rounded(5).text_size(11.5).bg(open.mode === id ? t.selected : t.canvas).text_color(open.mode === id ? t.foreground : t.dim)
      .hover(s => s.text_color(t.foreground)).child(label), () => openFile(repo.root, open.path, id));
    return root
      .child(h_flex().flex_none().h(38).pl(14).pr(8).gap(8).items_center().border_b(1).border_color(t.input).text_size(12.5)
        .child(icon("mods/files/file.svg", 14, f ? t[MARK[f.status]] : t.dim))
        .child(div().flex_none().max_w(320).truncate().font_medium().child(open.path.slice(at + 1)))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(open.path.slice(0, Math.max(0, at))))
        .when(Boolean(f?.add), el => el.child(chip(`+${f.add}`, t.done, t))).when(Boolean(f?.del), el => el.child(chip(`−${f.del}`, t.blocked, t)))
        .when(this.unsaved, el => el.child(press(h_flex().id("viewer-save").flex_none().h(24).px(8).gap(6).items_center().rounded(6).text_size(11.5).bg(t.solid).text_color(t.solid_foreground).hover(s => s.opacity(0.85))
          .tooltip("Save this file").child(this.saving ? "Saving…" : "Save").child(div().opacity(0.7).child("⌘S")), (_e, cx) => this.save(cx))))
        .when(Boolean(f) || open.mode === "diff", el => el.child(h_flex().flex_none().p(2).gap(2).rounded(7).bg(t.canvas).child(mode("file", "File")).child(mode("diff", "Diff")))))
      .when(Boolean(bar), el => el.child(bar))
      .child(this.note ? this.empty(t, this.note, open.path) : this.full ? this.editor.render(t) : this.rows ? this.lines(t) : div())
      .when(open.mode === "diff" && this.cut && !this.note, el => el.child(div().flex_none().px(14).py(5).text_size(11.5).text_color(t.dim).child(`Only the first ${MAX_ROWS} lines are shown`)));
  }
}
