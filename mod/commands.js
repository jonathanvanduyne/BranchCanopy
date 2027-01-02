// What Herdr's command palette (Ctrl+Shift+P, on a Mac Cmd+Shift+P) offers of BranchCanopy, so that everything the header does also works without a mouse. The names
// are in mod.json, and can have a key of their own in Herdr's keys.json. Herdr hands a command to every part of the window: each does its own.
import { nextCommand, run } from "herdr";
import {
  asideOf,
  busy,
  current,
  goTo,
  isHome,
  needsYou,
  newWorktree,
  openReviews,
  openSetup,
  openStack,
  openStuck,
  openTests,
  testsOf,
  worktrees,
} from "./data.js";
import { showBoard } from "./board.js";
import { checksOpen, showChecks } from "./checking.js";
import { focus } from "./focus.js";
import { nextLayout, openArranger, undo } from "./islands.js";
import { ask } from "./tests.js";

/** Does something in the worktree you are in. */
const here = fn => {
  const w = current();
  if (w && !isHome(w)) fn(w);
};
/** What the header does. */
export const COMMANDS = {
  new: () => newWorktree(current()?.repo ?? worktrees()[0]?.repo),
  next() {
    const all = worktrees().filter(w => !isHome(w) && !asideOf(w)),
      at = all.findIndex(w => w.path === current()?.path),
      found = [...all.slice(at + 1), ...all.slice(0, Math.max(0, at))].find(w => needsYou(w));
    if (found) goTo(found, "todo");
  },
  reviews: () => openReviews(),
  hold: () => openStuck(),
  app: () => here(w => openStack(w, true)),
  tests: () => here(w => (checksOpen() && testsOf(w) ? ask(w) : openTests(w, true))),
  checks: () => showChecks(),
  settings: () => openSetup(),
  focus: () => focus(),
  plan: () => showBoard(),
  islands: () => openArranger(),
  layout: () => nextLayout(),
  undo_islands: () => undo(),
};
/** The keys that editors have for them, while the keyboard is in the code. In a terminal they belong to what runs there. */
export function shortcut(e) {
  const name = { p: "files", "shift-f": "search", "shift-g": "changes" }[/^(?:cmd|ctrl)-(.+)$/.exec(e.keystroke ?? "")?.[1]];
  if (name) run(`canopy.${name}`);
  return Boolean(name);
}
/** Does what is in `all` when Herdr asks for it. Like a click, it does nothing while a worktree is being made, opened or removed. */
export function listen(cx, all) {
  cx.spawn(async cx => {
    for (;;) {
      const name = await nextCommand();
      if (!all[name] || busy()) continue;
      all[name](cx);
      cx.notify();
    }
  });
}
