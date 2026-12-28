// BranchCanopy: one mod, drawn in several places of layouts/canopy.json by its `part` prop.
import { View } from "gpui-kit";
import { props } from "herdr";
import { Chat } from "./chat.js";
import { Edge } from "./edge.js";
import { Explorer } from "./explorer.js";
import { New } from "./new.js";
import { Progress } from "./jobs.js";
import { Pull } from "./pr.js";
import { Remove } from "./remove.js";
import { Reviews } from "./reviews.js";
import { Setup } from "./setup.js";
import { Stack } from "./stack.js";
import { Status } from "./status.js";
import { Strip } from "./strip.js";
import { Viewer } from "./viewer.js";

const PARTS = { strip: Strip, status: Status, chat: Chat, explorer: Explorer, viewer: Viewer, new: New, remove: Remove, progress: Progress, edge: Edge, pr: Pull, stack: Stack, reviews: Reviews, setup: Setup };

export default class BranchCanopy extends View {
  init(_p, cx) {
    // Plain objects, not nested views: a redraw of this copy (shared data, theme) redraws its part.
    this.part = new (PARTS[props()?.part] ?? Strip)();
    this.part.init?.(null, cx);
  }
  render(cx) { return this.part.render(cx); }
}
