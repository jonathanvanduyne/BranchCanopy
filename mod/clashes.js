// One line in the Summary when another worktree changes the same lines as this one, before it becomes a merge conflict. Which those are is found by clash.py.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { window } from "herdr";
import { TINT } from "./colors.js";
import { current, endedOf, icon, isHome, nameOf, openFile, press, tool, worktrees } from "./data.js";
import { kept } from "./kept.js";
import { legible } from "./palette.js";
import { ICON, ROUND, SPACE, TEXT } from "./sizes.js";

const PAUSE = 10000,
  MOST = 30; // other worktrees that are looked at
const last = path => path.slice(path.lastIndexOf("/") + 1);
/** "a.js", "a.js and b.js" or "a.js and 3 more". */
const short = files => (files.length < 3 ? files.map(last).join(" and ") : `${last(files[0])} and ${files.length - 1} more`);

export class Clashes {
  constructor() {
    this.found = []; // as clash.py prints them, for the worktree `path`
    this.path = null;
    this.key = null;
    this.due = 0;
  }
  /** The worktrees that could clash with this one. What was merged is in the default branch already. */
  others(w) {
    return worktrees().filter(o => {
      const end = endedOf(o);
      return o.repo === w.repo && o.path !== w.path && !isHome(o) && !o.error && !(end && !end.later);
    });
  }
  /** Looks again when a file or a commit changed in one of them. */
  look(cx) {
    const w = current();
    if (this.busy || window()?.active === false) return;
    if (w?.path !== this.path) {
      this.path = w?.path ?? null;
      this.found = [];
      this.key = null;
      this.due = 0;
    }
    if (!w || isHome(w) || Date.now() < this.due) return;
    const others = this.others(w).slice(0, MOST),
      key = JSON.stringify([w, ...others].map(o => [o.path, o.stamp]));
    if (key === this.key) return;
    this.key = key;
    if (!others.length) {
      this.found = [];
      return;
    }
    const began = Date.now();
    this.busy = true;
    cx.spawn(async cx => {
      let found = this.found; // what was known stays, if it can't be told now
      try {
        const main = kept.local.get()?.repos?.find(r => r.path === w.repo)?.default ?? "";
        found = await tool("clash.py", ["look", w.path, main, ...others.map(o => o.path)], 120000);
      } catch (e) {
        console.warn(`clash: ${e.message ?? e}`); // nothing that you have to know: a merge still tells it
      }
      this.busy = false;
      this.due = Date.now() + Math.max(PAUSE, 4 * (Date.now() - began));
      if (this.path === w.path) this.found = found;
      cx.notify();
    });
  }
  /** The line, or nothing. */
  line(t) {
    const w = current(),
      trees = new Map(worktrees().map(o => [o.path, o])),
      found = w?.path === this.path ? this.found.filter(r => trees.has(r.path)) : [];
    if (!found.length) return [];
    const files = [...new Set(found.flatMap(r => r.files.map(f => f.path)))],
      first = found[0].files[0],
      name = r => nameOf(trees.get(r.path)),
      whose = found.length === 1 ? name(found[0]) : `${found.length} worktrees`;
    return [
      press(
        h_flex()
          .id("summary-clash")
          .flex_none()
          .mx(SPACE.normal)
          .mb(SPACE.close)
          .px(SPACE.roomy)
          .h(26)
          .gap(SPACE.normal)
          .items_center()
          .rounded(ROUND.control)
          .bg(t.warning + TINT.soft)
          .text_size(TEXT.body)
          .text_color(legible(t.warning, t, t.warning + TINT.soft))
          .hover(s => s.bg(t.warning + TINT.medium))
          .tooltip(`Both change the same lines:\n${found.map(r => `${name(r)}: ${short(r.files.map(f => f.path))}`).join("\n")}\nClick to go to the first one`),
        () => openFile(w.path, first.path, "file", first.line),
      )
        .child(icon("mods/canopy/alert.svg", ICON.small, legible(t.warning, t, t.warning + TINT.soft)))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .child(`${short(files)} would conflict with ${whose}`),
        ),
    ];
  }
}
