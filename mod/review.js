// Which files of a branch you have read, for a review. A tick belongs to what a file was when you read it: once its commits change it again, it is unread.
import { h_flex } from "gpui-base";
import { icon, press, worktrees } from "./data.js";
import { kept } from "./kept.js";
import { mapOf, rowsOf, viewNow, workedOut } from "./maps.js";
import { treeRows } from "./parse.js";
import { ICON, ROUND } from "./sizes.js";
import { tick } from "./toggle.js";

const ticked = root => kept.read.get()?.[root] ?? {};
/** `f`: one of the files that `kept.git` has of the whole branch. */
export const isRead = (root, f) => Boolean(f?.blob) && ticked(root)[f.path] === f.blob;
export const readIn = (root, files) => files.filter(f => isRead(root, f)).length;
/** Ticks a file off, or takes the tick away. Ticks that count for nothing anymore go too. */
export function setRead(root, f, on) {
  const git = kept.git.get(),
    now = new Map((git?.root === root ? git.all : []).map(x => [x.path, x.blob])),
    there = new Set(worktrees().map(w => w.path)),
    { [root]: mine = {}, ...others } = kept.read.get() ?? {},
    still = Object.entries(mine).filter(([path, blob]) => path !== f.path && now.get(path) === blob);
  kept.read.set({
    ...Object.fromEntries(Object.entries(others).filter(([path]) => !there.size || there.has(path))),
    [root]: Object.fromEntries(on ? [...still, [f.path, f.blob]] : still),
  });
}

/** The branch's files in the order in which Source Control shows them. */
export function inOrder(root, all) {
  const view = viewNow(),
    read = view === "files" ? null : mapOf(root);
  if (!read) return view === "files" && kept.tree.get() === true ? treeRows(all).flatMap(r => (r.file ? [r.file] : [])) : all;
  const { map, starts, tests, alone, order, rest } = workedOut(read),
    at = new Map();
  for (const f of view === "order" ? [...order, ...rest] : [...rowsOf(map, starts).map(r => r.file), ...tests, ...alone])
    if (!at.has(f.path)) at.set(f.path, at.size);
  const place = f => at.get(f.path) ?? at.size;
  return [...all].sort((a, b) => place(a) - place(b));
}
/** The next one to read after this one, or from the top again what you left out. Null when there is none. */
export function nextUnread(root, all, path) {
  const order = inOrder(root, all),
    at = order.findIndex(f => f.path === path);
  return [...order.slice(at + 1), ...order.slice(0, Math.max(0, at))].find(f => !isRead(root, f)) ?? null;
}

/** The end of a file's row: a check once it is read, and under the mouse (`over`) the box to tick it with. Empty boxes in every row would be louder than the names. */
export function readTick(id, root, f, over, t) {
  const on = isRead(root, f);
  return press(
    h_flex()
      .id(`read-${id}`)
      .flex_none()
      .w(22)
      .h(22)
      .items_center()
      .justify_center()
      .rounded(ROUND.chip)
      .tooltip(on ? "You have read it. Click to take the tick away" : "Tick it off as read. The tick goes away when the file changes again"),
    (_e, cx) => {
      cx.stop_propagation();
      setRead(root, f, !on);
      cx.notify();
    },
  ).children(over ? [tick(on, t.positive, t)] : on ? [icon("check", ICON.small, t.positive)] : []);
}
