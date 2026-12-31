// Which version this is, and what is new: asked once a day and when you open About, installed only when you click. update.py does the work. What is drawn is in
// about.js.
import { openOverlay } from "herdr";
import { busy, prefers, report, tool } from "./data.js";
import { kept } from "./kept.js";

const HOUR = 3600 * 1000;
export const versionNow = () => kept.version.get() ?? null;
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
  const got = await tool("update.py", ["state", ...(ask ? [ask] : [])], 330000, { data: false });
  kept.version.set({ ...got, told: versionNow()?.told });
  return got;
}
/** Installs a branch, "main" or "before". Chats and terminals go on: Herdr only draws BranchCanopy anew. */
export async function change(to) {
  if (busy() || updating()) return;
  kept.version.set({ ...versionNow(), going: { to, state: "running" } });
  try {
    await tool("update.py", ["to", to], 20000, { data: false });
  } catch (e) {
    kept.version.set({ ...versionNow(), going: { to, state: "failed", at: Date.now() / 1000, error: String(e.message ?? e) } });
  }
}

/** The header runs it. */
export class Versions {
  constructor() {
    this.due = 0;
  }
  look(cx) {
    if (!kept.config.get() || this.looking || (Date.now() < this.due && !updating())) return;
    this.looking = true;
    const first = !this.known;
    cx.spawn(async () => {
      try {
        const got = await readVersion(first || updating() ? null : prefers("look_for_updates") ? "quiet" : null);
        this.known = true;
        if (got.fresh.length && got.going?.state !== "running" && !busy()) {
          await tool("update.py", ["seen"], 20000, { data: false }); // before it opens: Escape closes it without a word
          openNews(got.fresh);
          kept.version.set({ ...versionNow(), told: got.now.installed });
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
export const openNews = items => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 520, height: 640, props: { part: "news", items } });
