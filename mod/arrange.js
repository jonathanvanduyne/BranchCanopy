// How the islands lie, and how big they are: the summary and the chat in one column, the files in the other. All of it works on the tree of layout.json, and
// changes nothing by itself: seam.js does.
// Without imports, so that Node can test it. install.py puts the same order and sizes back after an update.

const find = (node, id) => (node.id === id ? node : (node.children ?? []).reduce((found, child) => found ?? find(child, id), null));
const inside = (tree, id) => find(tree, id)?.children?.map(c => c.id) ?? [];

/** { swapped: the files are on the left, flipped: the chat is above the summary }. */
export function orderOf(tree) {
  const columns = inside(tree, "islands"),
    rows = inside(tree, "left"),
    before = (list, a, b) => list.includes(a) && list.indexOf(a) < list.indexOf(b);
  return { swapped: before(columns, "right-side", "left-side"), flipped: before(rows, "chat-column", "updates-island") };
}

const REVERSED = { columns: ["islands", "left-side", "right-side"], rows: ["left"] };
/** The tree with the columns, or the rows of the left one, the other way around. The margins at the edge of the window stay outside. */
export function turned(tree, which) {
  const copy = JSON.parse(JSON.stringify(tree));
  for (const id of REVERSED[which]) find(copy, id)?.children?.reverse();
  for (const [how, id] of folding(copy, foldsOf(copy))) find(copy, id).hidden = how === "hide"; // the bar goes along to the other side
  return copy;
}

/** The plan board, right of the islands (board.js): is it there? */
export function boardOf(tree) {
  const board = find(tree, "board");
  return Boolean(board) && !board.hidden;
}
/** Which islands are put away, for the bar at the edge of the window (focus.js): { files, summary }. */
export const foldsOf = tree => ({ files: Boolean(find(tree, "right-side")?.hidden), summary: Boolean(find(tree, "updates-island")?.hidden) });
/** On which side of the window the bar is: where the files are, or null while everything shows. */
export function railOf(tree) {
  const now = foldsOf(tree);
  return now.files || now.summary ? (orderOf(tree).swapped ? "left" : "right") : null;
}
/** What to do to get there: [["hide" or "show", id]], only for what isn't so yet. The lines between the islands go with them. */
export function folding(tree, { files, summary }) {
  const side = files || summary ? (orderOf(tree).swapped ? "left" : "right") : null;
  return [
    ["right-side", files],
    ["seam-columns", files],
    ["updates-island", summary],
    ["seam-rows", summary],
    ["rail-left", side === "left"],
    ["rail-right", side === "right"],
  ].flatMap(([id, away], i) => {
    const node = find(tree, id),
      hide = i < 4 ? away : !away; // the bar is there when they aren't
    return node && Boolean(node.hidden) !== hide ? [[hide ? "hide" : "show", id]] : [];
  });
}

const weight = node => node.size?.weight ?? 1,
  clamp = (n, low, high) => Math.max(low, Math.min(n, Math.max(low, high)));
/** The sizes at the start of a drag. `wide` and `high`: the room the two columns, and the two rows, have together with the line between them. */
export function measured(tree, wide, high) {
  const [chat, files, summary, talk, across, down] = ["left-side", "right-side", "updates-island", "chat-column", "seam-columns", "seam-rows"].map(id =>
    find(tree, id),
  );
  if (!chat || !files || !summary || !talk || !(wide > 0 && high > 0)) return null; // not this layout, or not measured yet
  const px = id => {
    const node = find(tree, id);
    return node && !node.hidden ? (node.size?.px ?? 0) : 0;
  };
  const room = { wide: wide - (across?.size?.px ?? 0) - px("rail-left") - px("rail-right") - px("board"), high: high - (down?.size?.px ?? 0) },
    share = weight(chat) + weight(files);
  const limit = { wide: [chat.min ?? 0, room.wide - (files.min ?? 0)], high: [talk.min ?? 0, room.high - (summary.min ?? 0)] };
  return {
    room,
    limit,
    share,
    wide: clamp((room.wide * weight(chat)) / share, ...limit.wide),
    high: clamp(room.high - (summary.size?.px ?? 0), ...limit.high),
    ...orderOf(tree),
  };
}
/** The island that a drag has made less than half as wide or as high as it can be used: "files", "summary" or null. Then you want it out of the way. */
export function squeezed(from, x, y, axes) {
  const wide = from.wide + (from.swapped ? -x : x),
    high = from.high + (from.flipped ? y : -y);
  if (axes.includes("columns") && from.room.wide - wide < (from.room.wide - from.limit.wide[1]) / 2) return "files";
  if (axes.includes("rows") && from.room.high - high < (from.room.high - from.limit.high[1]) / 2) return "summary";
  return null;
}
/** What to give layout.resize when the mouse is `x` and `y` further: [{ id, weight or px }]. `axes`: "columns", "rows", or both of them, from the chat's
 * corner. Nobody gets smaller than their smallest size. */
export function dragged(from, x, y, axes) {
  const out = [];
  if (axes.includes("columns")) {
    const chat = clamp(from.wide + (from.swapped ? -x : x), ...from.limit.wide),
      part = Math.round(((from.share * chat) / from.room.wide) * 10000) / 10000;
    out.push({ id: "left-side", weight: part }, { id: "right-side", weight: Math.round((from.share - part) * 10000) / 10000 });
  }
  if (axes.includes("rows"))
    out.push({ id: "updates-island", px: Math.round(from.room.high - clamp(from.high + (from.flipped ? y : -y), ...from.limit.high)) });
  return out;
}
