// What the chat's place shows while no worktree is open: the way to one. Herdr would tell there how to make a space, which is a terminal in your home folder.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { button } from "./button.js";
import { agentName, isHome, repositories, newWorktree, openSetup, worktrees } from "./data.js";
import { SPACE, TEXT } from "./sizes.js";
import { theme } from "./theme.js";

export class Idle {
  render() {
    const t = theme(),
      some = repositories().length > 0,
      all = worktrees(),
      open = all.some(w => !isHome(w));
    const about = !some
      ? "Every branch gets a chat of its own. It starts with your repositories."
      : open
        ? "Click a card at the top to go to its chat, or make another worktree."
        : "Every worktree gets a chat of its own, and it begins with a plan.";
    return v_flex()
      .id("canopy-idle")
      .size_full()
      .items_center()
      .justify_center()
      .p(SPACE.page)
      .gap(SPACE.normal)
      .bg(t.background)
      .text_center()
      .child(div().text_size(TEXT.title).font_semibold().text_color(t.foreground).child(`${agentName()} works here`))
      .child(div().max_w(320).text_size(TEXT.control).line_height("18px").text_color(t.muted).child(about))
      .child(
        h_flex()
          .pt(SPACE.normal)
          .child(
            some
              ? button("idle-new", "New Worktree", "quiet", t, () => newWorktree(all[0]?.repo), { mark: "plus" })
              : button("idle-repos", "Add repositories", "quiet", t, () => openSetup("repos")),
          ),
      );
  }
}
