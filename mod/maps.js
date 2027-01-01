// How the files of a branch fit together, from what map.py reads: as a tree of what uses what, and in the order in which they are best read. What is drawn is in
// map-view.js. All but the last part is only about lists, so that Node can test it.
import { layout } from "herdr";
import { boardOf, foldsOf } from "./arrange.js";
import { current, tool } from "./data.js";
import { kept } from "./kept.js";
import { changedIn, planOf } from "./plans.js";

const nameOf = path => path.slice(path.lastIndexOf("/") + 1);
/** What `read` of map.py prints, ready to walk: { at: path -> file, files, between, used: path -> [the files of the map that use it] }. A `between` one didn't
 * change, and is only there to show the way. */
export function walkable({ files = [], between = [] }) {
  const at = new Map([...files, ...between.map(f => ({ ...f, between: true }))].map(f => [f.path, f])),
    used = new Map();
  for (const f of at.values()) if (!f.test) for (const u of f.uses ?? []) used.set(u, [...(used.get(u) ?? []), f.path]);
  return { at, files, between, used };
}
/** Everything that a file leads to, itself too. */
function reach(map, path, seen = new Set()) {
  if (seen.has(path) || !map.at.has(path)) return seen;
  seen.add(path);
  for (const u of map.at.get(path).uses ?? []) reach(map, u, seen);
  return seen;
}
/** { starts, tests, alone }: where the tree begins, the largest part first, then the tests, and what nothing in the branch leads to and that leads nowhere. */
export function sorted(map) {
  const plain = [...map.at.values()].filter(f => !f.test),
    linked = plain.filter(f => map.used.has(f.path) || (f.uses ?? []).some(u => map.at.has(u))),
    size = new Map(linked.map(f => [f.path, reach(map, f.path).size])),
    large = (a, b) => size.get(b.path) - size.get(a.path) || a.path.localeCompare(b.path, "en"),
    starts = linked.filter(f => !map.used.has(f.path)).sort(large),
    seen = new Set();
  for (const f of starts) reach(map, f.path, seen);
  // Files that use each other, without one that begins: the one that leads to most.
  for (const f of [...linked].sort(large))
    if (!seen.has(f.path)) {
      starts.push(f);
      reach(map, f.path, seen);
    }
  const byPath = (a, b) => a.path.localeCompare(b.path, "en");
  return { starts, tests: map.files.filter(f => f.test).sort(byPath), alone: plain.filter(f => !linked.includes(f)).sort(byPath) };
}
/** The tree as rows: [{ file, depth, kids, again }]. A file that is used in several places opens in the first one: `again` is true in the others. `closed(path,
 * depth)`: is it folded? */
export function rowsOf(map, starts, closed = () => false) {
  const rows = [],
    drawn = new Set();
  const walk = (path, depth) => {
    const file = map.at.get(path);
    if (!file) return;
    const again = drawn.has(path),
      uses = (file.uses ?? []).filter(u => map.at.has(u));
    drawn.add(path);
    rows.push({ file, depth, kids: again ? 0 : uses.length, again: again && uses.length > 0 });
    if (!again && !closed(path, depth)) for (const u of uses) walk(u, depth + 1);
  };
  for (const f of starts) walk(f.path, 0);
  return rows;
}
/** What to read first: the smallest pieces, then what is built with them, each test after what it tests. What fits nowhere comes last. */
export function readingOrder(map, { starts, tests, alone } = sorted(map)) {
  const out = [],
    seen = new Set(),
    waiting = new Map(tests.map(f => [f.path, new Set((f.uses ?? []).filter(u => map.at.has(u) && !map.at.get(u).between))]));
  const read = f => {
    out.push(f);
    for (const [path, needs] of waiting)
      if (needs.delete(f.path) && !needs.size) {
        waiting.delete(path);
        out.push(map.at.get(path));
      }
  };
  const walk = path => {
    const f = map.at.get(path);
    if (!f || seen.has(path)) return;
    seen.add(path);
    for (const u of f.uses ?? []) walk(u);
    if (!f.between) read(f);
  };
  for (const f of starts) walk(f.path);
  return { order: out, rest: [...[...waiting.keys()].map(p => map.at.get(p)), ...alone.filter(f => !f.between)] };
}
/** A change here can show somewhere else too: files that this branch doesn't change use it. A new file can't surprise anybody, and neither can a page that only
 * the router opens. */
