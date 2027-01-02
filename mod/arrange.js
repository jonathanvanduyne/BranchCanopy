// How the islands lie: columns next to each other, in each one some places below each other, and in a place an island, or a few that share it as tabs. All of it
// works on the tree of layout.json, and changes nothing by itself: islands.js and seam.js do.
// Without imports, so that Node can test it. install.py puts the same columns back after an update.
//
// An arrangement: { columns: [{ id, size, places: [{ id, size, hidden, islands: ["chat"], shown: "chat" }] }], away: ["plan"] }. A `size` is { px } or { weight }, a
// share of what those in pixels leave. A column is there as long as one of its places shows.

/** Every island: its node in the tree, and the smallest size in which it can be used. */
export const ISLANDS = {
  files: { node: "code-island", wide: 420, high: 160 },
  summary: { node: "updates-island", wide: 320, high: 120 },
  chat: { node: "chat-column", wide: 320, high: 160 },
  plan: { node: "board", wide: 300, high: 160 },
  checks: { node: "checks", wide: 320, high: 200 },
};
/** Those that have a button over the chat. While they are put away they need no bar at the edge, but they are on it when there is one. */
export const EXTRA = ["plan", "checks"];
const CATCH = 8, // so close to one of its marks, a line stays on it
  MOVES = 3; // fewer pixels are a click
export const GAP = 10, // between two islands, and around all of them
  TABS = 30, // the row of names over a place that several share
  RAIL = 44;

/** A node of the tree. */
export const find = (node, id) => (node?.id === id ? node : (node?.children ?? []).reduce((found, child) => found ?? find(child, id), null));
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
      places: (c.children ?? []).filter(begins("place-")).map(p => {
        const stack = p.children?.find(begins("stack-")),
          islands = ((stack ?? p).children ?? []).map(n => ofNode(n.id)).filter(Boolean);
        return { id: p.id, size: p.size ?? { weight: 1 }, hidden: Boolean(p.hidden || c.hidden), islands, shown: ofNode(stack?.active) ?? islands[0] };
      }),
    })),
    away: (find(tree, "shelf")?.children ?? []).map(n => ofNode(n.id)).filter(Boolean),
  };
}
/** The arrangement without anything else that came with it, or null if it is none. It may come from a file of somebody else: every island is there once at most, and
 * only the ones that `may` be. */
export function sound(arr, may = Object.keys(ISLANDS)) {
  const size = s => s && Object.keys(s).length === 1 && [s.px, s.weight].some(n => Number.isFinite(n) && n > 0 && n < 100000);
  if (!Array.isArray(arr?.columns) || !arr.columns.length || arr.columns.length > 9) return null;
  const seen = new Set();
  const columns = arr.columns.map(c => ({
    size: size(c?.size) ? c.size : { weight: 1 },
    places: (Array.isArray(c?.places) ? c.places.slice(0, 9) : []).flatMap(p => {
      const islands = (Array.isArray(p?.islands) ? p.islands : []).filter(id => may.includes(id) && !seen.has(id) && seen.add(id));
      return islands.length ? [{ size: size(p.size) ? p.size : { weight: 1 }, islands, shown: islands.includes(p.shown) ? p.shown : islands[0] }] : [];
    }),
  }));
  const kept = columns.filter(c => c.places.length);
  return kept.length ? { columns: kept, away: Object.keys(ISLANDS).filter(id => !seen.has(id)) } : null;
}
const looks = arr => JSON.stringify(arr.columns.map(c => c.places.map(p => p.islands)));
/** Do two of them look the same, apart from sizes? */
export const alike = (a, b) => looks(a) === looks(b);

const placesOf = arr => arr.columns.flatMap((c, col) => c.places.map((p, row) => ({ c, p, col, row })));
/** Where an island is: { c, p, col, row }, or undefined while it is put away. */
export const whereIs = (arr, id) => placesOf(arr).find(({ p }) => p.islands.includes(id));
/** Can you see it? Not when it is put away, nor behind another one in its place. */
export const visible = (arr, id) => {
  const at = whereIs(arr, id);
  return Boolean(at) && !at.p.hidden && at.p.shown === id;
};

