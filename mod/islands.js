// The islands: what each is called, and everything that moves them. arrange.js works out how they lie, arranger.js draws the way there, and here it gets into the
// layout's file, which Herdr reads again by itself: its command for this, layout.set, takes nothing from a script that is as deep as this tree.
// What is in the islands goes on in the meantime: the chat, the terminals and the open file never start again.
import { appHome, closeOverlay, layout, notify, openOverlay, readTextFile, run, settings, shared, writeTextFile } from "herdr";
import {
  GAP,
  ISLANDS,
  RAIL,
  added,
  alike,
  arrangementOf,
  barOf,
  fitted,
  foldsOf,
  hiding,
  nameOf,
  removed,
  sound,
  spotOf,
  strays,
  treeWith,
  turned,
  visible,
  whereIs,
} from "./arrange.js";
import { busy, moves, prefers, report } from "./data.js";
import { kept } from "./kept.js";
import { writeOn } from "./keys.js";

/** What they are called and look like, and what each is for. */
export const ABOUT = {
  files: { name: "Files", mark: "files", words: "Explorer, Source Control, search, and the open file" },
  summary: { name: "Summary", mark: "file-text", words: "The ticket, the pull request, its comments and errors" },
  chat: { name: "Chat", mark: "terminal", words: "Your AI tool, and the terminals" },
  plan: { name: "Plan", mark: "layers", words: "What is going to be built: steps, files and tables" },
  checks: { name: "Checks", mark: "mods/canopy/flask.svg", words: "Does it work? Types, tests, the code host's checks, and your app" },
};
/** Which ones can be had now. */
export const offered = () => Object.keys(ISLANDS).filter(id => id !== "plan" || prefers("plan_board"));

/** To start from. Yours come after them. */
export const READY = [
  {
    name: "Standard",
    words: "The way it was at first",
    columns: [
      [2, [320, "summary"], [0, "chat"]],
      [3, [0, "files"]],
    ],
  },
  {
    name: "Plan",
    words: "The chat and the plan, side by side",
    columns: [
      [3, [0, "chat"]],
      [2, [0, "plan"]],
    ],
  },
  {
    name: "Build",
    words: "Room for the chat and the files",
    columns: [
      [1, [0, "chat"]],
      [1, [0, "files"]],
    ],
  },
  {
    name: "Review",
    words: "The files first, with the comments beside them",
    columns: [
      [3, [0, "files"]],
      [2, [0, "summary"], [0, "chat"]],
    ],
  },
].map(({ columns, ...rest }) => ({
  ...rest,
  arr: sound({
    columns: columns.map(([weight, ...places]) => ({
      size: { weight },
      places: places.map(([px, id]) => ({ size: px ? { px } : { weight: 1 }, islands: [id] })),
    })),
  }),
}));
/** An arrangement without what isn't there, such as a plan board that is turned off. */
export const possible = arr => sound(arr, offered());
/** The same for one that was kept for a while, with what was hidden in it. Null when it can't be used. */
function usable(arr, may = offered()) {
  const fine = sound(arr, may);
  if (!fine) return null;
  const away = new Set(arr.columns.flatMap(c => c?.places ?? []).flatMap(p => (p?.hidden === true ? p.islands : [])));
  return hiding(fine, p => p.islands.every(id => away.has(id)));
}

/** What was asked for and Herdr doesn't show yet: { n, arr }, or null. */
const coming = tree => {
  const g = kept.going.get();
  return g && !g.failed && nameOf(tree) < g.n && Date.now() - g.at < 3000 ? g : null;
};
/** How the islands lie, or will lie in a moment: who changes something builds on that. Null with another layout. */
export function arrangement() {
  const tree = layout(),
    now = arrangementOf(tree);
  return now && (usable(coming(tree)?.arr, Object.keys(ISLANDS)) ?? now);
}
/** Is none on its way? Then the names in the tree are the ones that Herdr has, too. */
export const settled = () => !coming(layout());
/** Could the last one not be written, a moment ago? Then nothing should go on trying by itself. */
export const stuck = () => Boolean(kept.going.get()?.failed) && Date.now() - kept.going.get().at < 60000;
/** Is the arrangement with this number there? `failed`: it never will be. */
export const arrived = n => nameOf(layout()) >= n;
export const failed = n => kept.going.get()?.n === n && Boolean(kept.going.get().failed);

