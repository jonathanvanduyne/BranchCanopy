// The code island's left half: the worktree's files, a search in them, and what changed. Picking anything shows it in the viewer.
import { div } from "gpui-kit";
import { Input, InputState, Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { checking } from "herdr";
import { listen, shortcut } from "./commands.js";
import { MARK, current, drafts, frameColor, icon, nothingYet, onWindows, openFile, opened, ownerOf, press, script, zoomed } from "./data.js";
import { Repo, git } from "./git.js";
import { grip } from "./grip.js";
import { bring } from "./islands.js";
import { kept } from "./kept.js";
import { takesBack, writes } from "./keys.js";
import { ancestors, find } from "./parse.js";
import { parts } from "./pulls.js";
import { Search } from "./search.js";
import { ROUND, TEXT, circle } from "./sizes.js";
import { pathRow, rowHigh } from "./source-view.js";
import { Source } from "./source.js";
import { theme } from "./theme.js";
import { readdir } from "fs/promises";

const TABS = [
  ["files", "files", "Files"],
  ["changes", "git-branch", "Source Control"],
  ["search", "search", "Search"],
];
const PER_FOLDER = 500,
  FOUND = 300;
// kind and name of everything in a folder but .git, NUL separated
const LIST =
  'for d; do n=0; for p in "$d"/* "$d"/.[!.]* "$d"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt ' +
  PER_FOLDER +
  ' ] && break; done; if [ -d "$d" ]; then printf "end\\0\\0"; else printf "gone\\0\\0"; fi; done';

/** What is in each of these folders, folders first. Null for one that can't be listed. */
async function directories(paths) {
  // Starting a shell is slow on Windows. Herdr can list a folder itself, but only in your home folder, and it doesn't tell where a link leads: elsewhere
  // those are common.
  const out = await Promise.all(
    paths.map(path =>
      onWindows()
        ? readdir(path, { withFileTypes: true }).then(
            all => all.filter(e => e.name !== ".git").map(e => ({ name: e.name, dir: e.isDirectory() })),
            () => null,
          )
        : null,
    ),
  );
  const left = paths.flatMap((_, i) => (out[i] ? [] : [i]));
  for (const some of parts(left.map(i => paths[i]))) {
    // one shell for all of them
    const r = await script(LIST, some),
      fields = r.stdout.split("\0");
    let list = [];
    for (let i = 0; i + 1 < fields.length; i += 2) {
      if (fields[i] !== "end" && fields[i] !== "gone") {
        list.push({ name: fields[i + 1], dir: fields[i] === "d" });
        continue;
      }
      out[left.shift()] = fields[i] === "end" ? list : null;
      list = [];
    }
  }
  return out.map(
    all =>
      all &&
      Object.assign(
        all.slice(0, PER_FOLDER).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)),
        { more: all.length > PER_FOLDER },
      ),
  );
}

export class Explorer {
  init(_props, cx) {
    this.reviewed = new Set(); // the teammates' worktrees whose changes were opened at once
    this.saved = new Map(); // folder -> its unfolded folders
    this.entries = new Map();
    this.folders = new Set();
    this.found = null;
    this.paths = null;
    this.tree = VirtualListScrollHandle.new();
    this.filter = this.field("Go to file", "filtering", cx => this.look(cx));
    this.filter.on("submit", (_e, cx) => {
      if (this.found?.length) {
        this.open(this.found[0]);
        cx.notify();
      }
    });
    this.source = new Source(this);
    this.search = new Search();
    this.search.init((path, line) => this.open(path, "file", line), cx);
    if (checking()) return;
    this.repo = new Repo();
    this.repo.start(
      cx,
      (folder, cx) => this.visit(folder, cx),
      (data, cx) => {
        this.review(data);
        return this.reload(cx);
      },
    );
    takesBack(cx);
    cx.timer.every(300, cx => {
      if (this.tab === "changes") this.source.look(cx);
      this.source.keep();
    });
    listen(cx, {
      files: () => this.show("files"),
      search: () => this.show("search"),
      changes: () => this.show("changes"),
    });
  }