/** The same arrangement with those places hidden that `hides` says, and the others in sight. */
export const hiding = (arr, hides = () => false) => ({
  ...arr,
  columns: arr.columns.map(c => ({ ...c, places: c.places.map(p => ({ ...p, hidden: Boolean(hides(p)) })) })),
});

// --- sizes ---------------------------------------------------------------------------------

const highest = p => Math.max(...p.islands.map(id => ISLANDS[id].high)) + (p.islands.length > 1 ? TABS : 0),
  weight = x => x.size.weight ?? 1;
/** The smallest width in which all of a column can be used. */
export const widest = c => Math.max(...c.places.flatMap(p => p.islands.map(id => ISLANDS[id].wide)));
const open = c => c.places.filter(p => !p.hidden);
/** Is anything of this column in sight? */
export const shows = c => open(c).length > 0;
/** How many pixels each gets of `room`, as Herdr works it out: those in pixels first, and the others share the rest, none below its smallest size. */
function shared(items, room) {
  const out = items.map(x => (x.size.px ? Math.max(x.size.px, x.min) : null));
  let left = room - sum(out, n => n ?? 0);
  const todo = new Set(items.flatMap((x, i) => (out[i] === null ? [i] : [])));
  while (todo.size) {
    const all = sum([...todo], i => weight(items[i])),
      share = i => (Math.max(0, left) * weight(items[i])) / all,
      small = [...todo].filter(i => share(i) < items[i].min);
    for (const i of small.length ? small : [...todo]) {
      out[i] = small.length ? items[i].min : share(i);
      todo.delete(i);
    }
    left -= sum(small, i => items[i].min);
  }
  return out;
}
/** Where everything that shows is, in a room of this size: [{ col, row, c, p, x, y, w, h }]. */
export function rectsOf(arr, wide, high) {
  const columns = arr.columns.map((c, col) => ({ c, col })).filter(({ c }) => shows(c)),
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
const gaps = list => GAP * (list.length - 1),
  need = (list, least) => sum(list, x => Math.max(x.size.px ?? 0, least(x))) + gaps(list);
/** Is there room for all of it, with none below its smallest size? */
export function fits(arr, wide, high) {
  const columns = arr.columns.filter(shows);
  return need(columns, widest) <= wide && columns.every(c => need(open(c), highest) <= high);
}
/** The same one, without the sizes in pixels that are in the way of fitting: it may have been made for a larger window. If it is too much even without them, they
 * stay, unless one is larger than all the room: then columns make room instead (see `crowd`), and come back with their size. */
export function fitted(arr, wide, high) {
  const loose = (list, seen, least, room) => {
    const tight = sum(seen, least) + gaps(seen) > room;
    return need(seen, least) <= room ? list : list.map(x => (x.size.px && (!tight || x.size.px > room) ? { ...x, size: { weight: 1 } } : x));
  };
  const columns = loose(arr.columns, arr.columns.filter(shows), widest, wide);
  return { ...arr, columns: columns.map(c => ({ ...c, places: loose(c.places, open(c), highest, high) })) };
}
/** The same arrangement with every size as the share that it has now: then one more can take its part of it. What is hidden for a while gets the share that it would
 * have with everything in sight. */
function evened(arr, wide, high) {
  const out = copy(arr);
  for (const { col, row, w, h } of [hiding(arr), arr].flatMap(a => rectsOf(a, wide, high))) {
    out.columns[col].size = { weight: Math.round(w) };
    out.columns[col].places[row].size = { weight: Math.round(h) };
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
const mean = list => Math.round(sum(list, weight) / Math.max(1, list.length)) || 1;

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
    p.hidden = false;
    return out;
  }
  const place = { size: { weight: 1 }, hidden: false, islands: [id], shown: id };
  if (to.kind === "column") {
    const column = { size: { weight: whole ? weight(from.c) : mean(out.columns.filter(shows)) }, places: [place] };
    without(out, id);
    const at = out.columns.indexOf(target);
    out.columns.splice(at < 0 ? to.col : at, 0, column);
    return out;
  }
  const next = target.places[to.row];
  if (alone && next === from.p) return out; // above itself
  place.size = { weight: alone && from.c === target ? weight(from.p) : mean(open(target)) };
  without(out, id);
  target.places.splice(next ? target.places.indexOf(next) : target.places.length, 0, place);
  if (!out.columns.includes(target)) out.columns.splice(to.col, 0, target); // it was the only one there
  return out;
}
/** Every place where an island can go: [{ arr, x, y, w, h }], the arrangement with it there and its rectangle in that. The first one is where it is now. Only those
 * in which nobody gets too small. `share`: the places of the others instead, to share one of them. */
export function placesFor(arr, id, wide, high, share = false) {
  // One that is hidden for now can have its own place back.
  if (whereIs(arr, id)?.p.hidden) arr = hiding(arr, p => p.hidden && !p.islands.includes(id));
  const from = whereIs(arr, id),
    there = a => rectsOf(a, wide, high).find(r => r.p.islands.includes(id));
  const ways = share
    ? placesOf(arr).flatMap(({ p, col, row }) => (p.islands.some(i => i !== id) ? [{ kind: "tab", col, row }] : []))
    : [
        ...Array.from({ length: arr.columns.length + 1 }, (_, col) => ({ kind: "column", col })),
        ...arr.columns.flatMap((c, col) => Array.from({ length: c.places.length + 1 }, (_, row) => ({ kind: "row", col, row }))),
      ];
  const seen = new Set();
  return [...(from && !share ? [arr] : []), ...ways.map(to => moved(arr, id, to, wide, high))].flatMap(a => {
    const key = looks(a);
    if (seen.has(key) || (a !== arr && !fits(a, wide, high))) return [];
    seen.add(key);
    const { x, y, w, h, c } = there(a);
    return [{ arr: a, x, y, w, h, tall: c.places.length === 1 }];
  });
}
/** The one of them that the mouse means: the nearest. It only depends on where the mouse is, not on the way there. `last`: the one that it meant until now, which
 * it has to leave clearly. One with a column of its own counts by how far you are to its side: between above and below an island, there is none. */
export function nearest(places, x, y, last = null) {
  const far = p => {
    const out = Math.max(p.x - x, x - p.x - p.w, 0) + Math.max(p.y - y, y - p.y - p.h, 0); // how far outside it the mouse is
    const [across, down] = p.tall ? [1.5, 0.6] : [1, 1];
    return Math.hypot((x - p.x - p.w / 2) * across, (y - p.y - p.h / 2) * down) + 2 * out - (p === last ? 50 : 0);
  };
  return places.reduce((best, p) => (far(p) < far(best) ? p : best));
}
/** Put away. The last one stays. */
export function removed(arr, id, wide, high) {
  if (!whereIs(arr, id) || sum(placesOf(arr), ({ p }) => p.islands.length) === 1) return arr;
  const out = without(evened(arr, wide, high), id);
  out.away.push(id);
  return out;
}
/** What to know of an island to put it back where it was: { col, row, alone, w, h }, the last two in pixels. */
export function spotOf(arr, id, wide, high) {
  const at = whereIs(arr, id),
    r = at && rectsOf(arr, wide, high).find(r => r.p === at.p);
  return at ? { col: at.col, row: at.row, alone: at.c.places.length === 1, w: Math.round(r?.w ?? 0), h: Math.round(r?.h ?? 0) } : null;
}
/** Where each goes that never was anywhere. */
const FIRST = {
  files: { col: 9, alone: true, w: 700 },
  chat: { col: 0, alone: true },
  summary: { col: 0, row: 0 },
  plan: { col: 9, alone: true, w: 390 },
  checks: { under: "files", row: 9, h: 370 },
};
/** Back from being put away, to the `spot` where it was if there is room, or else to the first place that has some. */
export function added(arr, id, wide, high, spot = null) {
  if (whereIs(arr, id)) return arr;
  const at = spot ?? FIRST[id],
    n = arr.columns.length,
    near = at.under ? (whereIs(arr, at.under)?.col ?? n) : Math.min(at.col, n);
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
    if (to.kind === "column" && at.w) part(out.columns.filter(shows), c, at.w);
    if (to.kind === "row" && at.h) part(open(c), p, at.h);
    return out;
  }
  // No room anywhere: it shares the largest place, if it can be not the chat's.
  const rects = rectsOf(arr, wide, high).sort((a, b) => b.w * b.h - a.w * a.h),
    { col, row } = rects.find(({ p }) => !p.islands.includes("chat")) ?? rects[0] ?? { col: 0, row: 0 };
  return moved(arr, id, { kind: "tab", col, row }, wide, high);
}
/** Gives one of them this many pixels of what they have together, at most four fifths of it. */
function part(all, one, pixels) {
  const has = sum(all, x => (x === one ? 0 : weight(x))), // as many as they were pixels, before it came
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
    before = list.slice(0, i).findLastIndex(row === undefined ? shows : p => !p.hidden);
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
  if (at <= 0) return null;
  const line = { col, row, shown, before: shown[at - 1], after: shown[at], simple: shown.length === 2 && shown.filter(s => s.x.size.px).length === 1 };
  const full = sum(shown, s => s.size) + gaps(shown) > (down ? high : wide) + 1; // they don't even fit: then nothing is where it seems to be
  return { ...line, marks: full ? [] : marksOf(line, rects, high) };
}
/** The sizes of all that share the room with the line, when it is `by` pixels further. Nobody gets smaller than their smallest size. */
function sizesAt({ shown, before, after, simple }, by) {
  const both = before.size + after.size,
    first = Math.round(clamp(before.size + by, before.min, both - after.min));
  return shown.flatMap(s => {
    const now = s === before ? first : s === after ? Math.round(both) - first : Math.round(s.size);
    return simple ? (s.x.size.px ? [{ ...s, size: { px: now } }] : []) : [{ ...s, size: { weight: now } }];
  });
}
/** What to give layout.resize when the mouse is `by` pixels further: [{ id, px or weight }]. */
export const dragged = (line, by) => sizesAt(line, by).map(({ x, size }) => ({ id: x.id, ...size }));
/** The same arrangement with that line (as `lineAt` has it) `by` pixels further. */
export function resized(arr, line, by) {
  const out = copy(arr),
    list = line.row === undefined ? out.columns : out.columns[line.col].places;
  for (const { i, size } of sizesAt(line, by)) list[i].size = size;
  return out;
}
/** Where a line likes to be: { by: pixels from where it is, why }. That is where both sides are the same size ("even"), and where it goes on from a line in the
 * column beside it ("beside"). */