export const isShared = (f, map) => f.status === "M" && f.others > 0 && f.others + (map.used.get(f.path)?.length ?? 0) > 1;
/** It is gone, and something still wants it. */
export const isMissed = (f, map) => f.status === "D" && (f.others > 0 || map.used.has(f.path));
/** The branch in one line: where it starts, and what to look at closely. */
export function inShort(map, { starts, alone } = sorted(map)) {
  const shared = map.files.filter(f => !f.test && isShared(f, map)).length,
    missed = map.files.filter(f => isMissed(f, map)).length;
  return [
    starts.length ? `Starts at ${nameOf(starts[0].path)}${starts.length > 1 ? ` and ${starts.length - 1} more` : ""}` : null,
    missed ? `${missed} deleted but still used` : null,
    shared ? `${shared} shared` : null,
    starts.length && alone.length ? `${alone.length} on ${alone.length === 1 ? "its" : "their"} own` : null,
  ].filter(Boolean);
}
const STATUS = { add: "A", edit: "M", rename: "A", remove: "D" };
/** The same for a plan, also for files that aren't there yet: with what the plan says that they will use, and what those that are there use already. */
export function ofPlan(plan, map) {
  const real = new Map((map?.files ?? []).map(f => [f.path, f])),
    planned = new Set(plan.files.map(f => f.path));
  return walkable({
    files: plan.files.map(f => {
      const now = real.get(f.path);
      return {
        ...now,
        path: f.path,
        status: STATUS[f.change],
        plan: f,
        uses: [...new Set([...(f.uses ?? []), ...(now?.uses ?? [])])].filter(u => planned.has(u) && u !== f.path),
      };
    }),
  });
}

// --- reading it -------------------------------------------------------------------------

/** Which view Source Control shows: "files", "fits" or "order". */
export const viewNow = () => kept.view.get() ?? "files";
export const showView = view => kept.view.set(view);
/** The map of this worktree, or null while it is being read. */
export const mapOf = root => (kept.map.get()?.root === root ? kept.map.get() : null);
let known = null;
/** Everything that is drawn of a map, worked out once for each that is read: { map, starts, tests, alone, order, rest, short, all }. `all`: how many rows the whole
 * tree has. */
export function workedOut(read) {
  if (known?.at !== read.at || known.root !== read.root) {
    const map = walkable(read),
      parts = sorted(map);
    known = { at: read.at, root: read.root, map, ...parts, ...readingOrder(map, parts), short: inShort(map, parts), all: rowsOf(map, parts.starts).length };
  }
  return known;
}

/** The header runs it: it reads the map again when other files changed, and only while somebody looks at it. */
export class Maps {
  look(cx) {
    const w = current(),
      git = kept.git.get();
    if (this.busy || !git?.repo) return;
    const source = kept.tab.get() === "changes" && viewNow() !== "files" && !foldsOf(layout()).files,
      board = Boolean(w && git.root === w.path && boardOf(layout()) && planOf(w));
    if (!source && !board) return;
    const key = JSON.stringify([git.root, git.fork, (changedIn({ path: git.root }) ?? []).map(f => [f.path, f.status, f.add, f.del])]);
    if (key === this.key || Date.now() < (this.due ?? 0)) return;
    this.busy = true;
    cx.spawn(async () => {
      const began = Date.now();
      let got;
      try {
        got = await tool("map.py", ["read", git.root, ...(git.fork ? [git.fork] : [])], 60000);
      } catch (e) {
        got = { files: [], between: [], limited: false, error: String(e.message ?? e) };
      }
      this.key = key;
      this.busy = false;
      this.due = Date.now() + Math.max(1500, 4 * (Date.now() - began)); // a large project isn't read all the time
      kept.map.set({ ...got, root: git.root, at: Date.now() });
    });
  }
}
