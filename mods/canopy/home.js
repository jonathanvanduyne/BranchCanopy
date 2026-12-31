// The main checkouts: worktrees are made from them, and nobody works in them. `isHome` in data.js says which ones those are.
import { run } from "herdr";
import { agentName, asideOf, current, isHome, spaceOf, stackOf, worktreeOf, worktrees } from "./data.js";
import { many } from "./words.js";

/** Is this space one of a main checkout? */
export const homeSpace = space => isHome(worktreeOf(space, worktrees()));
/** Goes to the worktree you worked in last, if the window shows none or a main checkout. Only when BranchCanopy opens and when a worktree went away: who goes
 * to a main checkout stays there. */
export function leaveHome() {
  const all = worktrees(),
    here = current(all);
  if (here && !isHome(here)) return;
  const next = all.filter(w => !isHome(w) && !asideOf(w) && spaceOf(w, all)).sort((a, b) => (b.active ?? 0) - (a.active ?? 0))[0];
  if (next) run("space.select", { id: spaceOf(next, all).id });
}
/** Goes to a main checkout, in a plain terminal: no AI tool starts there. */
export function goHome(w) {
  const space = spaceOf(w);
  if (space) run("space.select", { id: space.id });
  else run("space.new", { name: `${w.repo.split("/").pop()} ${w.branch}`, folder: w.path, focus: true });
}
/** Does the AI tool wait for you there? */
export const asks = w => spaceOf(w)?.status === "blocked";
/** What goes on in a main checkout, which has no card to show it, in words, or an empty list. */
export const stirring = w =>
  [w.dirty > 0 && many(w.dirty, "uncommitted file"), stackOf(w)?.running && "its app is running", asks(w) && `${agentName()} is asking you something`].filter(
    Boolean,
  );
/** The main checkouts in which something goes on. */
export const busyHomes = (all = worktrees()) => all.filter(w => isHome(w) && stirring(w).length);
