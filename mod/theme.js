// The theme's colors, by what they mean. Herdr's own names for them are those of its chats (`done`, `blocked`, `working`); BranchCanopy's code says `t.positive`, `t.negative`, `t.warning`, `t.info` and `t.neutral`.
import { theme as herdrs } from "herdr";
import { ROLES } from "./colors.js";

/** Herdr's theme(), which answers to the roles too. */
export const theme = () => new Proxy(herdrs(), { get: (colors, name) => colors[ROLES[name] ?? name] });
