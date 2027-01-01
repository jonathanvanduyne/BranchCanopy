// How the islands lie: columns next to each other, in each one some places below each other, and in a place an island, or a few that share it as tabs. All of it
// works on the tree of layout.json, and changes nothing by itself: islands.js and seam.js do.
// Without imports, so that Node can test it. install.py puts the same columns back after an update.
//
// An arrangement: { columns: [{ id, size, hidden, places: [{ id, size, hidden, islands: ["chat"], shown: "chat" }] }], away: ["plan"] }. A `size` is
// { px } or { weight }, a share of what those in pixels leave.

/** Every island: its node in the tree, and the smallest size in which it can be used. */
export const ISLANDS = {
  files: { node: "code-island", wide: 420, high: 160 },
  summary: { node: "updates-island", wide: 320, high: 120 },
  chat: { node: "chat-column", wide: 320, high: 160 },
  plan: { node: "board", wide: 300, high: 160 },
};
export const GAP = 10, // between two islands, and around all of them
  TABS = 30, // the row of names over a place that several share
  RAIL = 44;

const find = (node, id) => (node?.id === id ? node : (node?.children ?? []).reduce((found, child) => found ?? find(child, id), null));
const copy = value => JSON.parse(JSON.stringify(value)),
  sum = (list, of) => list.reduce((n, x) => n + of(x), 0),
  clamp = (n, low, high) => Math.max(low, Math.min(n, Math.max(low, high)));
const ofNode = id => Object.keys(ISLANDS).find(name => ISLANDS[name].node === id),
  begins = start => node => node.id?.startsWith(start);

/** What the tree says now, or null if it is another layout. */
export function arrangementOf(tree) {
  const row = find(tree, "islands"),
    columns = (row?.children ?? []).filter(begins("col-"));
  if (!columns.length) return null;
  return {
    columns: columns.map(c => ({
      id: c.id,
      size: c.size ?? { weight: 1 },
      hidden: Boolean(c.hidden),
      places: c.children.filter(begins("place-")).map(p => {
        const stack = p.children.find(begins("stack-")),
          islands = (stack ?? p).children.map(n => ofNode(n.id)).filter(Boolean);
        return { id: p.id, size: p.size ?? { weight: 1 }, hidden: Boolean(p.hidden), islands, shown: ofNode(stack?.active) ?? islands[0] };
      }),
    })),
    away: (find(tree, "shelf")?.children ?? []).map(n => ofNode(n.id)).filter(Boolean),
  };
}
/** Is this an arrangement that can be built? It may come from a file of somebody else: every island is there once at most, and nothing else is. */
export function sound(arr) {
  const size = s => s && Object.keys(s).length === 1 && [s.px, s.weight].some(n => Number.isFinite(n) && n > 0 && n < 100000);
  if (!Array.isArray(arr?.columns) || !arr.columns.length || arr.columns.length > 9) return null;
  const seen = new Set();
  const columns = arr.columns.map(c => ({
    size: size(c?.size) ? c.size : { weight: 1 },
    places: (Array.isArray(c?.places) ? c.places.slice(0, 9) : []).flatMap(p => {
      const islands = (Array.isArray(p?.islands) ? p.islands : []).filter(
        id => typeof id === "string" && Object.hasOwn(ISLANDS, id) && !seen.has(id) && seen.add(id),
      );
      return islands.length ? [{ size: size(p.size) ? p.size : { weight: 1 }, islands, shown: islands.includes(p.shown) ? p.shown : islands[0] }] : [];
    }),
  }));
  const kept = columns.filter(c => c.places.length);
  return kept.length ? { columns: kept, away: Object.keys(ISLANDS).filter(id => !seen.has(id)) } : null;
}
/** Only how the islands lie, without what belongs to this window: for a saved layout. */
export const plain = arr => sound(arr);
/** Do two of them look the same, apart from sizes? */
export const alike = (a, b) =>
  JSON.stringify(a.columns.map(c => c.places.map(p => p.islands))) === JSON.stringify(b.columns.map(c => c.places.map(p => p.islands)));

