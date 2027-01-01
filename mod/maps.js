// How the files of a branch fit together, from what map.py reads: as a tree of what uses what, and in the order in which they are best read. What is drawn is in
// map-view.js. All but the last part is only about lists, so that Node can test it.
import { layout } from "herdr";
import { boardOf, foldsOf } from "./arrange.js";
import { current, tool } from "./data.js";
import { kept } from "./kept.js";
import { planOf } from "./plans.js";

const byPath = (a, b) => a.path.localeCompare(b.path, "en");
/** What `read` of map.py prints, ready to walk: { at: path -> file, files, used: path -> [the files of the map that use it] }. What a file uses is always in the
 * map too. A `between` one didn't change, and is only there to show the way. */
export function walkable({ files = [], between = [] }) {
  const at = new Map([...files, ...between.map(f => ({ ...f, between: true }))].map(f => [f.path, f])),
    used = new Map();
  for (const f of at.values()) {
    if (f.test) continue;
    for (const u of f.uses) {
      if (!used.has(u)) used.set(u, []);
      used.get(u).push(f.path);
    }
  }
  return { at, files, used };
}
/** Everything that a file leads to, itself too. */
function reach(map, path, seen = new Set()) {
  const todo = [path];
  while (todo.length) {
    const now = todo.pop();
    if (seen.has(now)) continue;
    seen.add(now);
    todo.push(...map.at.get(now).uses);
  }
  return seen;
}
const STEPS = 100000; // more than that isn't walked to find out which part is the largest
/** { starts, tests, alone }: where the tree begins, the largest part first, then the tests, and what nothing in the branch leads to and that leads nowhere. */
export function sorted(map) {
  const plain = [...map.at.values()].filter(f => !f.test),
    linked = plain.filter(f => map.used.has(f.path) || f.uses.length),
    begin = linked.filter(f => !map.used.has(f.path)),
    lines = linked.reduce((n, f) => n + f.uses.length, 0),
    size = new Map(begin.map(f => [f.path, begin.length * lines > STEPS ? f.uses.length : reach(map, f.path).size])),
    starts = begin.sort((a, b) => size.get(b.path) - size.get(a.path) || byPath(a, b)),
    seen = new Set();
  for (const f of starts) reach(map, f.path, seen);
  // Files that use each other, without one that begins: the one that names most of them.
  for (const f of [...linked].sort((a, b) => b.uses.length - a.uses.length || byPath(a, b)))
    if (!seen.has(f.path)) {
      starts.push(f);
      reach(map, f.path, seen);
    }
  return { starts, tests: map.files.filter(f => f.test).sort(byPath), alone: plain.filter(f => !seen.has(f.path)).sort(byPath) };
}
/** The tree as rows, no more than `most`: [{ file, depth, kids, under, again }]. `under`: the file above it. One that is used in several places opens in the first
 * one: `again` is true in the others. `closed(path, depth)`: is it folded? */
export function rowsOf(map, starts, closed = () => false, most = Infinity) {
  const rows = [],
    drawn = new Set();
  const todo = starts.map(f => [f.path, 0, null]).reverse(); // a list of its own: a long chain would be too deep for calls
  while (todo.length && rows.length < most) {
    const [path, depth, under] = todo.pop(),
      file = map.at.get(path),
      kids = file.uses.length,
      again = drawn.has(path);
    drawn.add(path);
    rows.push({ file, depth, under, kids: again ? 0 : kids, again: again && kids > 0 });
    if (!again && !closed(path, depth)) for (let i = kids - 1; i >= 0; i--) todo.push([file.uses[i], depth + 1, path]);
  }
  return rows;
}
/** What to read first: the smallest pieces, then what is built with them, each test after what it tests. What fits nowhere comes last. */
export function readingOrder(map, { starts, tests, alone } = sorted(map)) {
  const order = [],
    seen = new Set(),
    waiting = new Map(tests.map(f => [f, new Set(f.uses.filter(u => !map.at.get(u).between))])),
    testedBy = new Map();
  for (const [f, needs] of waiting) for (const u of needs) testedBy.set(u, [...(testedBy.get(u) ?? []), f]);
  const read = f => {
    order.push(f);
    for (const one of testedBy.get(f.path) ?? []) {
      const needs = waiting.get(one);
      needs.delete(f.path);
      if (needs.size) continue;
      waiting.delete(one);
      order.push(one);
    }
  };
  for (const f of starts) {
    const way = seen.has(f.path) ? [] : [[f, 0]]; // from the start down to where it is now: [file, how many of its uses were seen]
    seen.add(f.path);
    while (way.length) {
      const at = way[way.length - 1],
        next = at[0].uses[at[1]++];
      if (next === undefined) {
        way.pop();
        if (!at[0].between) read(at[0]);
      } else if (!seen.has(next)) {
        seen.add(next);
        way.push([map.at.get(next), 0]);
      }
    }
  }
  return { order, rest: [...waiting.keys(), ...alone] };
}
/** A change here can show somewhere else too: files that this branch doesn't change use it. A new file can't surprise anybody, and neither can a page that only
 * the router opens. */
