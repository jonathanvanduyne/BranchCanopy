// Every window has its outline in the selected worktree's color. The others draw their own; around the terminal, which Herdr
// draws, these thin blocks do.
import { div } from "gpui-kit";
import { props } from "herdr";
import { frameColor } from "./data.js";
import { kept } from "./kept.js";
import { Drag, Seam, corner, cornerNow, remember } from "./seam.js";
import { ROUND } from "./sizes.js";
import { theme } from "./theme.js";

const LINE = 2;

export class Edge {
  init() {
    if (["columns", "rows"].includes(props()?.side)) this.seam = new Seam(props().side);
  }
  render() {
    if (this.seam) return this.seam.render();
    const t = theme(),
      side = props()?.side,
      root = div().relative().size_full().overflow_hidden(),
      color = frameColor(t);
    if (side === "chat-left") return root.child(div().absolute().left(0).top(0).bottom(0).w(LINE).bg(color));
    if (side === "chat-right") return root.child(div().absolute().right(0).top(0).bottom(0).w(LINE).bg(color));
    if (side === "chat-foot") {
      const at = cornerNow(),
        foot = root.child(div().absolute().left(0).right(0).bottom(0).h(60).rounded(ROUND.card).border_2().border_color(color));
      return at.top || at.none ? foot : foot.child(corner((this.drag ??= new Drag(["columns", "rows"])), at, t)); // the chat lies above the summary: the corner between the islands is down here
    }
    if (side === "wide") return root.id("canopy-wide").on_size_change(size => remember(kept.wide, size.width));
    return root;
  }
}
