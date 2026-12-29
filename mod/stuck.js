// Worktrees that can't move on, and those you set aside. Without Herdr's modules, so that Node can test it.
import { ticketName } from "./pulls.js";

const DAY = 86400000;
const HELD = /\b(on hold|blocked)\b/i;
/** "do-not-merge", "DO NOT MERGE" and "status: do not merge" are one label. */
const plain = text => ` ${String(text).toLowerCase().replace(/[\s_:;,.!|/()[\]-]+/g, " ").trim()} `;
const time = at => (typeof at === "number" ? at * 1000 : Date.parse(at ?? "")) || 0;

/** Why a worktree can't move on: [{id, text, url}], most telling first. `tickets`: [[key, ticket]]. `labels`: those that hold a pull request up. `days` without
 *  any change make it stale; 0 turns that off. A sign that isn't known, such as a pull request that wasn't read, is none. */
export function signs(w, pr, tickets, { labels = [], days = 0, now = Date.now(), ticketUrl = () => null } = {}) {
  const out = [], wanted = labels.map(plain).filter(l => l.trim());
  for (const label of pr?.labels ?? []) if (wanted.some(l => plain(label).includes(l))) out.push({ id: `label:${label}`, text: `Labeled “${label}”`, url: pr.url });
  for (const [key, k] of tickets) {
    for (const b of k.blockers ?? []) out.push({ id: `blocker:${key}:${b.key}`, text: `${ticketName(key)} is blocked by ${ticketName(b.key)}`, url: ticketUrl(b.key) });
    if (k.category !== "done" && HELD.test(k.status ?? "")) out.push({ id: `held:${key}`, text: `${ticketName(key)} is ${k.status}`, url: ticketUrl(key) });
  }
  if (pr?.conflict) out.push({ id: "conflict", text: `Conflicts with ${pr.base ?? "the base branch"}`, url: pr.url });
  const last = Math.max(time(w.active), time(pr?.at)), idle = Math.floor((now - last) / DAY);
  if (days > 0 && last && idle >= days) out.push({ id: `stale:${last}`, text: `Nothing happened for ${idle} days`, url: null });
  return out;
}

/** What you decided about a worktree, from `kept` ({path: {branch, aside, seen}}): true when it is set aside. Another branch in the same folder is other work, and starts anew. */
export const isAside = (kept, w) => Boolean(kept?.[w.path]?.aside && kept[w.path].branch === w.branch);
/** The signs you haven't seen yet. Saying that a worktree stays covers the ones it had then, not what comes later. */
export function unseen(kept, w, found) {
  const mine = kept?.[w.path];
  return mine && mine.branch === w.branch ? found.filter(s => !mine.seen.includes(s.id)) : found;
}
/** `kept` with your decision about one worktree. */
export const decide = (kept, w, aside, found) => ({ ...(kept ?? {}), [w.path]: { branch: w.branch, aside, seen: found.map(s => s.id) } });
/** `kept` without the worktrees that are gone: a new one in the same folder must not start out of sight. */
export const pruned = (kept, all) => Object.fromEntries(Object.entries(kept ?? {}).filter(([path, k]) => all.some(w => w.path === path && w.branch === k.branch)));