function marksOf({ col, row, before, after }, rects, high) {
  const marks = [{ by: (after.size - before.size) / 2, why: "even" }];
  if (row !== undefined) {
    const end = r => r.y + r.h,
      mine = end(rects.find(r => r.p === before.x)),
      columns = [...new Set(rects.map(r => r.col))],
      beside = r => Math.abs(columns.indexOf(r.col) - columns.indexOf(col)) === 1;
    marks.push(...rects.filter(r => beside(r) && end(r) < high - GAP).map(r => ({ by: end(r) - mine, why: "beside" })));
  }
  return marks.filter(({ by }) => before.size + by >= before.min && after.size - by >= after.min);
}
/** The mouse is `by` pixels further. Close to one of its marks, the line stays on the nearest: { by, why }. Until the mouse has really moved nothing does, or a
 * click close to a mark would already resize. */
export function caughtBy(line, by) {
  line.moved ||= Math.abs(by) >= MOVES;
  if (!line.moved) return { by: 0, why: null };
  const far = m => Math.abs(m.by - by);
  return line.marks.filter(m => far(m) <= CATCH).sort((a, b) => far(a) - far(b))[0] ?? { by, why: null };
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
  if (!at || at.p.hidden) return null;
  const sees = p => !p.hidden,
    after = (list, i, ok) => list.findIndex((x, j) => j > i && ok(x)),
    right = after(arr.columns, at.col, shows),
    below = after(at.c.places, at.row, sees),
    left = arr.columns.slice(0, at.col).some(shows),
    above = at.c.places.slice(0, at.row).some(sees);
  if ((right < 0 && !left) || (below < 0 && !above)) return null;
  return { right: right >= 0, top: above, lines: [{ col: right >= 0 ? right : at.col }, { col: at.col, row: above ? at.row : below }] };
}

