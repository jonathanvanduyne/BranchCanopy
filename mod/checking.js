// Who shows what the checks found: the island Checks while it is there, and else the places that show it without it. So each thing is in one place.
import { layout } from "herdr";
import { foldsOf } from "./arrange.js";
import { rowsOf } from "./checks.js";
import { current, prOf, testsOf } from "./data.js";
import { show } from "./islands.js";
import { kept } from "./kept.js";
import { chatsOf } from "./work.js";

/** Is the island there? */
export const checksOpen = () => !foldsOf(layout()).checks;
/** Does it show this worktree right now? Then nobody else has to tell. */
export const shownInChecks = w => checksOpen() && current()?.path === w?.path;
/** Shows it, or puts it away. */
export const showChecks = on => show("checks", on);

/** What is known about a worktree, for `rowsOf` and its like. */
export function known(w) {
  const git = kept.git.get(),
    here = git?.root === w.path ? git : null,
    fixing = Boolean(kept.recheck.get()?.[w.path]);
  return {
    r: testsOf(w),
    pr: prOf(w),
    files: here?.files ?? [],
    fixing: fixing && (chatsOf(w).some(a => a.status === "blocked") ? "asks" : "works"),
    unpushed: Boolean(here && (here.files.length || here.ahead === null || here.ahead > 0)),
  };
}
/** How many things are broken in it. */
export const brokenIn = w => (w ? rowsOf(known(w)).filter(x => x.now === "broken").length + (testsOf(w)?.more ?? 0) : 0);
