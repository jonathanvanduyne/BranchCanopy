// The worktrees you put on hold, and what holds them up. Without Herdr's modules, so that Node can test it.
import { ticketName } from "./pulls.js";

const DAY = 86400000;
const HELD = /\b(on hold|blocked)\b/i;
/** "do-not-merge", "DO NOT MERGE" and "status: do not merge" are one label. */
const plain = text =>
  ` ${String(text)
    .toLowerCase()
    .replace(/[\s_:;,.!|/()[\]-]+/g, " ")
    .trim()} `;
const time = at => (typeof at === "number" ? at * 1000 : Date.parse(at ?? "")) || 0;

/** Why a worktree can't move on: [{id, text, url}], most telling first. `tickets`: [[key, ticket]]. `labels`: those that hold a pull request up. `days` without
 *  any change make it stale; 0 turns that off. A sign that isn't known, such as a pull request that wasn't read, is none. */
export function signs(w, pr, tickets, { labels = [], days = 0, now = Date.now(), ticketUrl = () => null } = {}) {
  const out = [],
    wanted = labels.map(plain).filter(l => l.trim());
  for (const label of pr?.labels ?? [])
    if (wanted.some(l => plain(label).includes(l))) out.push({ id: `label:${label}`, text: `Labeled “${label}”`, url: pr.url });
  for (const [key, k] of tickets) {
    for (const b of k.blockers ?? [])
      out.push({ id: `blocker:${key}:${b.key}`, text: `${ticketName(key)} is blocked by ${ticketName(b.key)}`, url: ticketUrl(b.key) });
    if (k.category !== "done" && HELD.test(k.status ?? "")) out.push({ id: `held:${key}`, text: `${ticketName(key)} is ${k.status}`, url: ticketUrl(key) });
  }
  if (pr?.conflict) out.push({ id: "conflict", text: `Conflicts with ${pr.base ?? "the base branch"}`, url: pr.url });
  const last = Math.max(time(w.active), time(pr?.at)),
    idle = Math.floor((now - last) / DAY);
  if (days > 0 && last && idle >= days) out.push({ id: `stale:${last}`, text: `Nothing happened for ${idle} days`, url: null });
  return out;
}

/** Is a worktree on hold, by `kept` ({path: {branch, aside, repo}})? Another branch in the same folder is other work, and starts anew. */
export const isAside = (kept, w) => Boolean(kept?.[w.path]?.aside && kept[w.path].branch === w.branch);
/** `kept` with a worktree put on hold, or taken off it. */
export function decide(kept, w, aside) {
  const { [w.path]: _before, ...rest } = kept ?? {};
  return aside ? { ...rest, [w.path]: { branch: w.branch, aside, ...(w.repo ? { repo: w.repo } : {}) } } : rest;
}
/** `kept` without the worktrees that are gone: a new one in the same folder must not start out of sight. Those of a repository that isn't on the list right now
 * stay, for when you add it again. `repos`: the ones on the list. */
export const pruned = (kept, all, repos = []) =>
  Object.fromEntries(
    Object.entries(kept ?? {}).flatMap(([path, k]) => {
      if (k.repo && !repos.includes(k.repo)) return [[path, k]];
      const w = all.find(w => w.path === path && w.branch === k.branch);
      return w ? [[path, w.repo ? { ...k, repo: w.repo } : k]] : [];
    }),
  );