// --- the bar at the edge ---------------------------------------------------------------------

/** The side of the window that the bar is on with this arrangement, or null without one. It has a place for what is hidden and for what you put away, except those
 * that have a button over the chat instead. It is where the chat isn't. */
export function barOf(arr) {
  if (!arr.away.some(id => !EXTRA.includes(id)) && !placesOf(arr).some(({ p }) => p.hidden)) return null;
  const at = whereIs(arr, "chat");
  return at && at.col > 0 && at.col === arr.columns.length - 1 ? "left" : "right";
}
/** Which islands you can't see now: { files, summary, chat, … }. */
export function foldsOf(tree) {
  const arr = arrangementOf(tree);
  return Object.fromEntries(Object.keys(ISLANDS).map(id => [id, arr ? !visible(arr, id) : EXTRA.includes(id)]));
}
/** Is the plan board there? */
export const boardOf = tree => !foldsOf(tree).plan;

// --- the tree ------------------------------------------------------------------------------

const edge = (id, props, size = GAP) => ({ id, type: "block", size: { px: size }, content: { mod: "canopy", props: { part: "edge", ...props } } });
/** The number in the names of its columns: another one with each arrangement. */
export const nameOf = tree => Math.max(0, ...(find(tree, "islands")?.children ?? []).map(c => Number(/^col-(\d+)-/.exec(c.id ?? "")?.[1] ?? 0)));
/** The islands that Herdr hides by themselves, without their places: an older version did that. */
export const strays = tree => Object.values(ISLANDS).flatMap(({ node }) => (find(tree, node)?.hidden ? [node] : []));
/** The tree with the islands in this arrangement, and the number `n` in every name that isn't an island's. Herdr keeps by name what you drag and hide, and that
 * belongs to the arrangement before. The islands keep their names, so what is in them goes on. install.py builds the same. */
