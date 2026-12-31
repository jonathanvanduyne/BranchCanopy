// Focus: the chat gets the window, and the other islands are put away. What they would tell you stays in sight, in a thin bar at the edge of the window, and a
// click there brings one back. Herdr hides them, so they go on reading in the meantime, and the chat and its terminals never start again.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { layout, props, run } from "herdr";
import { foldsOf, folding, railOf } from "./arrange.js";
import { showBoard } from "./board.js";
import { badge } from "./chip.js";
import { INK } from "./colors.js";
import { current, icon, isHome, openOn, prefers, press, prOf, showUpdates } from "./data.js";
import { kept } from "./kept.js";
import { HEIGHT, ICON, ROUND, SPACE } from "./sizes.js";
import { theme } from "./theme.js";

/** Which islands are put away now: { files, summary }. */
export const folds = () => foldsOf(layout());
export const anyFolded = () => Object.values(folds()).some(Boolean);
/** Puts them away or brings them back: `wanted` is { files, summary }, and what it doesn't name stays. */
export function fold(wanted) {
  for (const [command, id] of folding(layout(), { ...folds(), ...wanted })) run(`layout.${command}`, { id });
}
/** Brings one back, when something shows there that you asked for. */
export const bring = what => {
  if (folds()[what]) fold({ [what]: false });
};
/** The button and the key: only the chat, or everything as it was. */
export const focus = () => {
  const on = anyFolded();
  fold({ files: !on, summary: !on });
};

const SIZE = 28;
/** The bar. There is one on each side of the window, and the one next to where the files were shows. */
export class Rail {
  /** One of its buttons. `n`: what waits there, `color`: of that number. */
  item(id, mark, tip, { n = 0, color }, t, fn) {
    return div()
      .relative()
      .flex_none()
      .size(SIZE)
      .child(
        press(
          h_flex()
            .id(id)
            .size_full()
            .items_center()
            .justify_center()
            .rounded(ROUND.control)
            .hover(s => s.bg(t.hover))
            .tooltip(tip),
          fn,
        ).child(icon(mark, ICON.normal, t.muted)),
      )
      .children(n ? [badge(n, color, t.chrome, t)] : []);
  }
  render() {
    const t = theme(),
      now = folds();
    if (railOf(layout()) !== props()?.side) return div(); // the hidden one
    const w = current(),
      has = w && !isHome(w) ? openOn(prOf(w), w.tickets ?? [], t) : { count: 0 },
      changed = kept.git.get()?.files?.length ?? 0,
      show = tab => () => {
        kept.tab.set(tab);
        bring("files");
      };
    return v_flex()
      .id("canopy-rail")
      .size_full()
      .items_center()
      .gap(SPACE.close)
      .bg(INK.clear)
      .child(this.item("rail-all", "mods/canopy/unfocus.svg", "Bring everything back", {}, t, focus))
      .children(
        now.summary
          ? [
              div().flex_none().w(HEIGHT.chip).h(1).bg(t.input),
              this.item(
                "rail-summary",
                "file-text",
                ["Ticket, pull request and comments", has.words].filter(Boolean).join("\n"),
                { n: has.count, color: has.color },
                t,
                () => {
                  if (has.count) showUpdates("todo");
                  bring("summary");
                },
              ),
            ]
          : [],
      )
      .children(
        prefers("plan_board") && w && !isHome(w)
          ? [div().flex_none().w(HEIGHT.chip).h(1).bg(t.input), this.item("rail-plan", "layers", "Plan", {}, t, () => showBoard())]
          : [],
      )
      .children(
        now.files
          ? [
              div().flex_none().w(HEIGHT.chip).h(1).bg(t.input),
              this.item("rail-files", "files", "Files", {}, t, show("files")),
              this.item("rail-changes", "git-branch", "Source Control", { n: changed, color: t.accent }, t, show("changes")),
              this.item("rail-search", "search", "Search", {}, t, show("search")),
            ]
          : [],
      );
  }
}
