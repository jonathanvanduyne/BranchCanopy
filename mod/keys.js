// The keyboard and screen readers. In a dialog, Tab goes from one button to the next, and Enter or Space presses it.
// Outside dialogs nothing is on Tab's way: there it belongs to the terminal and the editor.
import { div } from "gpui-kit";
import { Input, InputState, Textarea, TextareaState } from "gpui-base";
import { checking, props } from "herdr";
import { TINT } from "./colors.js";
import { kept } from "./kept.js";

let quiet = false,
  swapped = []; // what `quietly` put something else in the place of: [on, name, what was there]
export const isQuiet = () => quiet;
// What an element does when it is used. `tab_index` and `track_focus` put it on Tab's way.
const REACTS = ["tooltip", "hover", "on_hover", "on_click", "on_item_click", "on_mouse_down", "on_mouse_up", "on_window_mouse_move", "on_window_mouse_up", "on_key_down", "cursor_pointer", "cursor_grab", "cursor_text", "tab_index", "track_focus"]; // prettier-ignore
function stay() {
  return this;
}
/** A field that holds its text, and nothing else: whatever is asked of it, it does nothing. */
const held = ({ value = "", placeholder = "" } = {}) => {
  const own = { value: () => value, set_value: v => void (value = v), placeholder };
  return new Proxy(own, { get: (_, name) => (name in own ? own[name] : () => null) });
};
const shown = state =>
  div()
    .truncate()
    .child(state.value() || state.placeholder || "");
/** Makes or draws something that only looks like it: nothing in it answers the mouse or the keyboard, and its fields can't be written in. Herdr has nothing that
 * keeps them from what lies below an element. If one of them can't be taken out of use, it throws: then there is no picture, rather than one that works. */
export function quietly(draw) {
  aloud();
  const all = Object.getPrototypeOf(div());
  const swaps = [
    ...REACTS.filter(name => typeof all[name] === "function").map(name => [all, name, stay]),
    ...[InputState, TextareaState].map(kind => [kind, "new", held]),
    ...[Input, Textarea].map(kind => [kind, "new", shown]),
  ];
  try {
    quiet = true;
    for (const [on, name, value] of swaps) {
      swapped.unshift([on, name, Object.getOwnPropertyDescriptor(on, name)]);
      Object.defineProperty(on, name, { value, configurable: true, writable: true });
      if (on[name] !== value) throw Error(`${name} still works`);
    }
    return draw();
  } finally {
    aloud();
  }
}
/** Puts everything back. Herdr stops a drawing that takes too long, and then not even a `finally` runs: so what is drawn for real calls this first, or its buttons
 * would be as dead as those on the pictures. */
export function aloud() {
  quiet = false;
  for (const [on, name, was] of swapped) {
    if (was) Object.defineProperty(on, name, was);
    else delete on[name];
  }
  swapped = [];
}

// What you write in on an island: { its name: its state }. Only the field itself can take the keyboard, so who borrowed it has to ask.
const fields = new Map(),
  AGAIN = 300;
/** A field tells whether it has the keyboard. */
export function writes(name, state, now) {
  if (quiet) return; // it is only on a picture
  fields.set(name, state);
  if (now) kept.writing.set(name);
  else if (kept.writing.get() === name) kept.writing.set(null);
}
/** The island with those fields listens for who gives the keyboard back. */
export function takesBack(cx) {
  if (quiet) return;
  let last = kept.writeOn.get()?.at;
  if (kept.writing.get()) kept.writing.set(null); // from before a restart
  cx.timer.every(40, () => {
    const ask = kept.writeOn.get();
    if (!ask || ask.at === last) return;
    const now = kept.writing.get();
    if (Date.now() - ask.at > AGAIN || (now && now !== ask.name))
      last = ask.at; // or by now you write somewhere else
    // More than once: Herdr gives it to the chat when the view is really gone, and that can be after this.
    else if (!now)
      try {
        fields.get(ask.name)?.focus();
      } catch {
        // its file was closed in the meantime
      }
  });
}
/** Gives the keyboard back to the field with this name. Herdr gives it to the chat, where the rest of your sentence would go to the AI tool. */
export const writeOn = name => kept.writeOn.set(name ? { name, at: Date.now() } : null);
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
