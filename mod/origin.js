// The start of the header: the branch that every worktree is made from, together with the button that makes one. The cards of those worktrees
// follow in brackets, like a block of code.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { button } from "./button.js";
import { hint } from "./choices.js";
import { INK, TINT } from "./colors.js";
import { icon, newWorktree, press, titleOf, tracker } from "./data.js";
import { dots } from "./dots.js";
import { asks, busyHomes, stirring } from "./home.js";
import { kept } from "./kept.js";
import { about } from "./menu.js";
import { legible, over } from "./palette.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT } from "./sizes.js";

const NEW = 114,
  PLUS = 32,
  FROM = 34,
  LETTER = 8.5,
  LONGEST = 130; // the button with words and without, the word before the branch's name, a letter of that name, and the most room it gets
/** How wide a bracket is. */
export const BRACE = 10;

/** What the header says about the origin: the default branch of the repository `repo`, and the main checkouts (some of `homes`) in which something goes on.
 * `here`: does the window show one. `compact`: without words around the branch's name, in a narrow window. */
export function originOf(repo, homes, here, compact) {
  const branch = kept.local.get()?.repos?.find(r => r.path === repo)?.default ?? homes.find(w => w.repo === repo)?.branch ?? "default branch",
    name = titleOf({ main: true, repo, branch }),
    busy = busyHomes(homes),
    label = Math.min(LONGEST, Math.ceil(name.length * LETTER)),
    parts = [ICON.small, ...(compact ? [] : [FROM]), label, ...(busy.length ? [HEIGHT.chip] : []), compact ? PLUS : NEW],
    width = SPACE.roomy + parts.reduce((sum, part) => sum + part) + (parts.length - 1) * SPACE.close + SPACE.tight;
  return { repo, name, busy, here, compact, width };
}

/** The dots behind the branch's name, the only part of it that can be pressed. They are there while something goes on in a main checkout, which has no card
 * to show it, and open the menu that a card has behind its dots. Their color says what goes on, the menu says it in words, and leads to the other ones. */
export function homeDots({ repo, busy }, { open, menu }, ground, t) {
  const w = busy.find(w => w.repo === repo) ?? busy[0],
    what = about(w),
    color = asks(w) ? t.negative : t[hint(what)?.[0] ?? "warning"],
    shown = busy.some(w => w.path === open);
  return press(
    dots(w.path, legible(color, t, color + TINT.medium, { ground, least: 3 }), { open: shown, busy: what.stopping })
      .id("origin-more")
      .when(shown, el => el.bg(color + TINT.soft))
      .hover(s => s.bg(color + TINT.medium))
      .tooltip([...busy.map(w => `${titleOf(w)}: ${stirring(w).join(", ")}`), "Click for what you can do there"].join("\n")),
    () => menu(w),
  );
}

/** The origin: the branch, which can only be read, and + New Worktree. The dashed outline around both tells them from a card. `faded`: while a worktree is
 * made, opened or removed. `open`: the path whose menu is open. `menu(w)` opens one. */
export function origin(from, { faded, open, menu }, t) {
  const ground = from.here ? t.selected : t.background;
  return h_flex()
    .id("origin")
    .w(from.width)
    .h(HEIGHT.field)
    .opacity(faded ? 0.4 : 1)
    .rounded(ROUND.card)
    .bg(ground)
    .border_1()
    .border_dashed()
    .border_color(over(t.positive + TINT.heavy, INK.header)) // a solid color, the same on whatever it lies
    .items_center()
    .pr(SPACE.tight - 1)
    .child(
      h_flex()
        .id("origin-branch")
        .flex_1()
        .min_w(0)
        .h_full()
        .pl(SPACE.roomy - 1)
        .pr(SPACE.close)
        .gap(SPACE.close)
        .items_center()
        .tooltip(
          [`Every worktree branches off ${from.name}`, "A new one starts from its latest version", ...(from.here ? ["You are looking at it now"] : [])].join(
            "\n",
          ),
        )
        .child(icon("git-branch", ICON.small, legible(t.positive, t, null, { ground, least: 3 })))
        .children(
          from.compact
            ? []
            : [
                div()
                  .flex_none()
                  .w(FROM)
                  .text_size(TEXT.control)
                  .text_color(legible(t.dim, t, null, { ground }))
                  .child("From"),
              ],
        )
        .child(div().flex_1().min_w(0).truncate().text_size(TEXT.control).font_semibold().text_color(t.foreground).child(from.name))
        .children(from.busy.length ? [homeDots(from, { open, menu }, ground, t)] : []),
    )
    .child(
      button("wt-new", from.compact ? null : "New Worktree", "soft", t, () => newWorktree(from.repo), {
        size: "inset",
        color: t.positive,
        ground,
        mark: "plus",
        tip: [
          ...(from.compact ? ["New Worktree"] : []),
          `Branches off ${from.name}`,
          tracker() === "none" ? "Say what you want to do, and it gets a folder of its own" : "From a ticket, or from your own words",
        ].join("\n"),
      }).w(from.compact ? PLUS : NEW),
    );
}

/** One of the two brackets around the cards of the worktrees made from the branch: `which` is "open" or "close". The picture is as wide as it is high, with
 * the bracket in its middle, so its empty sides are cut off. */
export const brace = (which, left, t) =>
  div()
    .absolute()
    .left(left)
    .top((HEIGHT.header - HEIGHT.field) / 2)
    .w(BRACE)
    .h(HEIGHT.field)
    .overflow_hidden()
    .child(
      div()
        .absolute()
        .left((BRACE - HEIGHT.field) / 2)
        .top(0)
        .child(icon(`mods/canopy/brace-${which}.svg`, HEIGHT.field, legible(t.positive, t, null, { ground: INK.header, least: 3 }))),
    );
