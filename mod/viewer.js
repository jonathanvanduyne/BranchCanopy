// The code island's right half: the picked file, open for editing, its diff against the last commit, or its history.
import { div } from "gpui-kit";
import { Scrollbar, TextView, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { checking, notify, readTextFile, window, writeTextFile } from "herdr";
import { button, closeX } from "./button.js";
import { chip } from "./chip.js";
import { INK, RAINBOW, TINT } from "./colors.js";
import {
  MARK,
  since,
  closeFile,
  current,
  drafts,
  frameColor,
  icon,
  isHome,
  keepDraft,
  modeFor,
  mono,
  newWorktree,
  onMac,
  openFile,
  openSetup,
  openUrl,
  opened,
  prefers,
  press,
  report,
  saveUnsaved,
  setupColor,
  skipHost,
  tool,
  worktrees,
  zoomed,
} from "./data.js";
import { shortcut } from "./commands.js";
import { EDITORS } from "./defaults.js";
import { CodeEditor } from "./editor.js";
import { git } from "./git.js";
import { indentOf, stepOf } from "./indent.js";
import { kept } from "./kept.js";
import { takesBack } from "./keys.js";
import { forReading, isMarkdown, linkOf, tooDeep } from "./markdown.js";
import { legible } from "./palette.js";
import { anythingNext, nextPage } from "./next.js";
import { LOG, compare, diffRows, parseBlame, parseLog } from "./parse.js";
import { isRead, nextUnread, readIn, setRead } from "./review.js";
import { ICON, ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { progress, ready, steps } from "./start.js";
import { colors, firstLineOf, highlightJob, highlightStep, langOf, renderLine } from "./syntax.js";
import { theme } from "./theme.js";

const MAX_CHARS = 400000,
  MAX_ROWS = 4000,
  MAX_COMMITS = 300,
  MAX_PAGE = 60000; // characters of a page to read
/** "3d ago", and the date of what is older than a month. */
const when = at =>
  Date.now() - at > 30 * 86400000 ? new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : since(at);

const textOf = full =>
  readTextFile(full).catch(() => {
    throw new Error("No preview: this is a folder, or a file that is binary, too large or can't be read");
  });
/** Why there is nothing to show of a file. */
const gone = (repo, path) =>
  new Error(
    [...(repo.files ?? []), ...(repo.all ?? [])].some(f => f.path === path && f.status === "D")
      ? "This file was deleted. Switch to Diff to see what it held."
      : "There is no file with this name here",
  );
/** Can you work, with what is set up and what you skipped? */
const able = now => ready(now, kept.skipped.get() === true);

export class Viewer {
  init(_props, cx) {
    this.list = VirtualListScrollHandle.new();
    this.keys = cx.focus_handle();
    this.places = new Map(); // where each file was scrolled to, to come back to it
    this.editor = new CodeEditor(() => {
      this.unkept = this.unkept || Date.now();
    });
    this.saveAsked = kept.saveAsk.get()?.at;
    if (checking()) return;
    cx.timer.every(200, cx => {
      this.sync(cx);
      this.saveIfAsked(cx);
      this.check(cx);
      if (this.unkept && Date.now() - this.unkept > 800) this.keep();
    });
    takesBack(cx);
    cx.timer.every(40, cx => this.editor.follow(cx));
    cx.timer.every(400, cx => this.blame(cx));
  }

  get open() {
    const repo = kept.git.get();
    return repo ? opened(repo.root) : null;
  }
  /** Without a file it shows the steps to get going, unless a worktree is chosen and nothing is known to be missing. */
  get guiding() {
    const now = kept.setup.get();
    return !this.open && !(current() && (!now || able(now)));
  }
  /** Asks how far the setup is: once, and while the guide is on screen again every half minute or when the settings change. The setup dialog tells it too. */
  check(cx) {
    const set = kept.config.get(),
      text = JSON.stringify(set);
    if (this.looking || this.open || !set || window()?.active === false || (this.asked && (!this.guiding || (text === this.asked && Date.now() < this.next))))
      return;
    this.asked = text;
    this.looking = true;
    const before = kept.setup.get();
    cx.spawn(async cx => {
      try {
        const done = progress(await tool("setup.py", ["state"], 120000, { config: true }), kept.config.get());
        if (JSON.stringify(kept.setup.get()) === JSON.stringify(before) && JSON.stringify(before) !== JSON.stringify(done)) kept.setup.set(done);
        this.unsure = false;
      } catch {
        this.unsure = true;
      } finally {
        this.looking = false;
        this.next = Date.now() + 30000;
      }
      cx.notify();
    });
  }

  /** Loads when another file was picked, and again when the worktree changed under the shown one. */
  sync(cx) {
    const repo = kept.git.get(),
      open = repo && opened(repo.root),
      key = open ? [repo.root, open.path, open.mode].join("\0") : null;
    if (key === this.key && (!open || (open.at === this.at && repo.stamp === this.stamp))) return;
    const moved = key !== this.key,
      jump = open && open.at !== this.at;
    if (moved) this.leave();
    this.key = key;
    this.at = open?.at;
    this.stamp = repo?.stamp;
    if (moved) {
      this.rows = this.spans = this.text = this.past = this.commit = this.page = null;
      this.list.scroll_to_item(0);
      this.note = open ? "Loading…" : null;
    }
    if (!open) {
      cx.notify();
      return;
    }
    cx.spawn(async cx => {
      try {
        if (open.mode === "diff") await this.diff(repo, open, key, cx);
        else if (open.mode === "branch") await this.whole(repo, open, key, cx);
        else if (open.mode === "request") await this.request(repo, open, key, cx);
        else if (open.mode === "preview") await this.preview(repo, open, key);
        else if (open.mode === "history") await this.history(repo, open, key, cx);
        else await this.file(repo, open, key, jump ? open.line : null, cx);
      } catch (e) {
        if (this.key === key) {
          this.leave();
          this.rows = this.page = null;
          this.note = String(e.message ?? e);
        }
      }
      cx.notify();
    });
  }

  /** What the file would hold if it were saved now. Files with Windows line ends keep them. */
  get mine() {
    return this.crlf ? this.editor.text.replace(/\n/g, "\r\n") : this.editor.text;
  }
  get unsaved() {
    return Boolean(this.full && !this.locked && this.mine !== this.base);
  }

  /** Edits that aren't saved outlive another file, another worktree and a restart. */
  keep() {
    this.unkept = 0;
    if (this.full && !this.locked) keepDraft(this.full, this.unsaved ? { base: this.base, text: this.mine } : null);
  }
  leave() {
    if (!this.full) return;
    this.keep();
    this.places.set(this.full, { x: this.editor.x, y: this.editor.y });
    this.editor.close();
    this.full = this.outside = this.failed = this.author = this.comparing = null;
  }

  async file(repo, open, key, line, cx) {
    const full = `${repo.root}/${open.path}`;
    const disk = await textOf(full);
    if (this.key !== key || (this.saving && this.full === full)) return;
    if (this.full === full && this.locked && disk !== this.base) this.leave(); // only its start is shown: open it again
    if (this.full !== full) {
      const draft = drafts()[full],
        mine = draft && draft.text !== disk ? draft : null;
      if (disk === null && !mine) throw gone(repo, open.path);
      if (disk?.includes("\0")) throw new Error("Binary file, no preview");
      const text = mine?.text ?? disk;
      this.locked = text.length > MAX_CHARS;
      this.base = mine ? mine.base : disk;
      this.outside = mine && mine.base !== disk ? { text: disk } : null;
      this.crlf = /\r\n/.test(text) && !/(^|[^\r])\n/.test(text);
      const shown = this.locked ? text.slice(0, MAX_CHARS) + "\n… (the rest is not shown)" : this.crlf ? text.replace(/\r\n/g, "\n") : text;
      this.editor.open(
        shown,
        langOf(open.path, shown.slice(0, 200).split("\n")[0]),
        open.path.includes(".") ? open.path.split(".").pop() : "txt",
        this.locked,
        cx,
      );
      this.full = full;
      this.failed = null;
      if (draft && !mine) keepDraft(full, null);
      const place = this.places.get(full);
      if (place) this.editor.move(place.x, place.y);
    } else if (disk !== this.base && !this.locked) this.changed(disk, cx);
    else if (this.outside) this.outside = this.comparing = null; // it was put back
    this.note = null;
    if (line) this.editor.go(line);
  }

  /** A Markdown file as a page to read, with what you typed and didn't save. */
  async preview(repo, open, key) {
    const full = `${repo.root}/${open.path}`;
    const disk = await textOf(full);
    if (this.key !== key) return;
    const text = drafts()[full]?.text ?? disk;
    if (text === null) throw gone(repo, open.path);
    if (text.includes("\0")) throw new Error("Binary file, no preview");
    if (text === this.text && this.page !== null) return;
    this.text = text;
    this.cut = text.length > MAX_PAGE;
    const page = text.slice(0, MAX_PAGE);
    if (tooDeep(page)) throw new Error("No preview: too much in this file is inside of something else. Switch to File to read it");
    this.page = forReading(page);
    this.note = null;
  }
  /** That page. */
  reads(open, root, t) {
    if (!this.page.trim()) return this.empty(t, "This file is empty", open.path);
    return v_flex()
      .id(`viewer-page-${root}/${open.path}`)
      .flex_1()
      .min_h(0)
      .overflow_y_scrollbar()
      .child(
        div()
          .w_full()
          .max_w(760)
          .px(22)
          .pt(14)
          .pb(28)
          .child(
            TextView.markdown(`viewer-markdown-${root}/${open.path}`, this.page)
              .raw_html(false)
              .selectable(true)
              .on_link_click((href, cx) => {
                const to = linkOf(href, open.path);
                if (to?.url) openUrl(cx, to.url);
                else if (to) openFile(root, to.file, modeFor(root, to.file, to.line), to.line);
              })
              .text_size(TEXT.lead)
              .line_height("20px")
              .text_color(t.foreground),
          ),
      );
  }

  /** The file changed on disk, by Claude or git: shown at once, unless that would throw away what was typed here. */
  changed(disk, cx) {
    if (disk === this.mine) {
      this.base = disk;
      this.outside = null;
      this.keep();
    } else if (this.unsaved) {
      if (this.outside?.text !== disk) this.comparing = null;
      this.outside = { text: disk };
    } else if (disk === null) throw new Error("This file was deleted. Switch to Diff to see what it held.");
    else this.load(disk, cx);
  }
  load(disk, cx) {
    this.base = disk;
    this.outside = this.failed = this.comparing = null;
    this.crlf = /\r\n/.test(disk) && !/(^|[^\r])\n/.test(disk);
    this.editor.replace(this.crlf ? disk.replace(/\r\n/g, "\n") : disk, cx);
    this.keep();
  }

  /** Source Control asks for it: what was typed last is only known here. */
  saveIfAsked(cx) {
    const ask = kept.saveAsk.get();
    if (!ask || ask.at === this.saveAsked) return;
    this.saveAsked = ask.at;
    if (ask.path === this.full) this.save(cx);
  }
  save(cx, over = false) {
    if (!this.unsaved || this.saving) return;
    if (over) this.base = this.outside.text;
    else if (this.outside) return; // the bar asks which one to keep
    const { full, base, mine: text } = this;
    this.saving = true;
    this.failed = null;
    cx.spawn(async cx => {
      try {
        await writeTextFile(full, text, base); // refuses when the file is no longer `base`
        if (this.full === full) {
          this.base = text;
          this.outside = this.comparing = null;
          this.keep();
        } else if (drafts()[full]?.text === text) keepDraft(full, null);
      } catch (e) {
        const disk = await readTextFile(full).catch(() => undefined);
        if (this.full === full) {
          if (disk !== undefined && disk !== base) this.outside = { text: disk };
          else this.failed = String(e.message ?? e);
        }
      } finally {
        this.saving = false;
      }
      cx.notify();
    });
  }

  /** Shows what is different between the file on disk and your edits, or goes back to them. */
  compare(cx) {
    if (this.comparing) {
      this.comparing = this.rows = null;
      return;
    }
    this.comparing = true;
    const lines = compare(this.outside.text.replace(/\r\n/g, "\n"), this.editor.text);
    this.list.scroll_to_item(0);
    this.show(diffRows(lines.slice(0, MAX_ROWS)), langOf(this.open.path, firstLineOf(lines)), cx);
  }

  /** Over the text when it can't just be saved: what happened, and what to do about it. */
  bar(t) {
    const line = (color, words, ...buttons) =>
      h_flex()
        .flex_none()
        .flex_wrap()
        .px(14)
        .py(6)
        .gap(8)
        .items_center()
        .bg(color + TINT.soft)
        .text_size(TEXT.body)
        .text_color(t.foreground)
        .child(div().flex_1().min_w(130).child(words))
        .children(
          buttons.map(([id, label, fn]) =>
            press(
              h_flex()
                .id(id)
                .flex_none()
                .h(22)
                .px(9)
                .items_center()
                .rounded(ROUND.item)
                .text_size(TEXT.small)
                .bg(t.raised)
                .hover(s => s.bg(t.hover))
                .child(label),
              fn,
            ),
          ),
        );
    if (this.outside)
      return line(
        t.warning,
        this.outside.text === null
          ? "This file was deleted while you were editing it"
          : this.comparing
            ? "Red is only on disk, green is only in your edits"
            : "This file changed on disk while you were editing it",
        ...(this.outside.text === null
          ? []
          : [
              ["outside-compare", this.comparing ? "Back to editing" : "Compare", (_e, cx) => this.compare(cx)],
              ["outside-load", "Drop my edits", (_e, cx) => this.load(this.outside.text, cx)],
            ]),
        ["outside-keep", "Save mine over it", (_e, cx) => this.save(cx, true)],
      );
    if (this.failed) return line(t.negative, `Not saved: ${this.failed}`);
    const { root } = kept.git.get() ?? {},
      open = this.open;
    if (!this.full && open && drafts()[`${root}/${open.path}`])
      return line(
        t.warning,
        open.mode === "preview"
          ? "This has your edits, and they aren't saved yet"
          : `You have edits in this file that aren't saved, so they aren't in ${open.mode === "history" ? "its history" : "this diff"}`,
        [
          "unsaved-save",
          "Save",
          (_e, cx) =>
            cx.spawn(async cx => {
              await saveUnsaved(root, [open.path]).catch(e => report("Couldn't save", e, current()));
              cx.notify();
            }),
        ],
      );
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
      const all = r.stdout.split("\n"),
        at = all.findIndex(l => l.startsWith("@@"));
      if (at < 0) throw new Error(f.binary ? "Binary file changed" : "Only the file's mode changed");
      lines = all.slice(at);
    }
    if (this.key !== key) return;
    if (!lines.length)
      throw new Error(
        `Nothing changed since the last commit${repo.all?.some(f => f.path === open.path) ? ". Switch to Branch for what its commits changed." : ""}`,
      );
    this.lay(lines, open.path, cx);
  }
  /** What all commits of the branch changed in it. */
  async whole(repo, open, key, cx) {
    if (!repo.fork) throw new Error("There is nothing to compare this branch with");
    const r = await git(repo.root, ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", repo.fork, "HEAD", "--", open.path]);
    if (this.key !== key) return;
    if (r.code !== 0) throw new Error(r.stderr.trim() || "git diff failed");
    this.patch(r.stdout, open.path, "The branch's commits don't change this file", cx);
  }
  /** Shows a diff as git printed it, or says why there is none. */
  patch(text, path, none, cx) {
    const all = text.split("\n"),
      at = all.findIndex(l => l.startsWith("@@"));
    if (at < 0) throw new Error(/^Binary files /m.test(text) ? "Binary file changed" : text.trim() ? "Nothing to show as text" : none);
    this.lay(all.slice(at), path, cx);
  }
  /** What the last request to the AI tool changed in it, and nothing else. Asked for once while nothing new can have come, and never twice at a time. */
  async request(repo, open, key, cx) {
    const was = this.did ?? {},
      goes = Boolean(kept.asked.get()?.[repo.root]),
      now = [key, kept.undone.get(), goes ? repo.stamp : ""].join("\0");
    if (was.now === now && (this.rows || this.note !== "Loading…")) return;
    if (was.busy || (was.key === key && Date.now() < was.due)) {
      this.stamp = null; // then it is looked at again
      return;
    }
    const did = (this.did = { key, busy: true, due: 0 }),
      began = Date.now();
    try {
      const { text } = await tool("undo.py", ["lines", repo.root, open.path], 60000, { data: true });
      if (this.key !== key) return;
      did.now = now;
      if (text === null) throw new Error("There is no last request to show anymore");
      this.patch(text, open.path, "The last request didn't change this file", cx);
    } finally {
      did.busy = false;
      did.due = Date.now() + Math.max(2000, 4 * (Date.now() - began));
    }
  }
  /** Puts what git printed on screen, unless it is there already. */
  lay(lines, path, cx) {
    const text = lines.join("\n");
    if (text === this.text && this.rows) return;
    this.text = text;
    this.cut = lines.length > MAX_ROWS;
    this.note = null;
    this.show(diffRows(lines.slice(0, MAX_ROWS)), langOf(path, firstLineOf(lines)), cx);
  }

  /** Puts a diff's rows on screen at once; their colors follow in small steps. */
  show(rows, lang, cx) {
    this.rows = rows;
    this.spans = null;
    this.step = stepOf(rows);
    this.longest = rows.reduce((n, r) => Math.max(n, r.text.length), 0);
    cx.notify();
    cx.spawn(async cx => {
      const job = highlightJob(rows, lang);
      for (let done = null; !done && this.rows === rows;) {
        done = highlightStep(job, 10);
        if (done) {
          this.spans = done;
          cx.notify();
        } else await cx.sleep(1);
      }
    });
  }

  /** The file's commits, newest first. One is opened at once if the line at the bottom of the file led here. */
  async history(repo, open, key, cx) {
    const r = await git(repo.root, [...LOG, `--max-count=${MAX_COMMITS}`, "--", open.path]);
    if (this.key !== key) return;
    const past = r.code === 0 ? parseLog(r.stdout) : [];
    if (!past.length) throw new Error("No history yet: this file was never committed");
    this.past = past;
    this.note = null;
    const wanted = this.wanted && past.find(c => c.sha === this.wanted);
    this.wanted = null;
    if (wanted) this.look(wanted, cx);
  }
  /** Opens one of these commits: what it changed in this file. */
  look(commit, cx) {
    const { root } = kept.git.get(),
      before = this.past[this.past.indexOf(commit) + 1]?.path; // it may have had another name
    this.commit = commit;
    this.rows = null;
    this.said = "Loading…";
    this.list.scroll_to_item(0);
    cx.spawn(async cx => {
      const r = await git(root, [
        "show",
        "--format=",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "-M",
        commit.sha,
        "--",
        ...new Set([commit.path, before].filter(Boolean)),
      ]);
      if (this.commit !== commit) return;
      const lines = r.stdout.split("\n"),
        at = lines.findIndex(l => l.startsWith("@@"));
      this.said =
        at < 0 ? (r.code !== 0 ? r.stderr.trim() : /^rename /m.test(r.stdout) ? "This commit only renamed the file" : "Nothing to show as text") : null;
      if (at >= 0) this.show(diffRows(lines.slice(at, at + MAX_ROWS)), langOf(commit.path, firstLineOf(lines)), cx);
      cx.notify();
    });
  }
  /** Opens the pull request that brought a commit in. */
  pull(commit, cx) {
    if (this.asking) return;
    this.asking = true;
    cx.spawn(async cx => {
      try {
        const { url } = await tool("history.py", ["pull", kept.git.get().root, commit.sha], 60000);
        if (url) openUrl(cx, url);
        else notify({ title: "No pull request found", body: "This commit came in without one, or its code host isn't known.", timeout: 6000 });
      } catch (e) {
        report("The pull request couldn't be found", e, current());
      }
      this.asking = false;
      cx.notify();
    });
  }

  /** Who last changed the line that the cursor is on. Asked for once the cursor rests; edits that aren't saved would shift the lines. */
  async blame(cx) {
    const { full, stamp } = this,
      path = this.open?.path;
    if (!full || !path || this.blaming || this.locked || !this.editor.code || window()?.active === false) return;
    const line = this.unsaved ? 0 : this.editor.row,
      key = [full, stamp, line].join("\0");
    if (key === this.blamed) return;
    if (key !== this.resting) {
      this.resting = key;
      return;
    }
    this.blamed = key;
    this.blaming = true;
    const r = line ? await git(kept.git.get().root, ["blame", "--porcelain", "--no-textconv", "-L", `${line},${line}`, "--", path]).catch(() => null) : null;
    this.blaming = false;
    if (this.full === full) {
      this.author = r?.code === 0 ? parseBlame(r.stdout) : null;
      cx.notify();
    }
  }

  /** The quiet line under a file. Always there, so that the text doesn't jump. */
  byline(open, root, t) {
    const a = this.author,
      row = h_flex().id("viewer-blame").flex_none().h(24).px(14).gap(6).items_center().border_t(1).border_color(t.input).text_size(TEXT.note).text_color(t.dim);
    if (!a) return row;
    return press(row.hover(s => s.text_color(t.muted)).tooltip("Who last changed this line. Click to see that change."), () => {
      this.wanted = a.sha;
      openFile(root, open.path, "history");
    })
      .child(icon("clock", 11, t.dim))
      .child(
        div()
          .flex_none()
          .child(`${a.who}, ${when(a.at)}`),
      )
      .child(div().min_w(0).truncate().child(`·  ${a.text}`));
  }

  /** Under what a branch changed in a file: how far you are with its files, and the way to the next one. */
  reading(open, repo, t) {
    const all = repo.all ?? [],
      f = all.find(f => f.path === open.path);
    if (!f?.blob || all.length < 2) return [];
    const done = isRead(repo.root, f),
      n = readIn(repo.root, all),
      total = repo.more ? `the first ${all.length}` : all.length, // git.js lists no more
      over = n === all.length && !repo.more,
      next = all.length - n > (done ? 0 : 1); // which one is only worked out at the click: that takes too long for a drawing
    return [
      h_flex()
        .id("viewer-reading")
        .flex_none()
        .h(40)
        .pl(14)
        .pr(SPACE.normal)
        .gap(SPACE.normal)
        .items_center()
        .border_t(1)
        .border_color(t.input)
        .text_size(TEXT.body)
        .text_color(over ? t.positive : t.muted)
        .when(over, el => el.child(icon("circle-check", ICON.normal, t.positive)))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .child(over ? `All ${total} files read` : n ? `${n} of ${total} files read` : `${all.length} files to read`),
        )
        .when(done, el => el.child(button("viewer-unread", "Not read yet", "quiet", t, () => setRead(repo.root, f, false), { size: "compact" })))
        .when(!done || next, el =>
          el.child(
            button(
              "viewer-read",
              done ? "Next file" : next ? "Read, next file" : "Read",
              "main",
              t,
              () => {
                if (!done) setRead(repo.root, f, true);
                const to = nextUnread(repo.root, all, f.path);
                if (to) openFile(repo.root, to.path, "branch");
              },
              {
                size: "compact",
                tip: next ? `${done ? "Opens" : "Ticks this one off, and opens"} the next one in the list` : "Ticks the last one off",
                mark: done ? null : "check",
              },
            ),
          ),
        ),
    ];
  }

  /** The list of commits, or the one that was opened. */
  commits(t) {
    const row = 44,
      list = this.past;
    if (this.commit) {
      const c = this.commit;
      return v_flex()
        .flex_1()
        .min_h(0)
        .child(
          h_flex()
            .flex_none()
            .h(row)
            .pl(8)
            .pr(10)
            .gap(8)
            .items_center()
            .border_b(1)
            .border_color(t.input)
            .child(
              press(
                h_flex()
                  .id("history-back")
                  .flex_none()
                  .size(26)
                  .items_center()
                  .justify_center()
                  .rounded(ROUND.item)
                  .hover(s => s.bg(t.hover))
                  .tooltip("All changes to this file")
                  .child(icon("chevron-left", 14, t.muted)),
                () => {
                  this.commit = null;
                  this.rows = null;
                  this.list.scroll_to_item(0);
                },
              ),
            )
            .child(
              v_flex()
                .flex_1()
                .min_w(0)
                .child(div().truncate().text_size(TEXT.control).child(c.text))
                .child(
                  div()
                    .truncate()
                    .text_size(TEXT.note)
                    .text_color(t.dim)
                    .child(`${c.who}, ${when(c.at)}  ·  ${c.sha.slice(0, 7)}`),
                ),
            )
            .child(
              press(
                h_flex()
                  .id("history-pull")
                  .flex_none()
                  .h(24)
                  .px(9)
                  .gap(6)
                  .items_center()
                  .rounded(ROUND.item)
                  .text_size(TEXT.small)
                  .bg(t.raised)
                  .hover(s => s.bg(t.hover))
                  .tooltip("Opens the pull request that brought this in")
                  .child(this.asking ? icon("spinner", 12, t.dim).spin(900) : icon("git-branch", 12, INK.pull))
                  .child("Pull request"),
                (_e, cx) => this.pull(c, cx),
              ),
            ),
        )
        .child(this.rows ? this.lines(t) : this.empty(t, this.said, c.path));
    }
    return div()
      .flex_1()
      .min_h(0)
      .relative()
      .child(
        v_virtual_list(
          "viewer-past",
          list.length,
          row,
          i => list[i].sha,
          range =>
            list.slice(range.start, range.end).map(c =>
              h_flex()
                .w_full()
                .h(row)
                .px(14)
                .gap(10)
                .items_center()
                .cursor_pointer()
                .hover(s => s.bg(t.hover))
                .child(div().w(7).h(7).flex_none().rounded(circle(7)).bg(INK.pull))
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .child(div().truncate().text_size(TEXT.control).child(c.text))
                    .child(div().truncate().text_size(TEXT.note).text_color(t.dim).child(c.who)),
                )
                .child(div().flex_none().text_size(TEXT.note).text_color(t.dim).child(when(c.at))),
            ),
        )
          .on_item_click((sha, cx) => {
            const c = this.past?.find(c => c.sha === sha);
            if (c) this.look(c, cx);
          })
          .size_full()
          .track_scroll(this.list),
      )
      .child(Scrollbar.vertical("viewer-past").viewport_from_layout().absolute().inset_0());
  }

  size() {
    return prefers("code_size");
  }

  lines(t) {
    const size = this.size(),
      row = Math.ceil(size * 1.5),
      char = size * 0.64,
      rows = this.rows,
      c = colors(t),
      rainbow = prefers("indent_rainbow");
    const before = num => num * 2 + 22,
      digits = String(rows.reduce((n, r) => Math.max(n, r.now ?? 0, r.old ?? 0), 0)).length,
      num = Math.ceil(digits * char) + 10;
    const number = (n, tone) =>
      div()
        .flex_none()
        .w(num)
        .pr(6)
        .text_right()
        .text_color(tone ? legible(t.dim, t, tone + TINT.soft, { ground: t.background }) : t.dim)
        .child(n === undefined ? "" : String(n));
    const code = (text, spans) => {
      if (!rainbow) return renderLine(div, text, spans, c);
      const { levels, rest, spans: left } = indentOf(text, spans, this.step); // the spaces themselves are drawn, so the code keeps its columns
      return [
        ...levels.map((s, i) =>
          h_flex()
            .flex_none()
            .h_full()
            .whitespace_nowrap()
            .bg(RAINBOW[i % RAINBOW.length])
            .child(s),
        ),
        ...renderLine(div, rest, left, c),
      ];
    };
    const list = v_virtual_list(
      "viewer-diff",
      rows.length,
      row,
      i => String(i),
      range =>
        rows.slice(range.start, range.end).map((r, k) => {
          if (r.kind === "@")
            return h_flex()
              .w_full()
              .h(row)
              .pl(before(num))
              .items_center()
              .bg(t.raised)
              .text_color(t.dim)
              .whitespace_nowrap()
              .text_size(size - 1.5)
              .child(`Line ${r.now}${r.text ? `  ·  ${r.text}` : ""}`);
          const tone = r.kind === "+" ? t.ansi2 : r.kind === "-" ? t.ansi1 : null;
          return h_flex()
            .w_full()
            .h(row)
            .items_center()
            .when(Boolean(tone), el => el.bg(tone + TINT.soft))
            .child(number(r.old, tone))
            .child(number(r.now, tone))
            .child(
              div()
                .flex_none()
                .w(20)
                .text_center()
                .text_color(tone ? legible(tone, t, tone + TINT.soft, { ground: t.background }) : t.dim)
                .child(r.kind),
            )
            .children(code(r.text, this.spans?.[range.start + k] ?? []));
        }),
    )
      .size_full()
      .track_scroll(this.list);
    return div()
      .flex_1()
      .min_h(0)
      .relative()
      .font_family(mono())
      .text_size(size)
      .child(
        div()
          .id("viewer-wide")
          .size_full()
          .overflow_x_scrollbar()
          .child(
            div()
              .w_full()
              .min_w(before(num) + 24 + this.longest * char)
              .h_full()
              .child(list),
          ),
      )
      .child(Scrollbar.vertical("viewer-diff").viewport_from_layout().absolute().inset_0());
  }

  empty(t, title, body, ...more) {
    return v_flex()
      .flex_1()
      .min_h(0)
      .items_center()
      .justify_center()
      .gap(6)
      .px(24)
      .text_center()
      .child(icon("file-text", 26, t.dim))
      .child(div().text_size(TEXT.lead).text_color(t.muted).child(title))
      .child(div().text_size(TEXT.body).text_color(t.dim).child(body))
      .children(more);
  }

  /** Nothing is chosen yet, or something is missing: the steps that lead to a first task. */
  guide(t) {
    const now = kept.setup.get(),
      all = steps(now, kept.config.get()),
      fit = able(now);
    const link = (id, words) =>
      press(
        div()
          .id(id)
          .text_size(TEXT.body)
          .text_color(t.accent)
          .hover(s => s.text_color(t.foreground))
          .child(words),
        openSetup,
      );
    if (fit)
      return v_flex()
        .flex_1()
        .min_h(0)
        .items_center()
        .justify_center()
        .gap(6)
        .px(24)
        .text_center()
        .child(icon("circle-check", 26, t.positive))
        .child(div().text_size(TEXT.title).font_semibold().child("Ready to work"))
        .child(
          div()
            .max_w(340)
            .text_size(TEXT.control)
            .line_height("18px")
            .text_color(t.muted)
            .child("Open a worktree at the top. Its files, chat, ticket and pull request open here."),
        )
        .when(all.at(-1).state !== "done", el => el.child(link("guide-tickets", "Connect your tickets (optional)")));
    const mark = s =>
      s.state === "done"
        ? h_flex()
            .flex_none()
            .w(22)
            .h(22)
            .items_center()
            .justify_center()
            .rounded(circle(22))
            .bg(t.positive + TINT.soft)
            .child(icon("check", 13, t.positive))
        : s.state === "checking" && !this.unsure
          ? h_flex()
              .flex_none()
              .w(22)
              .h(22)
              .items_center()
              .justify_center()
              .child(icon("spinner", 13, t.dim).spin(900))
          : h_flex()
              .flex_none()
              .w(22)
              .h(22)
              .items_center()
              .justify_center()
              .rounded(circle(22))
              .bg(setupColor(t) + TINT.soft)
              .text_size(TEXT.body)
              .font_semibold()
              .text_color(legible(setupColor(t), t, setupColor(t) + TINT.soft))
              .child(String(all.indexOf(s) + 1));
    return v_flex()
      .id("guide")
      .flex_1()
      .min_h(0)
      .overflow_y_scroll()
      .items_center()
      .justify_center()
      .p(24)
      .child(
        v_flex()
          .w_full()
          .max_w(400)
          .gap(18)
          .child(
            v_flex()
              .gap(4)
              .child(div().text_size(TEXT.heading).font_semibold().child("Get started"))
              .child(
                div()
                  .text_size(TEXT.control)
                  .line_height("18px")
                  .text_color(t.muted)
                  .child(
                    this.unsure && !now
                      ? "What is signed in couldn't be checked. The setup shows why."
                      : "BranchCanopy gives each branch its own files, chat, ticket and pull request.",
                  ),
              ),
          )
          .children(
            all.map(s =>
              h_flex()
                .items_start()
                .gap(12)
                .child(mark(s))
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(4)
                    .child(
                      h_flex()
                        .min_h(22)
                        .gap(8)
                        .items_center()
                        .child(
                          div()
                            .min_w(0)
                            .text_size(TEXT.lead)
                            .font_medium()
                            .text_color(s.state === "next" ? t.foreground : t.muted)
                            .child(s.title),
                        )
                        .when(Boolean(s.optional), el => el.child(chip("Optional", t.dim, t))),
                    )
                    .when(s.state === "next", el =>
                      el.child(div().text_size(TEXT.body).line_height("17px").text_color(t.muted).child(s.about)).child(
                        h_flex()
                          .pt(4)
                          .gap(8)
                          .child(button(`guide-${s.id}`, s.action, "main", t, () => openSetup(s.id)))
                          .when(Boolean(s.skip), el =>
                            el.child(button("guide-skip", "Not now", "quiet", t, () => skipHost(), { tip: "Worktrees, chats and commits work without it" })),
                          ),
                      ),
                    ),
                ),
            ),
          )
          .when(this.unsure && !now, el => el.child(link("guide-setup", "Open the setup"))),
      );
  }

  /** The line to open elsewhere: the cursor's, or the first change of a diff. */
  get line() {
    return this.full ? this.editor.row : (this.rows && !this.commit && this.rows.find(r => r.kind === "+" && r.now)?.now) || 1;
  }
  /** Opens the file in your own editor. It gets what is saved: edits that aren't stay here. */
  elsewhere(open, root, cx) {
    if (this.starting) return;
    this.starting = true;
    cx.spawn(async cx => {
      try {
        await tool("ide.py", ["open", root, open.path, String(this.line)], 20000, { config: true, data: false });
      } catch (e) {
        notify({ title: "The file wasn't opened", body: String(e.message ?? e), level: "warning", timeout: 10000 });
      } finally {
        this.starting = false;
        cx.notify();
      }
    });
  }

  /** Closes the open file. What was typed and not saved is kept, like when another file is opened. */
  close(root, cx) {
    closeFile(root);
    this.sync(cx);
  }

  render() {
    const t = theme(),
      repo = kept.git.get(),
      open = repo && opened(repo.root),
      f = open && repo.files.find(f => f.path === open.path);
    const root = v_flex()
      .id("canopy-viewer")
      .size_full()
      .min_h(0)
      .overflow_hidden()
      .border_t(2)
      .border_r(2)
      .border_b(2)
      .rounded_tr(ROUND.card)
      .rounded_br(ROUND.card)
      .border_color(frameColor(t))
      .text_color(t.foreground)
      .on_size_change((size, cx) => {
        this.width = zoomed(size).w;
        cx.notify();
      })
      .track_focus(this.keys)
      .on_key_down((e, cx) => {
        const save = e.keystroke === "cmd-s" || e.keystroke === "ctrl-s",
          close = open && e.keystroke === "ctrl-w"; /* Herdr's own Cmd+W closes a tab of the chat */
        if (save) this.save(cx);
        else if (close) this.close(repo.root, cx);
        else if (!shortcut(e)) return;
        cx.stop_propagation();
        cx.notify();
      });
    const all = worktrees(),
      set = kept.setup.get();
    if (!open && all.length && all.every(isHome) && (!set || able(set)) && (current(all) || !anythingNext(t)))
      return root.child(
        this.empty(
          t,
          "No worktrees yet",
          "Each ticket gets a branch and a folder of its own, made from the newest default branch",
          h_flex()
            .pt(SPACE.normal)
            .child(button("viewer-new", "New Worktree", "main", t, () => newWorktree((current(all) ?? all[0]).repo), { mark: "plus" })),
        ),
      );
    if (this.guiding) return root.child(able(kept.setup.get()) && anythingNext(t) ? nextPage(t) : this.guide(t));
    if (!open) return root.child(this.empty(t, "No file open", "Pick a file, a search result or a change on the left"));
    const editor = prefers("editor") === "other" ? "your editor" : (EDITORS[prefers("editor")] ?? "your editor");
    const at = open.path.lastIndexOf("/"),
      bar = this.bar(t),
      whole = repo.all?.find(f => f.path === open.path),
      asked = kept.request.get(),
      last = asked?.path === repo.root && asked.files.find(f => f.path === open.path),
      counts = open.mode === "branch" ? whole : open.mode === "request" ? last : f;
    const mode = (id, label) =>
      press(
        h_flex()
          .id(`mode-${id}`)
          .h(20)
          .px(9)
          .items_center()
          .rounded(ROUND.chip)
          .text_size(TEXT.small)
          .bg(open.mode === id ? t.selected : t.canvas)
          .text_color(open.mode === id ? t.foreground : t.dim)
          .hover(s => s.text_color(t.foreground))
          .child(label),
        () => openFile(repo.root, open.path, id),
      );
    // What gives way when there is less room, in this order: words that a tooltip has too, the counts, and then the three ways to look get a line of their own.
    const wide = this.width ?? 900,
      page = isMarkdown(open.path),
      low = wide < 400 + (page ? 45 : 0) + (last ? 45 : 0),
      key = onMac() ? "⌘S" : "Ctrl+S",
      modes = h_flex()
        .when(!low, el => el.flex_none())
        .when(low, el => el.flex_wrap())
        .p(2)
        .gap(2)
        .rounded(ROUND.control)
        .bg(t.canvas)
        .when(page, el => el.child(mode("preview", "Preview")))
        .child(mode("file", "File"))
        .when(Boolean(f) || open.mode === "diff", el => el.child(mode("diff", "Diff")))
        .when(Boolean(whole) || open.mode === "branch", el =>
          el.child(mode("branch", "Branch").tooltip(`All that this branch changed in it, compared to ${repo.base ?? "where it began"}`)),
        )
        .when(Boolean(last) || open.mode === "request", el =>
          el.child(mode("request", "Request").tooltip("What your last request changed in it, and nothing else")),
        )
        .child(mode("history", "History"));
    return root
      .child(
        h_flex()
          .flex_none()
          .h(38)
          .pl(14)
          .pr(8)
          .gap(8)
          .items_center()
          .border_b(1)
          .border_color(t.input)
          .text_size(TEXT.control)
          .child(icon("mods/files/file.svg", 14, (f ?? whole) ? t[MARK[(f ?? whole).status]] : t.dim))
          .child(
            div()
              .min_w(0)
              .flex_shrink_1()
              .max_w(320)
              .truncate()
              .font_medium()
              .child(open.path.slice(at + 1)),
          )
          .child(
            closeX(
              "viewer-close",
              20,
              `Close this file (Ctrl+W)${this.unsaved ? "\nYour unsaved edits are kept for when you open it again" : ""}`,
              t,
              (_e, cx) => this.close(repo.root, cx),
            ),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(TEXT.small)
              .text_color(t.dim)
              .child(open.path.slice(0, Math.max(0, at))),
          )
          .when(Boolean(counts?.add) && wide > 440, el => el.child(chip(`+${counts.add}`, t.positive, t)))
          .when(Boolean(counts?.del) && wide > 440, el => el.child(chip(`−${counts.del}`, t.negative, t)))
          .when(this.unsaved && !this.outside, el =>
            // else the bar under this asks which one to keep
            el.child(
              button("viewer-save", this.saving ? "Saving…" : wide > 640 ? `Save  ${key}` : "Save", "main", t, (_e, cx) => this.save(cx), {
                size: "compact",
                tip: `Save this file (${key})`,
              }),
            ),
          )
          .when((f ?? whole)?.status !== "D", el =>
            el.child(
              press(
                h_flex()
                  .id("viewer-elsewhere")
                  .flex_none()
                  .h(24)
                  .px(8)
                  .gap(6)
                  .items_center()
                  .rounded(ROUND.item)
                  .text_size(TEXT.small)
                  .text_color(t.muted)
                  .hover(s => s.bg(t.hover).text_color(t.foreground))
                  .tooltip(this.unsaved ? `Opens the saved file in ${editor}. Your unsaved edits stay here.` : `Open in ${editor}, at the same line`)
                  .child(icon("mods/canopy/external.svg", 12, t.dim))
                  .when(wide > 560, el => el.child(this.starting ? "Opening…" : `Open in ${editor}`)),
                (_e, cx) => this.elsewhere(open, repo.root, cx),
              ),
            ),
          )
          .when(!low, el => el.child(modes)),
      )
      .when(low, el => el.child(h_flex().flex_none().px(8).py(5).border_b(1).border_color(t.input).child(modes)))
      .when(Boolean(bar), el => el.child(bar))
      .child(
        this.note
          ? this.empty(t, this.note, open.path)
          : this.full && this.comparing
            ? this.lines(t)
            : this.full
              ? this.editor.render(t)
              : this.page !== null && this.page !== undefined
                ? this.reads(open, repo.root, t)
                : this.past
                  ? this.commits(t)
                  : this.rows
                    ? this.lines(t)
                    : div(),
      )
      .when(Boolean(this.full) && !this.locked, el => el.child(this.byline(open, repo.root, t)))
      .children(open.mode === "branch" ? this.reading(open, repo, t) : [])
      .when(open.mode === "preview" && this.cut && !this.note, el =>
        el.child(div().flex_none().px(14).py(5).text_size(TEXT.small).text_color(t.dim).child("Only the beginning is shown. Switch to File for all of it")),
      )
      .when(["diff", "branch", "request"].includes(open.mode) && this.cut && !this.note, el =>
        el.child(div().flex_none().px(14).py(5).text_size(TEXT.small).text_color(t.dim).child(`Only the first ${MAX_ROWS} lines are shown`)),
      );
  }
}