  field(placeholder, flag, change) {
    const input = InputState.new({ placeholder });
    input.on("change", (_e, cx) => {
      change(cx);
      cx.notify();
    });
    input.on("focus", (_e, cx) => {
      writes(flag, input, true);
      this[flag] = true;
      cx.notify();
    });
    input.on("blur", (_e, cx) => {
      writes(flag, input, false);
      this[flag] = false;
      cx.notify();
    });
    return input;
  }

  /** Goes to a tab, with the keyboard in its field. */
  show(tab) {
    kept.tab.set(tab);
    bring("files");
    ({ files: this.filter, search: this.search.input, changes: this.source.message })[tab].focus();
  }
  get tab() {
    return kept.tab.get() ?? "files";
  }
  get root() {
    return this.repo?.data?.root ?? null;
  }

  /** A teammate's worktree is there to be reviewed: the first time it shows its changes at once, with the first file. */
  review(data) {
    const w = current();
    if (!w || w.path !== data.root || !ownerOf(w) || !data.all?.length || this.reviewed.has(w.path)) return;
    this.reviewed.add(w.path);
    if (kept.open.get()?.[data.root]) return;
    kept.tab.set("changes");
    this.open(data.all[0].path, "branch", null, false);
  }
  visit(folder, cx) {
    if (this.folder) this.saved.set(this.folder, this.folders);
    this.source.visit(this.folder, folder);
    this.folder = folder;
    this.folders = new Set(this.saved.get(folder));
    this.entries = new Map();
    this.found = this.paths = this.error = null;
    this.filter.set_value("");
    this.search.visit(null, cx);
    cx.notify();
  }

  /** Reads these folders of the worktree. One that is gone is folded away. */
  async load(...paths) {
    const root = this.root,
      folder = this.folder;
    if (!root) return;
    const lists = await directories(paths.map(path => (path ? `${root}/${path}` : root)));
    if (this.folder !== folder) return;
    paths.forEach((path, i) => {
      if (lists[i]) return this.entries.set(path, lists[i]);
      if (!path) throw new Error("Cannot list this folder");
      this.folders.delete(path);
      this.entries.delete(path);
    });
  }

  async reload(cx) {
    this.paths = null;
    if (this.search.root !== this.root) this.search.visit(this.root, cx);
    try {
      await this.load("", ...this.folders);
      this.error = null;
    } catch (e) {
      this.error = String(e.message ?? e);
    }
    if (this.filter.value().trim()) this.look(cx);
  }

  toggle(path, cx) {
    if (this.folders.delete(path)) return;
    this.folders.add(path);
    cx.spawn(async cx => {
      try {
        await this.load(path);
      } catch {
        this.folders.delete(path);
      }
      cx.notify();
    });
  }

  open(path, mode = "file", line = null, asked = true) {
    if (this.root) openFile(this.root, path, mode, line, asked);
  }

  /** Unfolds the tree down to the file the viewer shows, and scrolls to it. */
  reveal(path, cx) {
    cx.spawn(async cx => {
      await cx.sleep(1); // this is called while drawing, when nothing may ask for another draw
      const closed = ancestors(path).filter(folder => !this.folders.has(folder));
      for (const folder of closed) this.folders.add(folder);
      if (closed.length) await this.load(...closed);
      const at = this.rows().findIndex(r => r.path === path);
      cx.notify();
      await cx.sleep(60); // the list has to be laid out before it can scroll
      if (at >= 0) this.tree.scroll_to_item(at, "center");
    });
  }

