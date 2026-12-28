// Every window has its outline in the selected worktree's color. The others draw their own; around the terminal, which Herdr
// draws, these thin blocks do.
import { div } from "gpui-kit";
import { props, theme } from "herdr";
import { frameColor } from "./data.js";

const LINE = 2;

export class Edge {
  render() {
    const side = props()?.side, root = div().relative().size_full().overflow_hidden(), color = frameColor(theme());
    if (side === "chat-left") return root.child(div().absolute().left(0).top(0).bottom(0).w(LINE).bg(color));
    if (side === "chat-right") return root.child(div().absolute().right(0).top(0).bottom(0).w(LINE).bg(color));
    if (side === "chat-foot") return root.child(div().absolute().left(0).right(0).bottom(0).h(60).rounded(10).border_2().border_color(color));
    return root;
  }
}