/** Pixels of the screen in one of the window's own. */
export const zoom = () => settings().zoom || 1;
/** Where the mouse is, in this window's own pixels. */
export const mouseAt = ({ x, y }) => ({ x: x / zoom(), y: y / zoom() });
/** How much room the islands have together in this arrangement: { x, w, h }, or null before the window was measured. The bar takes some of it. */
export function room(arr) {
  const wide = (kept.wide.get() ?? 0) / zoom(),
    high = (kept.high.get() ?? 0) / zoom(),
    bar = barOf(arr);
  return wide > 0 && high > 0 ? { x: GAP + (bar === "left" ? RAIL : 0), w: wide - 2 * GAP - (bar ? RAIL : 0), h: high } : null;
}
/** The same for what a change is worked out with. */
const size = arr => {
  const r = room(arr);
  return [r?.w ?? 1420, r?.h ?? 820];
};
/** Where the islands begin, below the header. */
export const topOf = () => (layout()?.children ?? []).slice(0, 2).reduce((sum, n) => sum + (n.size?.px ?? 0), 0);

/** Writes it. The file is read first and only the places in it change: it may have been changed by somebody else, like an update. */
async function write(arr, n) {
  const file = `${appHome()}/layouts/${shared("layout") ?? "BranchCanopy"}.json`;
  for (let tries = 1; ; tries++) {
    if (kept.going.get()?.n !== n) return; // by now another one is wanted
    try {
      const text = await readTextFile(file),
        tree = JSON.parse(text ?? "null");
      if (!tree || !arrangementOf(tree)) throw Error("The file of the layout isn't the one that BranchCanopy made. Install it again to get that back");
      if (kept.going.get()?.n !== n) return;
      await writeTextFile(file, `${JSON.stringify(treeWith(tree, arr, Math.max(n, nameOf(tree) + 1)), null, 2)}\n`, text);
      return;
    } catch (e) {
      if (tries < 3) continue; // somebody wrote it in between
      if (kept.going.get()?.n !== n) return;
      kept.going.set({ n, failed: true, at: Date.now() });
      report("Couldn't move the islands", e);
      return;
    }
  }
}
/** Puts an arrangement into the layout's file. Something always shows, and it fits. Returns what it will be: { n, arr }, `n` for `arrived`. */
export function keep(arr) {
  const places = arr.columns.flatMap(c => c.places),
    seen = places.some(p => !p.hidden) ? arr : hiding(arr),
    to = fitted(seen, ...size(seen)),
    tree = layout(),
    n = Math.max(nameOf(tree), coming(tree)?.n ?? 0) + 1;
  kept.going.set({ n, arr: to, at: Date.now() });
  write(to, n);
  return { n, arr: to };
}
/** The cards, all over the window, also when that changes its size. For a movement Herdr calls it a window of its own: that doesn't darken what is below. It gets no
 * `key`, because under one Herdr remembers where a window was dragged to, and somebody who is quick with the mouse would drag the whole layer of cards away for good.
 * So the one before is closed here: two quick changes don't lie over each other. The view to arrange in is a dialog, because only to that the keyboard comes back after
 * the command palette or another window, instead of to the chat below. */
