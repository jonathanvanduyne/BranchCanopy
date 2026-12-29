// The code island's right half: the picked file, open for editing, or its diff against the last commit.
import { div } from "gpui-kit";
import { Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { checking, readTextFile, setShared, shared, theme, window, writeTextFile } from "herdr";
import { INK, RAINBOW, TINT } from "./colors.js";
import { MARK, chip, current, drafts, frameColor, icon, keepDraft, mono, onMac, openFile, openSetup, opened, press, tool } from "./data.js";
import { CodeEditor } from "./editor.js";
import { git } from "./git.js";
import { indentOf, stepOf } from "./indent.js";
import { diffRows } from "./parse.js";
import { progress, ready, steps } from "./start.js";
import { colors, firstLineOf, highlightJob, highlightStep, langOf, renderLine } from "./syntax.js";

const MAX_CHARS = 400000, MAX_ROWS = 4000;
export class Viewer {
  init(_props, cx) {
    this.list = VirtualListScrollHandle.new();
    this.keys = cx.focus_handle();
    this.places = new Map(); // where each file was scrolled to, to come back to it
    this.editor = new CodeEditor(() => { this.unkept = this.unkept || Date.now(); });
    if (checking()) return;
    cx.timer.every(200, cx => { this.sync(cx); this.check(cx); if (this.unkept && Date.now() - this.unkept > 800) this.keep(); });
    cx.timer.every(40, cx => this.editor.follow(cx));
  }

  get open() { const repo = shared("canopy.git"); return repo ? opened(repo.root) : null; }
  /** Without a file it shows the steps to get going, unless a worktree is chosen and nothing is known to be missing. */
  get guiding() { const now = shared("canopy.setup"); return !this.open && !(current() && (!now || ready(now))); }
  /** Asks how far the setup is: once, and while the guide is on screen again every half minute or when the settings change. The setup dialog tells it too. */
  check(cx) {
    const set = shared("canopy.config"), text = JSON.stringify(set);
    if (this.looking || this.open || !set || window()?.active === false || (this.asked && (!this.guiding || (text === this.asked && Date.now() < this.next)))) return;
    this.asked = text; this.looking = true;
    const before = shared("canopy.setup");
    cx.spawn(async cx => {
      try {
        const done = progress(await tool("setup.py", ["state"], 120000, { config: true }), shared("canopy.config"));
        if (JSON.stringify(shared("canopy.setup")) === JSON.stringify(before) && JSON.stringify(before) !== JSON.stringify(done)) setShared("canopy.setup", done);
        this.unsure = false;
      } catch { this.unsure = true; }
      finally { this.looking = false; this.next = Date.now() + 30000; }
      cx.notify();
    });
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
    if (this.full === full && this.locked && disk !== this.base) this.leave(); // only its start is shown: open it again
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
    const line = (color, words, ...buttons) => h_flex().flex_none().flex_wrap().px(14).py(6).gap(8).items_center().bg(color + TINT.soft).text_size(12).text_color(t.foreground)
      .child(div().flex_1().min_w(130).child(words)).children(buttons.map(([id, label, fn]) => press(h_flex().id(id).flex_none().h(22).px(9).items_center().rounded(6).text_size(11.5).bg(t.raised).hover(s => s.bg(t.hover)).child(label), fn)));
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
      return h_flex().w_full().h(row).items_center().when(Boolean(tone), el => el.bg(tone + TINT.soft))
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

  /** Nothing is chosen yet, or something is missing: the steps that lead to a first task. */
  guide(t) {
    const now = shared("canopy.setup"), all = steps(now, shared("canopy.config")), fit = ready(now);
    const link = (id, words) => press(div().id(id).text_size(12).text_color(t.accent).hover(s => s.opacity(0.8)).child(words), openSetup);
    if (fit) return v_flex().flex_1().min_h(0).items_center().justify_center().gap(6).px(24).text_center()
      .child(icon("circle-check", 26, t.done)).child(div().text_size(14).font_semibold().child("Ready to work"))
      .child(div().max_w(340).text_size(12.5).line_height("18px").text_color(t.muted).child("Choose a card at the top. Its files, chat, ticket and pull request open here."))
      .when(all.at(-1).state !== "done", el => el.child(link("guide-tickets", "Connect your tickets (optional)")));
    const mark = s => s.state === "done" ? h_flex().flex_none().w(22).h(22).items_center().justify_center().rounded(11).bg(t.done + TINT.soft).child(icon("check", 13, t.done))
      : s.state === "checking" && !this.unsure ? h_flex().flex_none().w(22).h(22).items_center().justify_center().child(icon("spinner", 13, t.dim).spin(900))
      : h_flex().flex_none().w(22).h(22).items_center().justify_center().rounded(11).bg(INK.setup + TINT.soft).text_size(12).font_semibold().text_color(INK.setup).child(String(all.indexOf(s) + 1));
    return v_flex().id("guide").flex_1().min_h(0).overflow_y_scroll().items_center().justify_center().p(24)
      .child(v_flex().w_full().max_w(400).gap(18)
        .child(v_flex().gap(4).child(div().text_size(16).font_semibold().child("Get started"))
          .child(div().text_size(12.5).line_height("18px").text_color(t.muted).child(this.unsure && !now ? "What is signed in couldn't be checked. The setup shows why." : "BranchCanopy gives each branch its own files, chat, ticket and pull request.")))
        .children(all.map(s => h_flex().items_start().gap(12).child(mark(s))
          .child(v_flex().flex_1().min_w(0).gap(4)
            .child(h_flex().min_h(22).gap(8).items_center().child(div().min_w(0).text_size(13).font_medium().text_color(s.state === "next" ? t.foreground : t.muted).child(s.title)).when(Boolean(s.optional), el => el.child(chip("Optional", t.dim, t))))
            .when(s.state === "next", el => el.child(div().text_size(12).line_height("17px").text_color(t.muted).child(s.about))
              .child(h_flex().pt(4).child(press(h_flex().id(`guide-${s.id}`).flex_none().h(30).px(14).items_center().rounded(8).bg(t.solid).text_color(t.solid_foreground).text_size(12.5).font_medium().hover(s => s.opacity(0.85)).child(s.action), openSetup)))))))
        .when(this.unsure && !now, el => el.child(link("guide-setup", "Open the setup"))));
  }

  render() {
    const t = theme(), repo = shared("canopy.git"), open = repo && opened(repo.root), f = open && repo.files.find(f => f.path === open.path);
    const root = v_flex().id("canopy-viewer").size_full().min_h(0).overflow_hidden().border_t(2).border_r(2).border_b(2).rounded_tr(10).rounded_br(10).border_color(frameColor(t)).text_color(t.foreground)
      .track_focus(this.keys).on_key_down((e, cx) => { if (e.keystroke === "cmd-s" || e.keystroke === "ctrl-s") { this.save(cx); cx.stop_propagation(); cx.notify(); } });
    if (this.guiding) return root.child(this.guide(t));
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
          .tooltip("Save this file").child(this.saving ? "Saving…" : "Save").child(div().opacity(0.7).child(onMac() ? "⌘S" : "Ctrl+S")), (_e, cx) => this.save(cx))))
        .when(Boolean(f) || open.mode === "diff", el => el.child(h_flex().flex_none().p(2).gap(2).rounded(7).bg(t.canvas).child(mode("file", "File")).child(mode("diff", "Diff")))))
      .when(Boolean(bar), el => el.child(bar))
      .child(this.note ? this.empty(t, this.note, open.path) : this.full ? this.editor.render(t) : this.rows ? this.lines(t) : div())
      .when(open.mode === "diff" && this.cut && !this.note, el => el.child(div().flex_none().px(14).py(5).text_size(11.5).text_color(t.dim).child(`Only the first ${MAX_ROWS} lines are shown`)));
  }
}