const placesOf = arr => arr.columns.flatMap((c, col) => c.places.map((p, row) => ({ c, p, col, row })));
/** Where an island is: { c, p, col, row }, or undefined while it is put away. */
export const whereIs = (arr, id) => placesOf(arr).find(({ p }) => p.islands.includes(id));
/** Can you see it? Not when it is put away, nor behind another one in its place. */
export const visible = (arr, id) => {
  const at = whereIs(arr, id);
  return Boolean(at) && !at.c.hidden && !at.p.hidden && at.p.shown === id;
};

// --- sizes ---------------------------------------------------------------------------------

const highest = p => Math.max(...p.islands.map(id => ISLANDS[id].high)) + (p.islands.length > 1 ? TABS : 0),
  widest = c => Math.max(...c.places.flatMap(p => p.islands.map(id => ISLANDS[id].wide)));
const open = some => some.filter(x => !x.hidden);
/** How many pixels each gets of `room`, as Herdr works it out: those in pixels first, and the others share the rest, none below its smallest size. */
function shared(items, room) {
  const out = items.map(x => (x.size.px ? Math.max(x.size.px, x.min) : null));
  let left = room - sum(out, n => n ?? 0);
  const todo = new Set(items.flatMap((x, i) => (out[i] === null ? [i] : [])));
  while (todo.size) {
    const all = sum([...todo], i => items[i].size.weight ?? 1),
      small = [...todo].filter(i => (Math.max(0, left) * (items[i].size.weight ?? 1)) / all < items[i].min);
    for (const i of small.length ? small : todo) {
      out[i] = small.length ? items[i].min : (Math.max(0, left) * (items[i].size.weight ?? 1)) / all;
      todo.delete(i);
    }
    if (small.length) left -= sum(small, i => items[i].min);
  }
  return out;
}
/** Where everything that shows is, in a room of this size: [{ col, row, c, p, x, y, w, h }]. */
export function rectsOf(arr, wide, high) {
  const columns = arr.columns.map((c, col) => ({ c, col })).filter(({ c }) => !c.hidden && open(c.places).length),
    widths = shared(
      columns.map(({ c }) => ({ size: c.size, min: widest(c) })),
      wide - GAP * (columns.length - 1),
    );
  let x = 0;
  return columns.flatMap(({ c, col }, i) => {
    const places = c.places.map((p, row) => ({ p, row })).filter(({ p }) => !p.hidden),
      heights = shared(
        places.map(({ p }) => ({ size: p.size, min: highest(p) })),
        high - GAP * (places.length - 1),
      );
    let y = 0;
    const out = places.map(({ p, row }, j) => {
      const at = { c, p, col, row, x, y, w: widths[i], h: heights[j] };
      y += heights[j] + GAP;
      return at;
    });
    x += widths[i] + GAP;
    return out;
  });
}
/** Is there room for all of it, with none below its smallest size? */
export const fits = (arr, wide, high) => {
  const columns = open(arr.columns).filter(c => open(c.places).length);
  return (
    sum(columns, widest) + GAP * (columns.length - 1) <= wide && columns.every(c => sum(open(c.places), highest) + GAP * (open(c.places).length - 1) <= high)
  );
};
/** The same arrangement with every size as the share that it has now: then one more can take its part of it. */
function evened(arr, wide, high) {
  const out = copy(arr),
    all = { columns: out.columns.map(c => ({ ...c, hidden: false, from: c, places: c.places.map(p => ({ ...p, hidden: false, from: p })) })) };
  // What is put away for a while gets the share that it would have with everything in sight.
  for (const { c, p, w, h } of [...rectsOf(all, wide, high).map(r => ({ ...r, c: r.c.from, p: r.p.from })), ...rectsOf(out, wide, high)]) {
    c.size = { weight: Math.round(w) };
    p.size = { weight: Math.round(h) };
  }
  return out;
}