function overlay(props) {
  const was = cards();
  if (was?.mode === "edit") return; // it is open already, and shows all of them
  if (was) closeOverlay(was.id);
  const { mode } = props,
    // Somebody who was writing when the cards before these came still is.
    field = mode === "glide" ? null : (was?.field ?? kept.writing.get());
  if (was?.field && !field) writeOn(was.field);
  const id = openOverlay({
    mod: "canopy",
    ...(mode === "edit" ? { kind: "dialog", modal: true } : { kind: "window", at: { x: 0, y: 0 } }),
    frame: "none",
    width: 1,
    height: 1,
    props: { part: "arranger", ...props, field },
  });
  kept.cards.set({ id, mode, field, at: Date.now() });
}
/** The cards that are there now, or null. They say so every second: after a crash nobody would take it back, and Herdr gives the same ids again. */
function cards() {
  const now = kept.cards.get(),
    age = Date.now() - now?.at;
  return typeof now?.id === "string" && age >= 0 && age < 5000 ? now : null;
}
/** The cards say that they are still there, or gone. */
export function stillThere(id, yes = true) {
  const now = kept.cards.get();
  if (now?.id === id) kept.cards.set(yes ? { ...now, at: Date.now() } : null);
}
/** Goes to another arrangement: the islands glide there, as cards, while Herdr moves the real ones behind them. `still`: at once. */
export function rearrange(to, still = false) {
  const now = arrangement();
  if (!now || !to || (busy() && !still)) return;
  const { n, arr } = keep(to);
  if (!still && moves() && room(now)) overlay({ mode: "glide", from: now, to: arr, n });
}
/** Are they the same to look at, with their sizes and what is hidden? */
export const same = (a, b) => {
  const all = arr => JSON.stringify([sound(arr), arr.columns.map(c => c.places.map(p => Boolean(p.hidden)))]);
  return all(a) === all(b);
};
/** The islands that only wait for a wider window. */
export const crowded = () => {
  const all = kept.crowd.get();
  return Array.isArray(all) ? all : [];
};
/** In a narrow window, this one stays and others make room: see `crowd`. */
export const want = id => kept.wanted.set(id);
const STEPS = 20;
/** What Undo goes back to. */
const steps = () => {
  const all = kept.steps.get();
  return Array.isArray(all) ? all.map(arr => usable(arr)).filter(Boolean) : [];
};
/** Keeps how it was, before you change it: `undo` goes back there. */
export function step(was) {
  const waits = crowded(), // what only waits for a wider window isn't hidden by you
    arr = hiding(was, p => p.hidden && !p.islands.some(id => waits.includes(id)));
  kept.steps.set([...steps(), arr].slice(-STEPS));
}
/** Goes to another arrangement because you want it so: that can be undone. */
function change(to, from = arrangement()) {
  if (busy()) return;
  step(from);
  rearrange(to);
}
export const undoable = () => steps().length > 0;
/** Takes the last change back, whatever it was: a move, a size, one that you put away. */
export function undo() {
  const now = arrangement();
  if (!now || busy()) return;
  const left = steps();
  while (left.length && same(left.at(-1), now)) left.pop(); // it came to nothing
  const to = left.pop();
  kept.steps.set(left);
  if (to) rearrange(to);
}
/** One island less. */
export function withoutIsland(arr, id) {
  const spot = spotOf(arr, id, ...size(arr));
  if (spot) kept.spots.set({ ...kept.spots.get(), [id]: spot });
  return removed(arr, id, ...size(arr));
}
/** And one more, where it was before. */
export const withIsland = (arr, id) => added(arr, id, ...size({ ...arr, away: arr.away.filter(i => i !== id) }), kept.spots.get()?.[id]);
/** `from`: the arrangement to take them out of, if not the one that shows. */
export function putAway(ids, from = arrangement()) {
  if (!from) return;
  const to = ids.reduce(withoutIsland, from);
  if (!alike(to, from)) change(to, from);
}
/** Shows an island, wherever it is: put away, behind another one, or hidden by the focus. `instead`: one that is hidden for it, if it has a place of its own. */
export function bring(id, instead = null) {
  const now = arrangement();
  if (!now || visible(now, id)) return;
  kept.wanted.set(id);
  const there = whereIs(now, id),
    to = there ? hiding(now, p => p.hidden) : withIsland(now, id),
    { p } = whereIs(to, id),
    other = instead && whereIs(to, instead)?.p;
  Object.assign(p, { hidden: false, shown: id });
  if (other?.islands.length === 1) other.hidden = true;
  if (there) rearrange(to);
  else change(to);
}
const NARROW = 1300; // a window without room for the files, the chat and one more
/** Shows one that isn't always there, or puts it away. In a narrow window the files make room for it. */
export function show(id, on = foldsOf(layout())[id]) {
  if (on !== foldsOf(layout())[id]) return; // it is like that already
  if (!on) return putAway([id]);
  const wide = (kept.wide.get() ?? 0) / (settings().zoom || 1);
  bring(id, wide && wide < NARROW ? "files" : null);
}
/** Hides places for a while, and shows others: `keeps` says for each whether it is there. */
export function fold(keeps, still = false) {
  const now = arrangement(),
    changes = now?.columns.some(c => c.places.some(p => Boolean(p.hidden) === Boolean(keeps(p))));
  if (changes)
    rearrange(
      hiding(now, p => !keeps(p)),
      still,
    );
}
/** An older version hid the islands themselves. Herdr remembers that, and their places would stay empty. */
export function mend() {
  for (const id of strays(layout())) run("layout.show", { id });
}
/** The two at a line, the other way around. */
export function turn(line) {
  const now = arrangement();
  if (now) change(turned(now, line));
}
/** An island is dragged by its top: from here on the cards show where it would go. `grab`: where the mouse took it, in the window, and `to`: where it is by now. */
export function startDrag(id, grab, to = grab) {
  const now = arrangement();
  if (!now || busy() || !room(now)) return;
  overlay({ mode: "drag", id, at: Date.now(), grab: mouseAt(grab), hand: mouseAt(to) });
}
/** The view to arrange all of them in. */
export function openArranger() {
  const now = arrangement();
  if (now && !busy() && room(now)) overlay({ mode: "edit" });
}

