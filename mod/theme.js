// The theme's colors, by what they mean. Herdr's own names for them are those of its chats (`done`, `blocked`, `working`); BranchCanopy's code says
// `t.positive`, `t.negative`, `t.warning`, `t.info` and `t.neutral`.
import { theme as herdrs } from "herdr";
import { ROLES } from "./colors.js";
import { legible } from "./palette.js";

/** Herdr's theme(), which answers to the roles too, and to `outline`: around what you type in or switch, where the edge has to be seen. `input` is for edges
 * that only divide. */
export const theme = () =>
  new Proxy(herdrs(), { get: (colors, name) => (name === "outline" ? legible(colors.input, colors, null, { least: 3 }) : colors[ROLES[name] ?? name]) });