// --- moving --------------------------------------------------------------------------------

const without = (arr, id) => {
  for (const c of arr.columns) {
    for (const p of c.places) {
      p.islands = p.islands.filter(i => i !== id);
      if (p.shown === id) p.shown = p.islands[0];
    }
    c.places = c.places.filter(p => p.islands.length);
  }
  arr.columns = arr.columns.filter(c => c.places.length);
  arr.away = arr.away.filter(i => i !== id);
  return arr;
};
const weight = x => x.size.weight ?? 1,
  mean = list => Math.round(sum(list, weight) / Math.max(1, list.length)) || 1;

/** The island in another place. `to`: { kind: "column", col } for a new one before that column, { kind: "row", col, row } for a place above that one, or
 * { kind: "tab", col, row } to share it. What it leaves goes to those next to it, and a new place gets an even share. */
export function moved(arr, id, to, wide, high) {
  const out = evened(arr, wide, high),
    from = whereIs(out, id),
    alone = from?.p.islands.length === 1,
    whole = alone && from.c.places.length === 1, // its column goes with it
    target = out.columns[to.col];
  if (to.kind === "tab") {
    const p = target.places[to.row];
    if (p.islands.includes(id)) return out;
    without(out, id);
    p.islands.push(id);
    p.shown = id;
    return out;
  }
  const place = { size: { weight: 1 }, hidden: false, islands: [id], shown: id };
  if (to.kind === "column") {
    const others = open(out.columns).filter(c => !(whole && c === from.c)),
      before = out.columns[to.col];
    const column = { size: { weight: whole ? weight(from.c) : Math.max(mean(others) || 1, 1) }, hidden: false, places: [place] };
    without(out, id);
    const at = before ? out.columns.indexOf(before) : -1;
    out.columns.splice(at >= 0 ? at : before ? Math.min(to.col, out.columns.length) : out.columns.length, 0, column);
    return out;
  }
  const next = target.places[to.row],
    same = alone && from.c === target;
  place.size = { weight: same ? weight(from.p) : mean(open(target.places).filter(p => !(alone && p === from?.p))) };
  const at = next ? null : target.places.length;
  if (next && alone && next === from.p) return out; // above itself
  without(out, id);
  const index = at ?? target.places.indexOf(next);
  target.places.splice(index < 0 ? target.places.length : index, 0, place);
  if (!out.columns.includes(target)) out.columns.splice(Math.min(to.col, out.columns.length), 0, target);
  return out;
}
/** Where it would land if you let go with the mouse at `x` and `y`: a target for `moved`, or null to leave it where it is. Near a side of an island it becomes a
 * column there, near its top or bottom it goes above or below, and on its middle they share the place. */