const MOST = 30;
/** Yours: [{ name, arr }]. */
export const saved = () => {
  const all = kept.layouts.get();
  return (Array.isArray(all) ? all : []).filter(s => typeof s?.name === "string" && sound(s.arr));
};
export const layouts = () => [...READY, ...saved()];
/** A name as it can be shown: in one line, without what you can't see, and not too long. */
export const named = text =>
  [
    ...String(text)
      .replace(/[\p{C}\p{Zl}\p{Zp}\s]+/gu, " ")
      .trim(),
  ]
    .slice(0, 40)
    .join("")
    .trim();
/** One that none of `taken` is called: "Mine", "Mine 2". */
export function unused(name, taken) {
  for (let i = 1; ; i++) {
    const one = i > 1 ? `${name} ${i}` : name;
    if (!taken.includes(one)) return one;
  }
}
/** Keeps an arrangement under a name. None that you have is written over. */
export function save(name, arr) {
  const one = { name: named(name), arr: sound(arr) },
    all = saved();
  if (!one.name || !one.arr) return false;
  if (all.length >= MOST) {
    notify({ title: "The layout wasn't saved", body: `You have ${MOST} of them. Forget one first`, level: "warning" });
    return false;
  }
  one.name = unused(one.name, layouts().map(s => s.name)); // prettier-ignore
  kept.layouts.set([...all, one]);
  chose(one.name);
  return true;
}
export const forget = name => kept.layouts.set(saved().filter(s => s.name !== name));
/** Puts one back that was just forgotten, where it was. */
export const remember = (one, at) => kept.layouts.set(saved().toSpliced(at, 0, one));
/** The one of them that shows: the one that you chose last, if two look the same. */
export const showing = (all, now) => {
  const last = all.findIndex(s => s.name === kept.chosen.get() && alike(s.arr, now));
  return last >= 0 ? last : all.findIndex(s => alike(s.arr, now));
};
export const chose = name => kept.chosen.set(name);
/** The next one of them after the one that shows, for a key. */
export function nextLayout() {
  const now = arrangement(),
    all = layouts().flatMap(s => (possible(s.arr) ? [{ name: s.name, arr: possible(s.arr) }] : []));
  if (!now) return;
  const { name, arr } = all[(showing(all, now) + 1) % all.length];
  chose(name);
  change(arr);
}