  look(cx) {
    const query = this.filter.value().trim(),
      folder = this.folder;
    if (!query) {
      this.found = null;
      return;
    }
    if (this.paths) {
      ({ found: this.found, more: this.more } = find(this.paths, query, FOUND));
      return;
    }
    if (this.listing) return;
    this.listing = true;
    cx.spawn(async cx => {
      try {
        const r = await git(this.root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"]);
        if (this.folder === folder) this.paths = r.code === 0 ? r.stdout.split("\0").filter(Boolean) : [];
      } catch (e) {
        this.paths = [];
        this.error = String(e.message ?? e);
      } finally {
        this.listing = false;
      }
      if (this.paths) this.look(cx);
      cx.notify();
    });
  }

  rows(prefix = "", depth = 0, out = []) {
    const list = this.entries.get(prefix) ?? [];
    for (const e of list) {
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      out.push({ path, name: e.name, dir: e.dir, depth });
      if (e.dir && this.folders.has(path) && depth < 40) this.rows(path, depth + 1, out);
    }
    if (list.more) out.push({ path: `${prefix}/\0more`, note: `Only ${PER_FOLDER} of its entries are shown`, depth });
    return out;
  }

  box(input, on, t, extra) {
    return h_flex()
      .flex_none()
      .h(30)
      .px(9)
      .gap(7)
      .items_center()
      .rounded(ROUND.control)
      .bg(t.canvas)
      .border_1()
      .border_color(on ? t.accent : t.outline)
      .when(Boolean(extra), el => el.child(extra))
      .child(
        div()
          .id(`box-${input === this.filter ? "filter" : "message"}`)
          .flex_1()
          .min_w(0)
          .h_full()
          .cursor_text()
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(input).h_full().text_size(TEXT.control).text_color(t.foreground)),
      );
  }

  /** A list whose rows are only drawn while in view. It allows no click handlers inside, and reports clicks itself. */
  list(id, items, draw, pick, handle) {
    const list = v_virtual_list(
      id,
      items.length,
      rowHigh(),
      i => String(i),
      range => items.slice(range.start, range.end).map(draw),
    )
      .on_item_click((key, cx) => {
        const item = items[Number(key)];
        if (item) {
          pick(item, cx);
          cx.notify();
        }
      })
      .size_full();
    return div()
      .flex_1()
      .min_h(0)
      .relative()
      .child(
        div()
          .absolute()
          .inset_0()
          .child(handle ? list.track_scroll(handle) : list),
      )
      .child(Scrollbar.vertical(id).viewport_from_layout().absolute().inset_0());
  }

