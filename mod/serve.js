// Starting a worktree's app: the dialog and the chat (asks.js) both do it with this, so it is the same app with the same tab either way.
import { panes, run } from "herdr";
import { closeTab } from "./close.js";
import { CONFIG, DATA, python, spaceOf } from "./data.js";
import { kept } from "./kept.js";

// Only its own space: another worktree's app may be starting at the same moment.
const tabs = w => spaceOf(w)?.tabs ?? [];

/** Starts it in a new tab. `had` is the tab it ran in before, if that is still there. `focus`: whether to show the new one. */
export async function serve(w, had, cx, focus) {
  const known = new Set(tabs(w).map(tab => tab.id)),
    argv = python("stack.py", ["run", CONFIG(), DATA(), w.path]);
  // Its own shell: when a step fails, what it said stays on screen.
  await run("tab.new", { space: spaceOf(w).id, name: "Dev stack", folder: w.path, argv, focus });
  for (const until = Date.now() + 5000; Date.now() < until; await cx.sleep(100)) {
    const tab = tabs(w).find(tab => !known.has(tab.id) && tab.name === "Dev stack");
    if (tab) {
      kept.stackTabs.set({ ...(kept.stackTabs.get() ?? {}), [w.path]: tab.id });
      break;
    }
  }
  // The ended one goes, now that there is a new one, unless someone uses its terminal.
  if (had && panes().every(p => p.tab !== had.id || p.program?.shell)) await closeTab(had);
}
