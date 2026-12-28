// The code island's left half: the worktree's files, a search in them, and what changed. Picking anything shows it in the viewer.
import { div } from "gpui-kit";
import { Input, InputState, Scrollbar, VirtualListScrollHandle, h_flex, v_flex, v_virtual_list } from "gpui-base";
import { checking, exec, setShared, shared, theme } from "herdr";
import { MARK, drafts, frameColor, icon, openFile, opened, press, zoomed } from "./data.js";
import { Repo, git } from "./git.js";
import { Search } from "./search.js";
import { ROW, Source, pathRow } from "./source.js";

const TABS = [["files", "files", "Files"], ["changes", "git-branch", "Source Control"], ["search", "search", "Search"]];
const PER_FOLDER = 500, FOUND = 300;
// kind and name of everything in a folder but .git, NUL separated
const LIST = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt ' + PER_FOLDER + ' ] && break; done; test -d "$1"';

async function directory(path) {
  const r = await exec("sh", ["-c", LIST, "files", path]);
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length && out.length < PER_FOLDER; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
}

/** The paths holding every word of `query`: hits in the file name first, then the shortest. */
export function find(paths, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return paths.filter(p => { const l = p.toLowerCase(); return words.every(w => l.includes(w)); })
    .map(p => { const name = p.slice(p.lastIndexOf("/") + 1).toLowerCase(); return [words.filter(w => name.includes(w)).length, p]; })
    .sort((a, b) => b[0] - a[0] || a[1].length - b[1].length || a[1].localeCompare(b[1])).slice(0, FOUND).map(x => x[1]);
}
const ancestors = path => path.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"));

export class Explorer {
  init(_props, cx) {
    this.saved = new Map(); // folder -> its unfolded folders
    this.entries = new Map(); this.folders = new Set(); this.found = null; this.paths = null;
    this.tree = VirtualListScrollHandle.new();
    this.filter = this.field("Go to file", "filtering", cx => this.look(cx));
    this.filter.on("submit", (_e, cx) => { if (this.found?.length) { this.open(this.found[0]); cx.notify(); } });
    this.source = new Source(this);
    this.search = new Search();
    this.search.init((path, line) => this.open(path, "file", line), cx);
    if (checking()) return;
    this.repo = new Repo();
    this.repo.start(cx, (folder, cx) => this.visit(folder, cx), (_data, cx) => this.reload(cx));
  }

  field(placeholder, flag, change) {
    const input = InputState.new({ placeholder });
    input.on("change", (_e, cx) => { change(cx); cx.notify(); });
    input.on("focus", (_e, cx) => { this[flag] = true; cx.notify(); });
    input.on("blur", (_e, cx) => { this[flag] = false; cx.notify(); });
    return input;
  }

  get tab() { return shared("canopy.tab") ?? "files"; }
  get root() { return this.repo?.data?.root ?? null; }

  visit(folder, cx) {
    if (this.folder) this.saved.set(this.folder, this.folders);
    this.source.visit(this.folder, folder);
    this.folder = folder;
    this.folders = new Set(this.saved.get(folder));
    this.entries = new Map(); this.found = this.paths = this.error = null;
    this.filter.set_value("");
    this.search.visit(null, cx);
    cx.notify();
  }

  async load(path) {
    const root = this.root, folder = this.folder;
    if (!root) return;
    const list = await directory(path ? `${root}/${path}` : root);
    if (this.folder === folder) this.entries.set(path, list);
  }

  async reload(cx) {
    this.paths = null;
    if (this.search.root !== this.root) this.search.visit(this.root, cx);
    try { await this.load(""); this.error = null; } catch (e) { this.error = String(e.message ?? e); }
    for (const path of [...this.folders]) {
      try { await this.load(path); } catch { this.folders.delete(path); this.entries.delete(path); } // the folder is gone
    }
    if (this.filter.value().trim()) this.look(cx);
  }

  toggle(path, cx) {
    if (this.folders.delete(path)) return;
    this.folders.add(path);
    cx.spawn(async cx => {
      try { await this.load(path); } catch { this.folders.delete(path); }
      cx.notify();
    });
  }

  open(path, mode = "file", line = null) { if (this.root) openFile(this.root, path, mode, line); }

  /** Unfolds the tree down to the file the viewer shows, and scrolls to it. */
  reveal(path, cx) {
    cx.spawn(async cx => {
      for (const folder of ancestors(path)) if (!this.folders.has(folder)) {
        this.folders.add(folder);
        try { await this.load(folder); } catch { this.folders.delete(folder); return; }
      }
      const at = this.rows().findIndex(r => r.path === path);
      cx.notify();
      await cx.sleep(60); // the list has to be laid out before it can scroll
      if (at >= 0) this.tree.scroll_to_item(at, "center");
    });
  }

  look(cx) {
    const query = this.filter.value().trim(), folder = this.folder;
    if (!query) { this.found = null; return; }
    if (this.paths) { this.found = find(this.paths, query); return; }
    if (this.listing) return;
    this.listing = true;
    cx.spawn(async cx => {
      try {
        const r = await git(this.root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"]);
        if (this.folder === folder) this.paths = r.code === 0 ? r.stdout.split("\0").filter(Boolean) : [];
      } catch (e) { this.paths = []; this.error = String(e.message ?? e); }
      finally { this.listing = false; }
      if (this.paths) this.look(cx);
      cx.notify();
    });
  }

  rows(prefix = "", depth = 0, out = []) {
    for (const e of this.entries.get(prefix) ?? []) {
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      out.push({ path, name: e.name, dir: e.dir, depth });
      if (e.dir && this.folders.has(path) && depth < 40) this.rows(path, depth + 1, out);
    }
    return out;
  }

  box(input, on, t, extra) {
    return h_flex().flex_none().h(30).px(9).gap(7).items_center().rounded(7).bg(t.canvas).border_1().border_color(on ? t.accent : t.input)
      .when(Boolean(extra), el => el.child(extra))
      .child(div().id(`box-${input === this.filter ? "filter" : "message"}`).flex_1().min_w(0).h_full().cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).child(Input.new(input).h_full().text_size(12.5).text_color(t.foreground)));
  }