export function targetAt(arr, id, x, y, wide, high) {
  const rects = rectsOf(arr, wide, high),
    near = GAP / 2,
    at = rects.find(r => x >= r.x - near && x < r.x + r.w + near && y >= r.y - near && y < r.y + r.h + near);
  if (!at || (at.p.islands.length === 1 && at.p.islands[0] === id)) return null;
  const u = (x - at.x) / at.w - 0.5,
    v = (y - at.y) / at.h - 0.5;
  if (Math.abs(u) < 0.2 && Math.abs(v) < 0.2) return at.p.islands.includes(id) ? null : { kind: "tab", col: at.col, row: at.row };
  return Math.abs(u) > Math.abs(v) ? { kind: "column", col: at.col + (u > 0 ? 1 : 0) } : { kind: "row", col: at.col, row: at.row + (v > 0 ? 1 : 0) };
}
/** Put away. The last one stays. */
export function removed(arr, id, wide, high) {
  if (!whereIs(arr, id) || sum(placesOf(arr), ({ p }) => p.islands.length) === 1) return arr;
  const out = without(evened(arr, wide, high), id);
  out.away.push(id);
  return out;
}
/** What to know of an island to put it back where it was: { col, row, alone, weight, px }. */
export function spotOf(arr, id, wide, high) {
  const at = whereIs(arr, id),
    r = at && rectsOf(arr, wide, high).find(r => r.p === at.p);
  return at ? { col: at.col, row: at.row, alone: at.c.places.length === 1, w: Math.round(r?.w ?? 0), h: Math.round(r?.h ?? 0) } : null;
}
/** Where each goes that never was anywhere. */
const FIRST = { files: { col: 9, alone: true, w: 700 }, chat: { col: 0, alone: true }, summary: { col: 0, row: 0 }, plan: { col: 9, alone: true, w: 390 } };
/** Back from being put away, to the `spot` where it was if there is room, or else to the first place that has some. */
export function added(arr, id, wide, high, spot = null) {
  if (whereIs(arr, id)) return arr;
  const at = spot ?? FIRST[id],
    n = arr.columns.length,
    near = Math.min(at.col, n);
  const tries = [
    ...(at.alone ? [{ kind: "column", col: near }] : []),
    ...(near < n ? [{ kind: "row", col: near, row: Math.min(at.row ?? 9, arr.columns[near].places.length) }] : []),
    { kind: "column", col: near },
    ...arr.columns.map((c, i) => ({ kind: "row", col: i, row: c.places.length })),
  ];
  for (const to of tries) {
    const out = moved(arr, id, to, wide, high);
    if (!fits(out, wide, high)) continue;
    const { c, p } = whereIs(out, id);
    if (to.kind === "column" && at.w) part(out.columns, c, at.w);
    if (to.kind === "row" && at.h) part(c.places, p, at.h);
    return out;
  }
  // No room anywhere: it shares the largest place, if it can be not the chat's.
  const rects = rectsOf(arr, wide, high).sort((a, b) => b.w * b.h - a.w * a.h),
    { col, row } = rects.find(({ p }) => !p.islands.includes("chat")) ?? rects[0] ?? { col: 0, row: 0 };
  return moved(arr, id, { kind: "tab", col, row }, wide, high);
}
/** Gives one of them this many pixels of what they have together, at most four fifths of it. */
function part(all, one, pixels) {
  const has = sum(
      all.filter(x => x !== one && !x.hidden),
      weight,
    ), // as many as they were pixels, before it came
    mine = Math.min(pixels, has * 0.8);
  one.size = { weight: Math.round((has * mine) / Math.max(1, has - GAP - mine)) || 1 };
}
/** One step with an arrow key, or the same arrangement if there is nowhere to go. */
export function nudged(arr, id, way, wide, high) {
  const at = whereIs(arr, id);
  if (!at) return arr;
  const { c, p, col, row } = at,
    shares = p.islands.length > 1,
    side = way === "left" || way === "right";
  let to = null;
  if (side && (shares || c.places.length > 1)) to = { kind: "column", col: way === "left" ? col : col + 1 };
  else if (side) {
    const beside = arr.columns[col + (way === "left" ? -1 : 1)];
    if (beside) to = { kind: "row", col: arr.columns.indexOf(beside), row: 0 };
  } else if (shares) to = { kind: "row", col, row: way === "up" ? row : row + 1 };
  else if (way === "up" && row > 0) to = { kind: "row", col, row: row - 1 };
  else if (way === "down" && row < c.places.length - 1) to = { kind: "row", col, row: row + 2 };
  const out = to && moved(arr, id, to, wide, high);
  return out && fits(out, wide, high) ? out : arr;
}
/** Two columns, or two places of one, the other way around: what the button on the line between them does. */
export function turned(arr, { col, row }) {
  const out = copy(arr),
    list = row === undefined ? out.columns : out.columns[col].places,
    i = row ?? col,
    before = list.slice(0, i).findLastIndex(x => !x.hidden);
  if (before >= 0) [list[before], list[i]] = [list[i], list[before]];
  return out;
}