export function treeWith(tree, arr, n = nameOf(tree) + 1) {
  const out = copy(tree),
    bar = barOf(arr);
  const island = id => {
    const { size: _size, hidden: _hidden, min: _min, ...node } = copy(find(tree, ISLANDS[id].node));
    return node;
  };
  const hide = (node, on) => (on ? { ...node, hidden: true } : node);
  /** One after the other, with a line before each that has another one in sight before it. */
  const lined = (list, sees, line, make) => {
    let any = false;
    return list.flatMap((x, i) => {
      const seam = i ? [hide(line(i), !any || !sees(x))] : [];
      any ||= sees(x);
      return [...seam, hide(make(x, i), !sees(x))];
    });
  };
  const place = (p, id) => ({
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
  });
  const columns = lined(
    arr.columns,
    shows,
    i => edge(`seam-${n}-${i}`, { side: "columns", col: i }),
    (c, i) => ({
      id: `col-${n}-${i}`,
      type: "column",
      resizable: false,
      size: c.size,
      min: widest(c),
      children: lined(
        c.places,
        p => !p.hidden,
        j => edge(`seam-${n}-${i}-${j}`, { side: "rows", col: i, row: j }),
        (p, j) => place(p, `${n}-${i}-${j}`),
      ),
    }),
  );
  const rail = side => (bar === side ? [edge(`rail-${n}`, { part: "rail" }, RAIL)] : []);
  find(out, "islands").children = [...rail("left"), edge("m1", { side: "room" }), ...columns, edge("m2", { side: "none" }), ...rail("right")];
  find(out, "shelf").children = arr.away.map(island);
  return out;
}