  /** A list whose rows are only drawn while in view. It allows no click handlers inside, and reports clicks itself. */
  list(id, items, draw, pick, handle) {
    const list = v_virtual_list(id, items.length, ROW, i => String(i), range => items.slice(range.start, range.end).map(draw))
      .on_item_click((key, cx) => { const item = items[Number(key)]; if (item) { pick(item, cx); cx.notify(); } }).size_full();
    return div().flex_1().min_h(0).relative()
      .child(div().absolute().inset_0().child(handle ? list.track_scroll(handle) : list))
      .child(Scrollbar.vertical(id).viewport_from_layout().absolute().inset_0());
  }

  files(t, shown) {
    const changed = new Map((this.repo?.data?.files ?? []).map(f => [f.path, f.status])), above = new Set([...changed.keys()].flatMap(ancestors));
    const paint = path => t[MARK[changed.get(path)]] ?? t.foreground;
    const unsaved = drafts(), letter = path => h_flex().flex_none().gap(6).items_center().text_size(11).text_color(paint(path))
      .when(Boolean(unsaved[`${this.root}/${path}`]), el => el.child(div().w(7).h(7).rounded(4).bg(t.foreground))).child(changed.get(path) ?? "");
    const body = this.found
      ? this.list("explorer-found", this.found, path => pathRow(path, t, shown).child(letter(path)), path => this.open(path))
      : this.list("explorer-tree", this.rows(), r => h_flex().id(`file-${r.path}`).relative().cursor_pointer().w_full().h(ROW).pl(10 + r.depth * 14).pr(12).gap(6).items_center().text_size(12.5)
        .bg(shown === r.path ? t.selected : t.background).hover(s => s.bg(t.hover))
        .children(Array.from({ length: r.depth }, (_, d) => div().absolute().top(0).left(16 + d * 14).w(1).h(ROW).bg(t.input)))
        .child(r.dir ? icon(`mods/files/chevron-${this.folders.has(r.path) ? "down" : "right"}.svg`, 12, t.dim) : div().w(12).flex_none())
        .child(icon(`mods/files/${r.dir ? "folder" : "file"}.svg`, 14, r.dir ? t.accent : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_color(r.dir ? above.has(r.path) ? t.working : t.muted : paint(r.path)).child(r.name))
        .when(r.dir && above.has(r.path), el => el.child(div().flex_none().w(6).h(6).rounded(3).bg(t.working)))
        .when(!r.dir, el => el.child(letter(r.path))),
      (r, cx) => r.dir ? this.toggle(r.path, cx) : this.open(r.path), this.tree);
    const note = this.error ?? (this.found ? !this.found.length && "No file with that name" : !this.entries.get("") ? "Loading files…" : !this.entries.get("").length && "Empty folder");
    return v_flex().flex_1().min_h(0)
      .child(div().flex_none().px(10).pt(10).pb(8).child(this.box(this.filter, this.filtering, t, icon("search", 13, t.dim))))
      .when(Boolean(note), el => el.child(div().flex_none().px(14).py(4).text_size(12).text_color(t.dim).child(note)))
      .child(body);
  }

  render(cx) {
    const t = theme(), tab = this.tab, count = this.repo?.data?.files.length ?? 0, show = this.root ? opened(this.root) : null;
    if (show && show.at !== this.shownAt) { // something was just opened: find it in the tree too
      this.shownAt = show.at;
      if (this.entries.has("")) this.reveal(show.path, cx); else this.shownAt = null;
    }
    return v_flex().id("canopy-explorer").size_full().min_h(0).overflow_hidden().border_t(2).border_l(2).border_b(2).rounded_tl(10).rounded_bl(10).border_color(frameColor(t))
      .on_size_change((size, cx) => { this.width = zoomed(size).w; cx.notify(); }).text_color(t.foreground)
      .child(h_flex().flex_none().h(38).px(6).gap(2).items_center().border_b(1).border_color(t.input)
        .children(TABS.map(([id, name, label]) => press(h_flex().id(`tab-${id}`).flex_none().h(26).px(8).gap(6).items_center().rounded(6).text_size(12).bg(tab === id ? t.selected : t.background)
          .text_color(tab === id ? t.foreground : t.dim).when(id === "search", el => el.ml_auto()).hover(s => s.bg(t.hover)), () => { setShared("canopy.tab", id); if (id === "search") this.search.input.focus(); })
          .tooltip(label).child(icon(name, 14, tab === id ? t.accent : t.dim)).when(tab === id || (this.width ?? 300) >= 290, el => el.child(label))
          .when(id === "changes" && count > 0, el => el.child(h_flex().h(15).min_w(15).px(4).items_center().justify_center().rounded(8).bg(t.solid).text_size(9.5).font_semibold().text_color(t.solid_foreground).child(count > 99 ? "99+" : String(count)))))))
      .child(tab === "changes" ? this.source.render(t, show?.path) : tab === "search" ? this.search.render(t, show) : this.files(t, show?.path));
  }
}
