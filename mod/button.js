// Buttons. Four kinds, so that the same thing always looks the same: see design/README.md.
import { svg } from "gpui-kit";
import { Popover, h_flex, v_flex } from "gpui-base";
import { INK, TINT } from "./colors.js";
import { icon, press } from "./data.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT } from "./sizes.js";

/** [behind it, its words, its outline] of each kind. `main` is the one thing a dialog is for. `danger` leads to something that takes work away, `destroy` does it. `soft` has a color of its own: an AI tool's, or what the button is about. */
const KINDS = {
  main: t => [t.solid, t.solid_foreground, t.solid], quiet: t => [t.raised, t.foreground, t.input],
  danger: t => [t.chrome, t.negative, t.negative + TINT.heavy], destroy: t => [t.negative, t.chrome, t.negative],
  soft: (_t, color) => [color + TINT.soft, color, color + TINT.line],
};
/** A button with words. `on`: false while it can't be used: then it is grey, and `tip` says why. `mark`: an icon before the words, `after`: one behind them. `size`: "control" in a dialog's last row, "compact" within a list or a form. */
export function button(id, words, kind, t, fn, { on = true, size = "control", color, tip, mark, after, busy = false } = {}) {
  const [ground, ink, line] = on ? KINDS[kind](t, color) : [t.raised, t.dim, t.input], small = size === "compact";
  const el = h_flex().id(id).flex_none().h(HEIGHT[size]).px(small ? SPACE.wide : SPACE.button).gap(SPACE.close).items_center().justify_center().rounded(ROUND.control).text_size(small ? TEXT.body : TEXT.control).font_medium().whitespace_nowrap()
    .bg(ground).text_color(ink).border_1().border_color(line).when(Boolean(tip), el => el.tooltip(tip))
    .when(busy, el => el.child(icon("spinner", ICON.small, ink).spin(900))).when(Boolean(mark) && !busy, el => el.child(icon(mark, ICON.small, ink)))
    .child(words).when(Boolean(after), el => el.child(icon(after, ICON.mini, ink)));
  return on ? press(el.hover(s => s.opacity(0.85)), fn) : el;
}

/** A button that is only an icon. It always says in its tooltip what it does. What is under it doesn't get the click. */
export const iconButton = (id, mark, tip, t, fn, { size = 22, color = t.dim, over = t.selected } = {}) => press(h_flex().id(id).flex_none().size(size).items_center().justify_center().rounded(ROUND.item).hover(s => s.bg(over)).tooltip(tip)
  .child(mark === "spinner" ? icon(mark, ICON.small, color).spin(900) : icon(mark, ICON.small, color)), (e, cx) => { cx.stop_propagation(); fn(e, cx); });

/** Every × looks the same: quiet, and red under the pointer. The icon has no color of its own, so it follows the button's. */
export const closeX = (id, size, tip, t, fn) => press(h_flex().id(id).flex_none().w(size).h(size).items_center().justify_center().rounded(size > HEIGHT.small ? ROUND.control : ROUND.chip).text_color(t.dim).hover(s => s.bg(t.negative + TINT.strong).text_color(t.negative)).tooltip(tip)
  .child(svg("mods/workspace-chrome/x.svg").size(Math.round(size * 0.55)).flex_none()), (e, cx) => { cx.stop_propagation(); fn(e, cx); });

/** A dialog's lesser actions, left of its main one: a single one is a button, more go into a menu. Each is { id, text, fn, danger? }. */
export function otherOptions(id, actions, open, onOpen, t) {
  if (actions.length < 2) return h_flex().children(actions.map(a => button(a.id, a.text, a.danger ? "danger" : "quiet", t, a.fn)));
  return Popover.new(id).anchor("bottom_left").open(open).on_open_change(onOpen)
    .trigger(h_flex().id(`${id}-open`).flex_none().h(HEIGHT.control).px(SPACE.roomy).gap(SPACE.close).items_center().rounded(ROUND.control).text_size(TEXT.control).text_color(open ? t.foreground : t.muted).bg(open ? t.selected : t.chrome).cursor_pointer().hover(s => s.bg(t.selected).text_color(t.foreground))
      .child("Other options").child(icon("chevron-down", ICON.mini, t.dim)))
    .content(v_flex().min_w(180).p(SPACE.tight).gap(SPACE.hair).rounded(ROUND.control).bg(t.popover).border_1().border_color(t.border).shadow_lg().text_size(TEXT.control)
      .children(actions.map(a => press(h_flex().id(a.id).h(HEIGHT.compact).px(SPACE.roomy).items_center().rounded(ROUND.item).text_color(a.danger ? t.negative : t.foreground).hover(s => s.bg(a.danger ? t.negative + TINT.soft : t.selected)).child(a.text), (e, cx) => { onOpen(false, cx); a.fn(e, cx); }))));
}

/** One of several to choose from: the chosen one has the color. */
export const option = (id, words, on, color, t, fn, mark = null) => press(h_flex().id(id).flex_none().h(HEIGHT.control).px(SPACE.roomy).gap(SPACE.close).items_center().rounded(ROUND.control).border_1().text_size(TEXT.control).border_color(on ? color : t.input).bg(on ? color + TINT.soft : t.background)
  .text_color(on ? t.foreground : t.muted).hover(s => s.border_color(color)).when(Boolean(mark), el => el.child(icon(mark, ICON.small, on ? color : t.dim))).child(words), fn);
/** A tab, or a filter that shows part of a list. `color`: the worktree's, or none. */
export const tab = (id, words, on, color, t, fn) => press(h_flex().id(id).h(HEIGHT.compact).px(SPACE.wide).items_center().rounded(ROUND.control).text_size(TEXT.control).bg(on ? color ? color + TINT.medium : t.selected : INK.clear).text_color(on ? t.foreground : t.muted).hover(s => s.text_color(t.foreground)).child(words), fn);