export const isShared = (f, map) => f.status === "M" && f.others > 0 && f.others + (map.used.get(f.path)?.length ?? 0) > 1;
/** How many files still want it, tests too. */
export const wanting = (f, map) => (f.others ?? 0) + (map.used.get(f.path)?.length ?? 0) + (f.tested ?? 0);
/** It is gone, and something still wants it. */
export const isMissed = (f, map) => f.status === "D" && wanting(f, map) > 0;
/** { missed, shared }: what to look at closely, the file that most others use first. */
export function closely(map) {
  const most = is => map.files.filter(f => !f.test && is(f, map)).sort((a, b) => b.others - a.others || byPath(a, b));
  return { missed: most(isMissed), shared: most(isShared) };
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
export const mapOf = root => (kept.map.get()?.root === root && kept.map.get().laid ? kept.map.get() : null);
const paths = files => files.map(f => f.path);
/** What takes long to work out of a map, done once after it is read: a drawing has only 50 ms. */
export function laidOut(read) {
  const map = walkable(read),
    parts = sorted(map),
    { order, rest } = readingOrder(map, parts);
  return Object.fromEntries(Object.entries({ ...parts, order, rest }).map(([part, files]) => [part, paths(files)]));
}
let known = null;
/** Everything that is drawn of a map: { map, starts, tests, alone, order, rest, close, all }. `all`: how many rows the whole tree has. */
export function workedOut(read) {
  if (known?.at !== read.at || known.root !== read.root) {
    const map = walkable(read),
      parts = Object.fromEntries(Object.entries(read.laid).map(([part, some]) => [part, some.map(path => map.at.get(path))]));
    known = {
      at: read.at,
      root: read.root,
      map,
      ...parts,
      close: closely(map),
      all: parts.starts.length + [...map.at.values()].reduce((n, f) => n + (f.test ? 0 : f.uses.length), 0), // each opens once
    };
  }
  return known;
}

const PAUSE = 3000,
  AFTER_ERROR = 30000;
/** The header runs it: it reads the map again when something in the worktree changed, and only while somebody looks at it. */
export class Maps {
  look(cx) {
    const w = current(),
      git = kept.git.get();
    if (this.busy || !git?.repo) return;
    if (git.root === this.root && (git.stamp === this.stamp || Date.now() < this.due)) return; // what a file imports can change without its line counts
    const source = kept.tab.get() === "changes" && viewNow() !== "files" && !foldsOf(layout()).files,
      board = Boolean(w && git.root === w.path && boardOf(layout()) && planOf(w));
    if (!source && !board) return;
    this.busy = true;
    cx.spawn(async () => {
      const began = Date.now();
      let got;
      try {
        got = await tool("map.py", ["read", git.root, ...(git.fork ? [git.fork] : [])], 60000);
        got.laid = laidOut(got);
      } catch (e) {
        got = { error: String(e.message ?? e), laid: laidOut({}) };
      }
      this.busy = false;
      this.root = git.root;
      this.stamp = got.error || got.late ? null : git.stamp; // null: once more, even if nothing changes
      this.due = Date.now() + Math.max(got.error ? AFTER_ERROR : PAUSE, 4 * (Date.now() - began)); // a large project isn't read all the time
      const now = JSON.stringify([git.root, got]);
      if (now === this.last && mapOf(git.root)) return;
      this.last = now;
      kept.map.set({ ...got, root: git.root, at: Date.now() });
    });
  }
}
