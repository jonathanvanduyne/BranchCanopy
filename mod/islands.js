// The islands: what each is called, and everything that moves them. arrange.js works out how they lie, arranger.js draws the way there, and here it gets into the
// layout's file, which Herdr reads again by itself: its command for this, layout.set, takes nothing from a script that is as deep as this tree.
// What is in the islands goes on in the meantime: the chat, the terminals and the open file never start again.
import { appHome, layout, notify, openOverlay, readTextFile, run, settings, shared, writeTextFile } from "herdr";
import {
  GAP,
  ISLANDS,
  RAIL,
  added,
  alike,
  arrangementOf,
  barOf,
  fitted,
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

/** What they are called and look like, and what each is for. */
export const ABOUT = {
  files: { name: "Files", mark: "files", words: "Explorer, Source Control, search, and the open file" },
  summary: { name: "Summary", mark: "file-text", words: "The ticket, the pull request, its comments and errors" },
  chat: { name: "Chat", mark: "terminal", words: "Your AI tool, and the terminals" },
  plan: { name: "Plan", mark: "layers", words: "What is going to be built: steps, files and tables" },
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

/** What was asked for and Herdr doesn't show yet: { n, arr }, or null. */
const coming = tree => {
  const g = kept.going.get();
  return g && !g.failed && nameOf(tree) < g.n && Date.now() - g.at < 3000 ? g : null;
};
/** How the islands lie, or will lie in a moment: who changes something builds on that. Null with another layout. */
export function arrangement() {
  const tree = layout(),
    now = arrangementOf(tree);
  return now && (coming(tree)?.arr ?? now);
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
/** The cards, all over the window. Herdr calls that a window of its own: it doesn't darken what is below, as a dialog would, and leaves the keyboard where it is unless
 * the cards take it. One with the same key takes the place of the one before: two quick changes don't lie over each other. */
const overlay = props =>
  openOverlay({
    mod: "canopy",
    kind: "window",
    key: "canopy-cards",
    frame: "none",
    at: { x: 0, y: 0 },
    width: Math.round(kept.wide.get() / zoom()),
    height: Math.round(room(arrangement()).h + topOf() + GAP),
    props: { part: "arranger", ...props },
  });
/** Goes to another arrangement: the islands glide there, as cards, while Herdr moves the real ones behind them. `still`: at once. */
export function rearrange(to, still = false) {
  const now = arrangement();
  if (!now || !to || (busy() && !still)) return;
  const { n, arr } = keep(to);
  if (!still && moves() && room(now)) overlay({ mode: "glide", from: now, to: arr, n });
}
const STEPS = 20;
/** Keeps how it was, before you change it: `undo` goes back there. */
export const step = (was = arrangement()) => was && kept.steps.set([...(kept.steps.get() ?? []), was].slice(-STEPS));
export const undoable = () => Boolean(kept.steps.get()?.length);
/** Takes the last change back, whatever it was: a move, a size, one that you put away. */
export function undo() {
  const steps = kept.steps.get() ?? [];
  if (!steps.length || busy()) return;
  kept.steps.set(steps.slice(0, -1));
  rearrange(steps.at(-1));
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
  if (alike(to, from)) return;
  step(from);
  rearrange(to);
}
/** Shows an island, wherever it is: put away, behind another one, or hidden by the focus. `instead`: one that is hidden for it, if it has a place of its own. */
export function bring(id, instead = null) {
  const now = arrangement();
  if (!now || visible(now, id)) return;
  kept.wanted.set(id);
  if (!whereIs(now, id)) step(now);
  const to = whereIs(now, id) ? hiding(now, p => p.hidden) : withIsland(now, id),
    { p } = whereIs(to, id),
    other = instead && whereIs(to, instead)?.p;
  Object.assign(p, { hidden: false, shown: id });
  if (other?.islands.length === 1) other.hidden = true;
  rearrange(to);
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
  if (!now) return;
  step(now);
  rearrange(turned(now, line));
}
/** An island is dragged by its top: from here on the cards show where it would go. `grab`: where the mouse is, in the window. */
export function startDrag(id, grab) {
  const now = arrangement();
  if (!now || busy() || !room(now)) return;
  overlay({ mode: "drag", id, at: Date.now(), grab: { x: grab.x / zoom(), y: grab.y / zoom() } });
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
  kept.chosen.set(name);
  step(now);
  rearrange(arr);
}