// --- the lines between them ----------------------------------------------------------------

/** What a drag of a line starts with: the two it is between, and how large they are. `line`: { col } for the one before that column, { col, row } for the one above
 * that place. */
export function lineAt(arr, { col, row }, wide, high) {
  const rects = rectsOf(arr, wide, high),
    down = row !== undefined,
    size = down ? "h" : "w",
    list = down ? arr.columns[col]?.places : arr.columns,
    shown = (list ?? []).flatMap((x, i) => {
      const r = rects.find(r => (down ? r.p : r.c) === x);
      return r ? [{ x, i, size: r[size], min: down ? highest(x) : widest(x), ids: down ? x.islands : x.places.flatMap(p => p.islands) }] : [];
    }),
    at = shown.findIndex(s => s.i === (down ? row : col));
  return at > 0 ? { shown, before: shown[at - 1], after: shown[at], simple: shown.length === 2 && shown.filter(s => s.x.size.px).length === 1 } : null;
}
/** What to give layout.resize when the mouse is `by` pixels further: [{ id, px or weight }]. Nobody gets smaller than their smallest size. */
export function dragged({ shown, before, after, simple }, by) {
  const both = before.size + after.size,
    first = Math.round(clamp(before.size + by, before.min, both - after.min));
  const now = s => (s === before ? first : s === after ? Math.round(both) - first : Math.round(s.size));
  return simple ? [before, after].filter(s => s.x.size.px).map(s => ({ id: s.x.id, px: now(s) })) : shown.map(s => ({ id: s.x.id, weight: now(s) }));
}
/** The islands that the drag made less than half as large as they can be used: then you want them out of the way. Never the chat. */
export function squeezed({ before, after }, by) {
  const small = [
    [before, before.size + by],
    [after, after.size - by],
  ].find(([s, size]) => size < s.min / 2);
  return small && !small[0].ids.includes("chat") ? small[0].ids : null;
}
/** The corner of the chat where a line beside it meets one above or below it: { right, top, lines }, or null without one of them. */
export function cornerOf(arr) {
  const at = arr && whereIs(arr, "chat");
  if (!at || at.c.hidden || at.p.hidden) return null;
  const shows = c => !c.hidden && open(c.places).length,
    after = (list, i, ok) => list.findIndex((x, j) => j > i && ok(x)),
    right = after(arr.columns, at.col, shows),
    below = after(at.c.places, at.row, p => !p.hidden),
    left = arr.columns.slice(0, at.col).some(shows),
    above = at.c.places.slice(0, at.row).some(p => !p.hidden);
  if ((right < 0 && !left) || (below < 0 && !above)) return null;
  return { right: right >= 0, top: above, lines: [{ col: right >= 0 ? right : at.col }, { col: at.col, row: above ? at.row : below }] };
}

// --- putting away for a while ----------------------------------------------------------------

/** What to do so that only the places show that `keep` says: [["hide" or "show", id]], only for what isn't so yet. The lines between them go along, and the bar at
 * the edge of the window comes, also for an island that you put away. */
