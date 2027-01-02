// What BranchCanopy tells you by itself: a chat that is finished or asks something, checks that fail, new comments.
import { agents, notify, playSound, window } from "herdr";
import * as herdr from "herdr";
import { agentName, dropTurn, fullName, onWindows, prefers, repoOf, spaceOf, tool, turnOf, worktrees } from "./data.js";
import { shownInChecks } from "./checking.js";
import { kept } from "./kept.js";

const short = text => (text.length > 160 ? text.slice(0, 160).replace(/\s+\S*$/, "") + "…" : text);

/** A pull request's branch, and its repository when there are several. */
const placed = pr => (repoOf(pr) ? `${pr.branch} in ${repoOf(pr)}` : pr.branch);

export class Bell {
  constructor() {
    this.was = new Map();
  } // a chat's address -> { told, state, at }: what it did when it was last told, what it does, and since when

  /** Keeps in mind which worktrees wait for your next message: from when a chat there is finished until it works again, so until you reply. */
  turn(space, over) {
    const w = worktrees().find(w => spaceOf(w)?.id === space);
    if (!w) return;
    if (!over) dropTurn(w.path);
    else if (!turnOf(w)) kept.turns.set({ ...kept.turns.get(), [w.path]: Date.now() });
  }
  /** Tells you when a chat is finished or asks something, unless you are looking at it. A state counts once it held for two seconds. */
  chats() {
    const live = new Set();
    for (const a of agents()) {
      live.add(a.address);
      const state = a.status === "done" ? "idle" : a.status,
        was = this.was.get(a.address);
      if (!was) {
        this.was.set(a.address, { told: state, state, at: Date.now(), space: a.space });
        if (state === "working") this.turn(a.space, false);
        continue;
      }
      if (was.state !== state) {
        was.state = state;
        was.at = Date.now();
      }
      if (was.told === state || Date.now() - was.at < 2000) continue;
      const before = was.told;
      was.told = state;
      if (state === "working") this.turn(a.space, false);
      else if (state === "idle" && before === "working") this.turn(a.space, true);
      if (state === "working" || (state === "idle" && before !== "working") || !prefers("notify_claude") || (window()?.active && a.focused)) continue;
      const w = worktrees().find(w => spaceOf(w)?.id === a.space);
      this.banner(
        state === "blocked" ? `${agentName()} needs your answer` : `${agentName()} is finished`,
        `${w ? fullName(w) : a.space_name}${a.title ? `\n${short(a.title)}` : ""}`,
      );
    }
    for (const [address, { space }] of this.was)
      if (!live.has(address)) {
        this.was.delete(address);
        if (!agents().some(a => a.space === space)) this.turn(space, false); // you closed the chat
      }
  }

  /** Your pull requests whose checks began to fail since the last look. */
  checks(before, now) {
    if (!prefers("notify_checks")) return;
    for (const pr of now) {
      const old = before.find(p => p.url === pr.url);
      if (!old || pr.mine === false || !pr.checks?.bad || old.checks?.bad) continue;
      const w = worktrees().find(w => w.repo === pr.repo && w.branch === pr.branch),
        space = w && spaceOf(w);
      if (w && shownInChecks(w) && window()?.active) continue; // you are looking at it
      const title = `Checks fail on #${pr.number}`,
        body = placed(pr);
      notify({ title, body, level: "error", timeout: 15000, ...(space ? { action: { name: "space.select", args: { id: space.id } } } : {}) });
      this.banner(title, body, true);
    }
  }

  /** A notification of the system's own, for when Herdr isn't in front. One sound for all that come at once. `inside`: Herdr shows it already. */
  async banner(title, body, inside = false) {
    if (Date.now() - (this.rang ?? 0) > 1000) {
      const sound = prefers("sound");
      if (sound !== "none") playSound(sound);
    }
    this.rang = Date.now();
    // Herdr 0.1.21 has no systemNotify yet. Once every Herdr has it, `banner` in system.py can go.
    const shown = herdr.systemNotify
      ? herdr.systemNotify({ tag: title, title, body }) === null
      : !onWindows() && (await tool("system.py", ["banner", title, body], 20000).catch(() => false));
    if (!shown && !inside) notify({ title, body, level: "info", timeout: 15000 });
  }

  /** What was said on your pull requests since the last look: one notification for each of them. */
  comments(fresh) {
    const all = worktrees(),
      banners = [];
    const by = Object.values(fresh.reduce((m, e) => ({ ...m, [`${e.repo}#${e.pr}`]: [...(m[`${e.repo}#${e.pr}`] ?? []), e] }), {}));
    for (const events of by) {
      const e = events.at(-1),
        w = all.find(w => w.repo === e.repo && w.branch === e.branch),
        space = w && spaceOf(w, all);
      const did = e.kind !== "review" ? "commented" : e.state === "APPROVED" ? "approved" : e.state === "CHANGES_REQUESTED" ? "asked for changes" : "reviewed";
      const title = events.length > 1 ? `${events.length} new comments on #${e.pr}` : `${e.author} ${did} on #${e.pr}`;
      const body = `${placed(e)}\n${events.length > 1 ? `${e.author}: ` : ""}${short(e.text || e.path || "")}`;
      notify({
        title,
        body,
        level: e.state === "CHANGES_REQUESTED" ? "warning" : "info",
        timeout: 15000,
        ...(space ? { action: { name: "space.select", args: { id: space.id } } } : {}),
      });
      banners.push([title, body]);
    }
    for (const [title, body] of banners.slice(0, 4)) this.banner(title, body, true);
  }
}
