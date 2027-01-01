// The keyboard and screen readers. In a dialog, Tab goes from one button to the next, and Enter or Space presses it.
// Outside dialogs nothing is on Tab's way: there it belongs to the terminal and the editor.
import { div } from "gpui-kit";
import { checking, props } from "herdr";
import { TINT } from "./colors.js";

let quiet = false;
export const isQuiet = () => quiet;
const REACTS = ["tooltip", "hover", "active", "on_hover", "on_click", "on_mouse_down", "on_mouse_up", "on_window_mouse_move", "on_window_mouse_up", "cursor_pointer", "cursor_grab", "tab_index"]; // prettier-ignore
function stay() {
  return this;
}
/** Draws something that only looks like it: nothing in it answers the mouse, and none of its buttons is on Tab's way. Herdr has nothing that keeps the mouse from
 * what lies below an element. */
export function quietly(draw) {
  const all = Object.getPrototypeOf(div()),
    were = REACTS.filter(name => typeof all?.[name] === "function").map(name => [name, Object.getOwnPropertyDescriptor(all, name)]);
  quiet = true;
  try {
    for (const [name] of were) Object.defineProperty(all, name, { value: stay, configurable: true, writable: true });
    return draw();
  } finally {
    quiet = false;
    for (const [name, was] of were) {
      if (was) Object.defineProperty(all, name, was);
      else delete all[name];
    }
  }
}
/** Makes `el` a button for them too. What has the keyboard gets a clear outline, or another ground when it has no outline (`line`: false). `say`: what an
 * icon without words is called. */
export function reach(el, t, { say = null, line = true } = {}) {
  if (quiet) return el;
  const named = say ? el.role("button").accessibility_label(say) : el.role("button");
  if (!props()?.overlay) return named;
  return named.tab_index(0).focus(s => (line ? s.border_color(t.foreground) : s.bg(t.foreground + TINT.strong)));
}
/** Gives a dialog the keyboard, and keeps it there: Tab would go on from its last button to what is behind it, where Escape closes nothing. `self` gets a
 * `handle`, and two stops that nobody sees, one before its first button and one behind its last: who gets there is brought back. */
export function holdKeys(self, cx) {
  self.handle = cx.focus_handle();
  self.ends = [cx.focus_handle(), cx.focus_handle()];
  if (checking()) return;
  self.handle.focus();
  cx.timer.every(60, () => {
    if (self.ends.some(end => end.is_focused())) self.handle.focus();
  });
}
const stop = (id, handle) => div().id(id).absolute().w(1).h(1).track_focus(handle).tab_index(0);
/** What comes before a dialog's first button: one of those stops, and the place where the keyboard is while no button has it. */
export const before = self => [stop("keys-before", self.ends[0]), stop("keys-rest", self.handle)];
/** The other one, behind its last button. */
export const behind = self => stop("keys-behind", self.ends[1]);
/** Whether a dialog has the keyboard itself, and none of its buttons and fields: only then Enter may stand for its main button. */
export const atRest = handle => handle.is_focused();