export function folding(tree, keep) {
  const arr = arrangementOf(tree),
    out = [];
  if (!arr) return out;
  const set = (id, hide) => {
    const node = find(tree, id);
    if (node && Boolean(node.hidden) !== hide) out.push([hide ? "hide" : "show", id]);
  };
  const line = (row, node, any) => {
    const i = row.children.findIndex(n => n.id === node.id),
      seam = row.children[i - 1];
    if (seam?.id.startsWith("seam-")) set(seam.id, !any);
  };
  let columns = false,
    away = false;
  for (const c of arr.columns) {
    const column = find(tree, c.id);
    let places = false;
    for (const p of c.places) {
      const shows = keep(p);
      away ||= !shows;
      set(p.id, !shows);
      line(column, p, shows && places);
      places ||= shows;
    }
    set(c.id, !places);
    line(find(tree, "islands"), c, places && columns);
    columns ||= places;
  }
  const side = away || onBar(arr) ? sideOf(arr) : null;
  for (const at of ["left", "right"]) set(`rail-${at}`, side !== at);
  return out;
}
/** Is one put away that has its place on the bar? The plan has a button over the chat instead. */
const onBar = arr => arr.away.some(id => id !== "plan");
/** The side of the window that the bar is on with this arrangement, or null without one. */
export const barOf = arr => (onBar(arr) || placesOf(arr).some(({ c, p }) => c.hidden || p.hidden) ? sideOf(arr) : null);
/** On which side of the window the bar goes: the one that the chat isn't at. */
export const sideOf = arr => {
  const at = whereIs(arr, "chat");
  return at && at.col > 0 && at.col === arr.columns.length - 1 ? "left" : "right";
};
/** Where the bar is now, or null while there is none. */
export const railOf = tree =>
  ["left", "right"].find(side => {
    const node = find(tree, `rail-${side}`);
    return node && !node.hidden;
  }) ?? null;
/** Which islands you can't see now: { files, summary, chat, plan }. */
export function foldsOf(tree) {
  const arr = arrangementOf(tree);
  return Object.fromEntries(Object.keys(ISLANDS).map(id => [id, arr ? !visible(arr, id) : id === "plan"]));
}
/** Is the plan board there? */
export const boardOf = tree => !foldsOf(tree).plan;

// --- the tree ------------------------------------------------------------------------------

const edge = (id, props, size = GAP) => ({ id, type: "block", size: { px: size }, content: { mod: "canopy", props: { part: "edge", ...props } } });
/** The number in the names of its columns: another one with each arrangement. */
export const nameOf = tree => Math.max(0, ...(find(tree, "islands")?.children ?? []).map(c => Number(/^col-(\d+)-/.exec(c.id ?? "")?.[1] ?? 0)));
/** The tree with the islands in this arrangement. Each node of it gets a new name: Herdr keeps the sizes that you drag by name, and they belong to the
 * arrangement before. The islands keep theirs, so what is in them goes on. */
export function treeWith(tree, arr) {
  const out = copy(tree),
    row = find(out, "islands"),
    n = nameOf(tree) + 1;
  const island = id => {
    const { size: _size, hidden: _hidden, min: _min, ...node } = copy(find(tree, ISLANDS[id].node));
    return node;
  };
  const columns = arr.columns.map((c, i) => ({
    id: `col-${n}-${i}`,
    type: "column",
    resizable: false,
    size: c.size,
    min: Math.max(...c.places.flatMap(p => p.islands.map(id => ISLANDS[id].wide))),
    children: c.places.flatMap((p, j) => {
      const id = `${n}-${i}-${j}`,
        place = {
          id: `place-${id}`,
          type: "column",
          resizable: false,
          size: p.size,
          min: highest(p),
          children:
            p.islands.length === 1
              ? [island(p.islands[0])]
              : [
                  edge(`tabs-${id}`, { part: "tabs", stack: `stack-${id}` }, TABS),
                  { id: `stack-${id}`, type: "stack", active: ISLANDS[p.shown].node, resizable: false, children: p.islands.map(island) },
                ],
        };
      return j ? [edge(`seam-${id}`, { side: "rows", col: i, row: j }), place] : [place];
    }),
  }));
  row.children = [
    edge("m1", { side: "room" }),
    ...columns.flatMap((c, i) => (i ? [edge(`seam-${n}-${i}`, { side: "columns", col: i }), c] : [c])),
    edge("m2", { side: "none" }),
  ];
  find(out, "shelf").children = arr.away.map(island);
  const hidden = new Set(placesOf(arr).flatMap(({ c, p }) => (c.hidden || p.hidden ? p.islands : [])));
  for (const [how, id] of folding(out, p => !hidden.has(p.islands[0]))) {
    const node = find(out, id);
    if (how === "hide") node.hidden = true;
    else delete node.hidden;
  }
  return out;
}