  files(t, shown) {
    if (!this.folder) return div().p(14).text_size(TEXT.body).line_height("17px").text_color(t.muted).child(nothingYet());
    const changed = new Map((this.repo?.data?.files ?? []).map(f => [f.path, f.status])),
      above = new Set([...changed.keys()].flatMap(ancestors));
    const paint = path => t[MARK[changed.get(path)]] ?? t.foreground;
    const unsaved = drafts(),
      high = rowHigh(), // the rows are drawn later, one by one: they needn't each look it up
      letter = path =>
        h_flex()
          .flex_none()
          .gap(6)
          .items_center()
          .text_size(TEXT.note)
          .text_color(paint(path))
          .when(Boolean(unsaved[`${this.root}/${path}`]), el => el.child(div().w(7).h(7).rounded(circle(7)).bg(t.foreground)))
          .child(changed.get(path) ?? "");
    const body = this.found
      ? this.list(
          "explorer-found",
          this.found,
          path => pathRow(path, t, shown).child(letter(path)),
          path => this.open(path),
        )
      : this.list(
          "explorer-tree",
          this.rows(),
          r =>
            r.note
              ? h_flex()
                  .w_full()
                  .h(high)
                  .pl(28 + r.depth * 14)
                  .items_center()
                  .text_size(TEXT.small)
                  .text_color(t.dim)
                  .child(r.note)
              : h_flex()
                  .id(`file-${r.path}`)
                  .relative()
                  .cursor_pointer()
                  .w_full()
                  .h(high)
                  .pl(10 + r.depth * 14)
                  .pr(12)
                  .gap(6)
                  .items_center()
                  .text_size(TEXT.control)
                  .bg(shown === r.path ? t.selected : t.background)
                  .hover(s => s.bg(t.hover))
                  .children(
                    Array.from({ length: r.depth }, (_, d) =>
                      div()
                        .absolute()
                        .top(0)
                        .left(16 + d * 14)
                        .w(1)
                        .h(high)
                        .bg(t.input),
                    ),
                  )
                  .child(r.dir ? icon(`mods/files/chevron-${this.folders.has(r.path) ? "down" : "right"}.svg`, 12, t.dim) : div().w(12).flex_none())
                  .child(icon(`mods/files/${r.dir ? "folder" : "file"}.svg`, 14, r.dir ? t.accent : t.dim))
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .truncate()
                      .text_color(r.dir ? (above.has(r.path) ? t.warning : t.muted) : paint(r.path))
                      .child(r.name),
                  )
                  .when(r.dir && above.has(r.path), el => el.child(div().flex_none().w(6).h(6).rounded(circle(6)).bg(t.warning)))
                  .when(!r.dir, el => el.child(letter(r.path))),
          (r, cx) => (r.note ? null : r.dir ? this.toggle(r.path, cx) : this.open(r.path)),
          this.tree,
        );
    const note =
      this.error ??
      (this.found
        ? this.found.length
          ? this.more && `The ${FOUND} best matches. Type more to narrow it down.`
          : "No file with that name"
        : !this.entries.get("")
          ? "Loading files…"
          : !this.entries.get("").length && "Empty folder");
    return v_flex()
      .flex_1()
      .min_h(0)
      .child(
        div()
          .flex_none()
          .px(10)
          .pt(10)
          .pb(8)
          .child(this.box(this.filter, this.filtering, t, icon("search", 13, t.dim))),
      )
      .when(Boolean(note), el => el.child(div().flex_none().px(14).py(4).text_size(TEXT.body).text_color(t.dim).child(note)))
      .child(body);
  }

  render(cx) {
    return this.draw(cx).child(grip(this, "files", theme()));
  }
  draw(cx) {
    const t = theme(),
      tab = this.tab,
      count = this.repo?.data?.files.length ?? 0,
      show = this.root ? opened(this.root) : null;
    if (show && show.at !== this.shownAt) {
      // something was just opened: find it in the tree too
      this.shownAt = show.at;
      if (this.entries.has("")) this.reveal(show.path, cx);
      else this.shownAt = null;
    }
    return v_flex()
      .id("canopy-explorer")
      .relative()
      .size_full()
      .min_h(0)
      .overflow_hidden()
      .border_t(2)
      .border_l(2)
      .border_b(2)
      .rounded_tl(ROUND.card)
      .rounded_bl(ROUND.card)
      .border_color(frameColor(t))
      .on_size_change((size, cx) => {
        this.width = zoomed(size).w;
        cx.notify();
      })
      .text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.keystroke === "cmd-s" || e.keystroke === "ctrl-s") {
          if (this.source.unsaved.length) this.source.save(cx);
        } else if (e.key === "escape" && this.source.picking && tab === "changes") this.source.pick(cx);
        else if (!shortcut(e)) return;
        cx.stop_propagation();
      })
      .child(
        h_flex()
          .flex_none()
          .h(38)
          .px(6)
          .gap(2)
          .items_center()
          .border_b(1)
          .border_color(t.input)
          .children(
            TABS.map(([id, name, label]) =>
              press(
                h_flex()
                  .id(`tab-${id}`)
                  .flex_none()
                  .h(26)
                  .px(8)
                  .gap(6)
                  .items_center()
                  .rounded(ROUND.item)
                  .text_size(TEXT.body)
                  .bg(tab === id ? t.selected : t.background)
                  .text_color(tab === id ? t.foreground : t.dim)
                  .when(id === "search", el => el.ml_auto())
                  .hover(s => s.bg(t.hover)),
                () => {
                  kept.tab.set(id);
                  if (id === "search") this.search.input.focus();
                },
              )
                .tooltip(label)
                .child(icon(name, 14, tab === id ? t.accent : t.dim))
                .when(tab === id || (this.width ?? 300) >= 290, el => el.child(label))
                .when(id === "changes" && count > 0, el =>
                  el.child(
                    h_flex()
                      .h(15)
                      .min_w(15)
                      .px(4)
                      .items_center()
                      .justify_center()
                      .rounded(circle(15))
                      .bg(t.solid)
                      .text_size(TEXT.mini)
                      .font_semibold()
                      .text_color(t.solid_foreground)
                      .child(count > 99 ? "99+" : String(count)),
                  ),
                ),
            ),
          ),
      )
      .child(tab === "changes" ? this.source.render(t, show?.path) : tab === "search" ? this.search.render(t, show) : this.files(t, show?.path));
  }
}
