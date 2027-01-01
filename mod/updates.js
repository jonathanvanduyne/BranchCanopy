// Which version this is, and what is new: asked once a day and when you open Timeline, installed only when you click. update.py does the work. What is drawn is in
// about.js.
import { openOverlay } from "herdr";
import { busy, prefers, report, tool } from "./data.js";
import { kept } from "./kept.js";

const HOUR = 3600 * 1000,
  AWAY = 5 * 60000;
export const versionNow = () => kept.version.get() ?? null;
export const notesNow = () => ({ stops: [], tries: [], ...kept.versionNotes.get() });
/** The branch that you try out, or null: then it is the usual version. One of your own folder has the name of its branch too. */
export const trying = () => {
  const branch = versionNow()?.now?.branch;
  return branch && branch !== "main" ? branch : null;
};
/** Which update What's new told about last. When that changes, it just opened. */
export const toldOf = () => versionNow()?.told ?? null;
/** Is there something to update to? */
export const newer = () => Boolean(versionNow()?.newer) && !updating();
/** What is being installed right now, or null. */
export const updating = () => (versionNow()?.going?.state === "running" ? versionNow().going.to : null);

/** Reads it again. `ask`: "ask" also asks GitHub, "quiet" does if the last time is a day ago. */
export async function readVersion(ask = null) {
  const { stops, tries, ...got } = await tool("update.py", ["state", ...(ask ? [ask] : [])], 330000, { data: false }),
    mine = versionNow()?.going;
  // You clicked just now, and this was read before that began.
  if (mine?.state === "running" && (got.going?.at ?? 0) < mine.at && Date.now() / 1000 - mine.at < 20) got.going = mine;
  kept.versionNotes.set({ stops, tries, branches: [] }); // `branches`: versions from before the timeline count them, and you can go back to one of those
  kept.version.set({ ...got, told: versionNow()?.told, was: versionNow()?.was });
  return got;
}
/** For a button that installs one: not while a worktree is being made or removed. */
export const free = () => ({ on: !busy(), tip: busy() ? "Wait until the worktree is done" : undefined });
/** Did the page Timeline see you leave for another version, a moment ago? Then it shows how you arrive, and nothing else has to tell you. */
export const leftFrom = () => {
  const { was } = versionNow() ?? {};
  return was && Date.now() - was.at < AWAY ? was.key : null;
};
/** That page is closed. */
export const nobodyWaits = () => leftFrom() && kept.version.set({ ...versionNow(), was: null });
/** Installs a branch with the commit `sha` that you saw. Chats and terminals go on: Herdr only draws BranchCanopy anew. `from`: the stop on the timeline that
 * you leave. */
export async function change(to, sha = null, from = null) {
  if (busy() || updating()) return;
  kept.version.set({ ...versionNow(), was: from && { key: from, at: Date.now() }, going: { to, sha, state: "running", at: Date.now() / 1000 } });
  try {
    await tool("update.py", ["to", to, ...(sha ? [sha] : [])], 20000, { data: false });
  } catch (e) {
    kept.version.set({ ...versionNow(), going: { to, sha, state: "failed", at: Date.now() / 1000, error: String(e.message ?? e) } });
  }
}

/** The header runs it. */
export class Versions {
  constructor() {
    this.due = 0;
  }
  look(cx) {
    if (!kept.config.get() || this.looking || Date.now() < (updating() ? (this.asked ?? 0) + 2500 : this.due)) return;
    this.asked = Date.now();
    this.looking = true;
    const first = !this.known;
    cx.spawn(async () => {
      try {
        const got = await readVersion(first || updating() ? null : prefers("look_for_updates") ? "quiet" : null);
        this.known = true;
        if (got.fresh.length && got.going?.state !== "running" && !busy()) {
          await tool("update.py", ["seen"], 20000, { data: false }); // before it opens: Escape closes it without a word
          if (!leftFrom()) {
            openNews(got.fresh);
            kept.version.set({ ...versionNow(), told: got.now.installed });
          }
        }
      } catch (e) {
        if (first) report("Couldn't see which version this is", e);
        this.known = true;
      } finally {
        this.looking = false;
        this.due = Date.now() + (first ? 20000 : HOUR); // not while the window opens
      }
    });
  }
}
const openNews = items => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 520, height: 640, props: { part: "news", items } });
