// What Herdr does with the layout, for the tests that move islands.
import { readFileSync } from "node:fs";
import { state } from "../design/draw.mjs";
import { ISLANDS } from "../mod/arrange.js";

const FILE = "/app/layouts/BranchCanopy.json";
const nodes = node => [node, ...(node.children ?? []).flatMap(nodes)],
  byId = tree => new Map(nodes(tree).map(n => [n.id, n]));
let loaded = "{}",
  clicks = new Map();

export const own = () => JSON.parse(readFileSync(new URL("../layout.json", import.meta.url), "utf8"));
export const find = (node, id) => byId(node).get(id);
/** Opens the window with this layout. `hidden`: what Herdr still knows to hide, from before. */
export function begin(layout = own(), hidden = []) {
  loaded = JSON.stringify(layout);
  state.files = { [FILE]: loaded };
  state.ran = [];
  state.asked = []; // all that was asked of Herdr since
  state.overlays = [];
  clicks = new Map(hidden.map(id => [id, { hidden: true }]));
  show();
}
/** Is the layout's file still as it was when Herdr last read it? */
export const untouched = () => state.files[FILE] === loaded;
/** Herdr shows the file, and over it what was clicked. */
function show() {
  const tree = JSON.parse(loaded);
  for (const [id, node] of byId(tree)) {
    Object.assign(node, clicks.get(id));
    if (!node.hidden) delete node.hidden;
  }
  state.layout = tree;
}
/** Does what was asked of it: shows, hides and sizes nodes, and reads the file of the layout again. It keeps what was clicked by the name of the node, until the
 * same thing of it changes in the file. */
export async function herdr() {
  await new Promise(done => setTimeout(done));
  const click = (id, what) => clicks.set(id, { ...clicks.get(id), ...what });
  const ran = state.ran.splice(0);
  state.asked.push(...ran);
  for (const [command, { id, stack, child, ...size }] of ran) {
    if (!command.startsWith("layout.")) continue;
    if (!find(JSON.parse(loaded), id ?? stack)) throw Error(`There is no ${id ?? stack} for ${command}`);
    if (command === "layout.resize") click(id, { size });
    else if (command === "layout.select") click(stack, { active: child });
    else if (/^layout\.(hide|show)$/.test(command)) click(id, { hidden: command === "layout.hide" });
  }
  if (!untouched()) {
    const [was, is] = [loaded, state.files[FILE]].map(text => byId(JSON.parse(text)));
    for (const [id, mine] of clicks) {
      if (!is.has(id)) clicks.delete(id);
      for (const what of Object.keys(mine)) if (JSON.stringify(was.get(id)?.[what]) !== JSON.stringify(is.get(id)?.[what])) delete mine[what];
    }
    loaded = state.files[FILE];
  }
  show();
}
/** The islands in short: columns by " | ", places by " / ", those that share one by "+" with a * at the one in front, and what is hidden in brackets. */
export const lies = arr =>
  arr.columns
    .map(c =>
      c.places
        .map(p => [p, p.islands.map(i => (p.islands.length > 1 && p.shown === i ? `${i}*` : i)).join("+")])
        .map(([p, words]) => (p.hidden ? `(${words})` : words))
        .join(" / "),
    )
    .join(" | ");
/** On which side the bar is, or null without one. */
export const railOf = tree => {
  const row = find(tree, "islands").children,
    at = row.findIndex(n => n.id.startsWith("rail-"));
  return at < 0 ? null : at ? "right" : "left";
};
/** An arrangement as `lies` writes it: "chat | files*+summary / plan". */
export const from = text => {
  const columns = text.split(" | ").map(c => ({
    size: { weight: 1 },
    places: c.split(" / ").map(p => {
      const islands = p.replace(/[()*]/g, "").split("+");
      return { size: { weight: 1 }, hidden: p.startsWith("("), islands, shown: /(\w+)\*/.exec(p)?.[1] ?? islands[0] };
    }),
  }));
  const there = columns.flatMap(c => c.places.flatMap(p => p.islands));
  return { columns, away: Object.keys(ISLANDS).filter(id => !there.includes(id)) };
};
