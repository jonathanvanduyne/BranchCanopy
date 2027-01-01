// The islands: what each is called, and everything that moves them. arrange.js works out how they lie, arranger.js draws the way there, and here it gets into the
// layout's file, which Herdr reads again by itself: its command for this, layout.set, takes nothing from a script that is as deep as this tree.
// What is in the islands goes on in the meantime: the chat, the terminals and the open file never start again.
import { appHome, layout, openOverlay, readTextFile, run, settings, shared, writeTextFile } from "herdr";
import {
  GAP,
  ISLANDS,
  RAIL,
  added,
  alike,
  arrangementOf,
  barOf,
  folding,
  nameOf,
  removed,
  sound,
  spotOf,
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
export const START = READY[0].arr;

export const arrangement = () => arrangementOf(layout());
const zoom = () => settings().zoom || 1;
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

/** Puts an arrangement into the layout's file. */
export async function keep(arr) {
  const file = `${appHome()}/layouts/${shared("layout") ?? "BranchCanopy"}.json`;
  try {
    await writeTextFile(file, `${JSON.stringify(treeWith(layout(), arr), null, 2)}\n`, await readTextFile(file));
    return true;
  } catch (e) {
    report("Couldn't move the islands", e);
    return false;
  }
}
const overlay = (kind, props) => {
  const r = room(arrangement());
  openOverlay({
    mod: "canopy",
    kind,
    frame: "none",
    ...(kind === "window"
      ? { at: { x: 0, y: 0 }, width: Math.round(r.w + 2 * GAP + RAIL + 2), height: Math.round(r.h + topOf() + 2 * GAP) }
      : { width: 1, height: 1 }),
    props: { part: "arranger", ...props },
  });
};
/** Goes to another arrangement: the islands glide there, as cards, while Herdr moves the real ones behind them. */
export function rearrange(to) {
  const now = arrangement();
  if (!now || !to || busy()) return;
  if (moves() && room(now)) overlay("window", { mode: "glide", to, name: nameOf(layout()) });
  return keep(to);
}
const remember = (arr, id) => {
  const spot = spotOf(arr, id, ...size(arr));
  if (spot) kept.spots.set({ ...kept.spots.get(), [id]: spot });
};
/** One island less. */
export function withoutIsland(arr, id) {
  remember(arr, id);
  return removed(arr, id, ...size(arr));
}
/** And one more, where it was before. */
export const withIsland = (arr, id) => added(arr, id, ...size({ ...arr, away: arr.away.filter(i => i !== id) }), kept.spots.get()?.[id] ?? null);
export function putAway(...ids) {
  const now = arrangement();
  if (!now) return;
  const to = ids.reduce(withoutIsland, now);
  if (!alike(to, now)) rearrange(to);
}
/** Shows an island, wherever it is: put away, behind another one, or hidden by the focus. `instead`: one that is hidden for it, if it has a place of its own. */
export function bring(id, instead = null) {
  const now = arrangement(),
    at = now && whereIs(now, id);
  if (!now || visible(now, id)) return;
  if (!at) {
    const to = withIsland(now, id),
      other = instead && whereIs(to, instead)?.p;
    if (other?.islands.length === 1) other.hidden = true;
    return void rearrange(to);
  }
  if (at.p.shown !== id) run("layout.select", { stack: at.p.id.replace("place", "stack"), child: ISLANDS[id].node });
  if (at.c.hidden || at.p.hidden) fold((p, c) => p.id === at.p.id || (!p.hidden && !c.hidden));
}
/** Hides places for a while, and shows others: `keeps` says for each whether it is there. `still`: at once, without the cards. */
export function fold(keeps, still = false) {
  const tree = layout(),
    now = arrangementOf(tree);
  if (!now) return;
  const there = new Map(now.columns.flatMap(c => c.places.map(p => [p.id, keeps(p, c)]))),
    todo = folding(tree, p => there.get(p.id));
  if (!todo.length) return;
  if (!still && moves() && room(now) && !busy()) {
    const columns = now.columns.map(c => ({ ...c, hidden: false, places: c.places.map(p => ({ ...p, hidden: !there.get(p.id) })) }));
    overlay("window", { mode: "glide", to: { ...now, columns } });
  }
  for (const [command, id] of todo) run(`layout.${command}`, { id });
}
/** The two at a line, the other way around. */
export function turn(line) {
  const now = arrangement();
  if (now) return rearrange(turned(now, line));
}
/** An island is dragged by its top: from here on the cards show where it would go. `grab`: where the mouse is, in the window. */
export function startDrag(id, grab) {
  const now = arrangement();
  if (!now || busy() || !room(now)) return;
  overlay("dialog", { mode: "drag", id, grab: { x: grab.x / zoom(), y: grab.y / zoom() } });
}
/** The view to arrange all of them in. */
export function openArranger() {
  const now = arrangement();
  if (now && !busy() && room(now)) overlay("dialog", { mode: "edit" });
}

/** The saved arrangements, and what is done with them. */
export const saved = () => kept.layouts.get() ?? [];
export function save(name, arr) {
  const one = { name: name.trim().slice(0, 40), arr: sound(arr) };
  if (one.name && one.arr) kept.layouts.set([...saved().filter(s => s.name !== one.name), one].slice(-20));
}
export const forget = name => kept.layouts.set(saved().filter(s => s.name !== name));
/** The next one of them after the one that shows, for a key. */
export function nextLayout() {
  const all = [...READY, ...saved()],
    now = arrangement(),
    at = now ? all.findIndex(s => alike(s.arr, now)) : -1;
  if (now) rearrange(all[(at + 1) % all.length].arr);
}
