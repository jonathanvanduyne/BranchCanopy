// Who shows what the checks found: the island Checks while it is there, and else the places that show it without it. So each thing is in one place.
import { layout, settings } from "herdr";
import { foldsOf } from "./arrange.js";
import { rowsOf } from "./checks.js";
import { current, prOf, testsOf } from "./data.js";
import { bring, putAway } from "./islands.js";
import { kept } from "./kept.js";

const NARROW = 1300; // a window without room for the files, the chat and the checks
/** Is the island there? */
export const checksOpen = () => !foldsOf(layout()).checks;
/** Does it show this worktree right now? Then nobody else has to tell. */
export const shownInChecks = w => checksOpen() && current()?.path === w?.path;
/** Shows it, or puts it away. In a narrow window the files make room for it. */
export function showChecks(on = !checksOpen()) {
  if (on === checksOpen()) return;
  if (!on) return putAway(["checks"]);
  const wide = (kept.wide.get() ?? 0) / (settings().zoom || 1);
  bring("checks", wide && wide < NARROW ? "files" : null);
}

/** What is known about a worktree, for `rowsOf` and its like. */
export function known(w, more = {}) {
  const git = kept.git.get(),
    here = git?.root === w?.path ? git : null;
  return {
    r: testsOf(w),
    pr: prOf(w),
    files: here?.files ?? [],
    fixing: kept.recheck.get()?.path === w?.path,
    unpushed: Boolean(here && (here.files.length || here.ahead === null || here.ahead > 0)),
    ...more,
  };
}
/** How many things are broken in it. */
export const brokenIn = w => (w ? rowsOf(known(w)).filter(x => x.now === "broken").length + (testsOf(w)?.more ?? 0) : 0);
