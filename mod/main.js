// BranchCanopy: one mod, drawn in several places of layouts/BranchCanopy.json by its `part` prop.
import { View } from "gpui-kit";
import { props } from "herdr";
import { News } from "./about.js";
import { Again } from "./again.js";
import { Allow } from "./allow.js";
import { Board } from "./board.js";
import { Chat } from "./chat.js";
import { Checks } from "./checks-view.js";
import { wear } from "./colors.js";
import { busy, showProgress } from "./data.js";
import { drawing, kept } from "./kept.js";
import { dress } from "./palette.js";
import { theme } from "./theme.js";
import { Edge } from "./edge.js";
import { Explorer } from "./explorer.js";
import { Arranger } from "./arranger.js";
import { Rail } from "./focus.js";
import { Tabs } from "./grip.js";
import { Idle } from "./idle.js";
import { Menu } from "./menu.js";
import { New } from "./new.js";
import { Notes } from "./notes.js";
import { Progress } from "./jobs.js";
import { More } from "./more.js";
import { Past } from "./past.js";
import { Pull } from "./pr.js";
import { Remove } from "./remove.js";
import { Reviews } from "./reviews.js";
import { Setup } from "./setup.js";
import { Skills } from "./skills.js";
import { Stack } from "./stack.js";
import { Tests } from "./tests.js";
import { Status } from "./status.js";
import { Stuck } from "./stuck-view.js";
import { Strip } from "./strip.js";
import { Viewer } from "./viewer.js";

const PARTS = {
  strip: Strip,
  status: Status,
  chat: Chat,
  idle: Idle,
  explorer: Explorer,
  viewer: Viewer,
  new: New,
  menu: Menu,
  remove: Remove,
  progress: Progress,
  edge: Edge,
  rail: Rail,
  tabs: Tabs,
  arranger: Arranger,
  board: Board,
  checks: Checks,
  pr: Pull,
  stack: Stack,
  tests: Tests,
  again: Again,
  more: More,
  past: Past,
  skills: Skills,
  notes: Notes,
  reviews: Reviews,
  stuck: Stuck,
  setup: Setup,
  news: News,
  allow: Allow,
};

export default class BranchCanopy extends View {
  init(_p, cx) {
    // Plain objects, not nested views: a redraw of this copy (shared data, theme) redraws its part.
    this.part = new (PARTS[props()?.part] ?? Strip)();
    this.part.init?.(null, cx);
  }
  /** Herdr calls this when it goes. Escape closes every dialog there, also one that shows what the locked window waits for: then that is shown again. */
  async close() {
    if (["new", "remove", "progress"].includes(props()?.part) && busy()) showProgress();
  }
  render(cx) {
    return drawing(() => {
      wear(kept.config.get());
      dress(theme());
      return this.part.render(cx);
    });
  }
}
