// What Herdr does with the layout, for the tests that move islands.
import { readFileSync } from "node:fs";
import { state } from "../design/draw.mjs";

export const own = () => JSON.parse(readFileSync(new URL("../layout.json", import.meta.url), "utf8"));
export const find = (node, id) => (node.id === id ? node : (node.children ?? []).map(c => find(c, id)).find(Boolean));
const FILE = "/app/layouts/BranchCanopy.json";
/** Does what was asked of it: shows, hides and sizes nodes, and reads the file of the layout again. */
export async function herdr() {
  await new Promise(done => setTimeout(done));
  for (const [command, { id, stack, child, ...size }] of state.ran.splice(0)) {
    if (command === "layout.resize") find(state.layout, id).size = size;
    else if (command === "layout.select") find(state.layout, stack).active = child;
    else if (/^layout\.(hide|show)$/.test(command)) find(state.layout, id).hidden = command === "layout.hide";
  }
  if (state.files?.[FILE]) state.layout = JSON.parse(state.files[FILE]);
  delete state.files?.[FILE];
}
/** The islands in short: columns by " | ", places by " / ", those that share one by "+", and what is hidden in brackets. */
export const lies = arr =>
  arr.columns
    .map(c =>
      c.places
        .map(p => p.islands.map(i => (p.islands.length > 1 && p.shown === i ? `${i}*` : i)).join("+"))
        .map((words, i) => (c.hidden || c.places[i].hidden ? `(${words})` : words))
        .join(" / "),
    )
    .join(" | ");
