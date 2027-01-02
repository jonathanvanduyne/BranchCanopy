// Draws BranchCanopy's own components as HTML, without Herdr: the few elements they are made of, each as a <div>. For components.mjs, and for a look at
// something you are changing.
// It is a likeness, not the app: hovering, dragging and typing are Herdr's.
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { over } from "../mod/palette.js";

const mod = new URL("../mod/", import.meta.url),
  HERDRS = JSON.parse(readFileSync(new URL("herdr-icons.json", import.meta.url), "utf8")).icons;
const text = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
  px = v => (typeof v === "number" ? `${v}px` : v);
export const state = (globalThis.__canopy = {
  shared: new Map(),
  props: {},
  theme: {},
  spaces: [],
  agents: [],
  platform: "macos",
  unfolded: false,
  fullscreen: false,
  zoom: 1,
  overlays: [],
  panes: [],
  files: {},
  layout: JSON.parse(readFileSync(new URL("../layout.json", import.meta.url), "utf8")),
  ran: [],
  told: [],
  clicks: new Map(),
}); // unfolded: also draw what is in a menu that is closed

const sides =
  (name, ...at) =>
  v =>
    Object.fromEntries(at.map(side => [`${name}-${side}`, px(v)]));
const line =
  (...at) =>
  v =>
    Object.fromEntries(at.map(side => [`border-${side}-width`, px(v)]));
const STYLE = {
  bg: c => ({ background: c }),
  text_color: c => ({ color: c }),
  text_size: v => ({ "font-size": px(v) }),
  line_height: v => ({ "line-height": px(v) }),
  font_family: f => ({ "font-family": `${f}, monospace` }),
  font_medium: () => ({ "font-weight": 500 }),
  font_semibold: () => ({ "font-weight": 600 }),
  font_bold: () => ({ "font-weight": 700 }),
  text_center: () => ({ "text-align": "center" }),
  text_right: () => ({ "text-align": "right" }),
  w: v => ({ width: px(v) }),
  h: v => ({ height: px(v) }),
  size: v => ({ width: px(v), height: px(v) }),
  min_w: v => ({ "min-width": px(v) }),
  max_w: v => ({ "max-width": px(v) }),
  min_h: v => ({ "min-height": px(v) }),
  max_h: v => ({ "max-height": px(v) }),
  w_full: () => ({ width: "100%" }),
  h_full: () => ({ height: "100%" }),
  size_full: () => ({ width: "100%", height: "100%" }),
  max_h_full: () => ({ "max-height": "100%" }),
  p: sides("padding", "top", "right", "bottom", "left"),
  px: sides("padding", "left", "right"),
  py: sides("padding", "top", "bottom"),
  pl: sides("padding", "left"),
  pr: sides("padding", "right"),
  pt: sides("padding", "top"),
  pb: sides("padding", "bottom"),
  mx: sides("margin", "left", "right"),
  my: sides("margin", "top", "bottom"),
  ml: sides("margin", "left"),
  mr: sides("margin", "right"),
  mt: sides("margin", "top"),
  mb: sides("margin", "bottom"),
  gap: v => ({ gap: px(v) }),
  flex_none: () => ({ flex: "none" }),
  flex_1: () => ({ flex: "1 1 0" }),
  flex_shrink_1: () => ({ "flex-shrink": 1 }),
  flex_wrap: () => ({ "flex-wrap": "wrap" }),
  items_center: () => ({ "align-items": "center" }),
  items_start: () => ({ "align-items": "flex-start" }),
  justify_center: () => ({ "justify-content": "center" }),
  justify_end: () => ({ "justify-content": "flex-end" }),
  rounded: v => ({ "border-radius": px(v) }),
  rounded_tl: v => ({ "border-top-left-radius": px(v) }),
  rounded_tr: v => ({ "border-top-right-radius": px(v) }),
  rounded_bl: v => ({ "border-bottom-left-radius": px(v) }),
  rounded_br: v => ({ "border-bottom-right-radius": px(v) }),
  rounded_b: v => ({ "border-radius": `0 0 ${px(v)} ${px(v)}` }),
  border_1: () => ({ "border-width": "1px" }),
  border_2: () => ({ "border-width": "2px" }),
  border_t: line("top"),
  border_r: line("right"),
  border_b: line("bottom"),
  border_l: line("left"),
  border_color: c => ({ "border-color": c }),
  border_dashed: () => ({ "border-style": "dashed" }),
  relative: () => ({ position: "relative" }),
  absolute: () => ({ position: "absolute" }),
  inset_0: () => ({ inset: 0 }),
  left: v => ({ left: px(v) }),
  right: v => ({ right: px(v) }),
  top: v => ({ top: px(v) }),
  bottom: v => ({ bottom: px(v) }),
  truncate: () => ({ overflow: "hidden", "white-space": "nowrap", "text-overflow": "ellipsis" }),
  whitespace_nowrap: () => ({ "white-space": "nowrap" }),
  overflow_hidden: () => ({ overflow: "hidden" }),
  opacity: v => ({ opacity: v }),
  shadow_lg: () => ({ "box-shadow": "0 8px 24px #00000040" }),
};
/** What all elements have in common, as in Herdr: who replaces one of these replaces it for all of them. */
const COMMON = Object.fromEntries(
  ["tooltip", "hover", "on_hover", "on_click", "on_item_click", "on_mouse_down", "on_mouse_up", "on_window_mouse_move", "on_window_mouse_up", "on_key_down", "cursor_pointer", "cursor_grab", "cursor_text", "tab_index", "track_focus"] // prettier-ignore
    .map(name => [
      name,
      function (...given) {
        return this.does(name, ...given);
      },
    ]),
);
/** One element. What isn't in STYLE has no look of its own. */
function element(style = {}, inside = "") {
  const kids = [];
  let tip = null,
    own = null;
  const self = new Proxy(Object.create(COMMON), {
    get(_, called) {
      if (Object.hasOwn(COMMON, called)) return COMMON[called];
      if (called === "does") return (name, ...given) => self[`its_${name}`](...given);
      const name = typeof called === "string" ? called.replace(/^its_/, "") : called;
      if (name === "then" || typeof name === "symbol") return undefined;
      if (name === "html")
        return () =>
          `<div${tip ? ` title="${text(tip)}"` : ""} style="${text(
            Object.entries(style)
              .map(e => e.join(":"))
              .join(";"),
          )}">${inside}${kids.map(k => (k?.html ? k.html() : text(k))).join("")}</div>`;
      if (name === "styleOf") return id => (own === id ? style : kids.reduce((found, k) => found ?? k?.styleOf?.(id), undefined));
      if (name === "ids") return () => [own, ...kids.flatMap(k => k?.ids?.() ?? [])].filter(Boolean); // of all that is in it, in Tab's order
      if (name === "texts")
        return (ground, ink = null, faded = false) => {
          // every text in it, with its color and what it lies on: [{ text, ink, ground }]. What is faded can't be used right now
          const own = style.background ? over(style.background, ground) : ground,
            color = style.color ?? ink,
            off = faded || style.opacity < 1;
          return kids.flatMap(k =>
            k?.texts ? k.texts(own, color, off) : off || !String(k).trim() ? [] : [{ text: String(k), ink: over(color, own), ground: own }],
          );
        };
      return (...given) => {
        if (name === "map") return given[0](self);
        if (name === "when") return given[0] ? given[1](self) : self;
        if (given.some(v => v === undefined || Number.isNaN(v))) throw new Error(`${name} was given ${given}`);
        if (name === "id") own = given[0];
        if (name === "on_click") state.clicks.set(own, given[0]);
        if (name === "tab_index") state.tabs?.push(own);
        if (/^on_window_mouse_(?:move|up)$/.test(name)) state.mouse?.push([name, given.at(-1)]);
        if (name === "on_action") state.actions?.set(...given);
        if (name === "tooltip") tip = given[0];
        if (name === "child" || name === "children" || name === "content" || name === "trigger")
          for (const k of name === "children" ? given[0] : given) {
            if (k === null || k === undefined) throw new Error(`${name} was given nothing`);
            if (name !== "content" || state.unfolded) kids.push(k);
          }
        Object.assign(style, STYLE[name]?.(...given));
        return self;
      };
    },
  });
  return self;
}
function svg(file) {
  const name = file.split("/").pop(),
    own = new URL(name, mod),
    herdrs = HERDRS[name.replace(".svg", "")];
  const drawn =
    file.startsWith("mods/canopy/") && existsSync(own)
      ? readFileSync(own, "utf8")
          .replace(/<!--.*?-->\s*/gs, "")
          .trim()
      : herdrs
        ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${herdrs}</svg>`
        : "";
  return element(
    { display: "flex" },
    drawn.replace(/^<svg[^>]*>/, tag => tag.replace(/ (?:width|height)="\d+"/g, "").replace("<svg", '<svg style="width:100%;height:100%"')),
  );
}
/** A text field shows its value, or else what it says while it is empty. */
const input = (given = {}) => {
  let value = given.value ?? "";
  const heard = {},
    tells = event => heard[event]?.forEach(fn => fn({}, { notify() {} }));
  const self = new Proxy(
    {
      on: (event, fn) => Boolean((heard[event] ??= []).push(fn)),
      /** One of them has the keyboard at most, `state.writes`. */
      focus() {
        if (state.writes === self) return;
        state.writes?.blur();
        state.writes = self;
        tells("focus");
      },
      blur() {
        state.writes = null;
        tells("blur");
      },
      value: () => value,
      set_value(v) {
        value = v;
      },
      placeholder: given.placeholder ?? "",
    },
    { get: (own, name) => (name in own ? own[name] : () => null) },
  );
  return self;
};
const written = s => {
  const e = element({ display: "flex", "align-items": "center" });
  return e.child(s?.value?.() || element({ color: state.theme.dim }).child(s?.placeholder ?? ""));
};

const flex = direction => () => element({ display: "flex", "flex-direction": direction, ...(direction === "row" ? { "align-items": "center" } : {}) });
state.kit = { div: () => element(), svg, image: svg, View: class {} };
state.base = {
  h_flex: flex("row"),
  v_flex: flex("column"),
  v_virtual_list: (_id, count, _height, _key, rows) =>
    element({ display: "flex", "flex-direction": "column" }).children(rows({ start: 0, end: Math.min(count, 20) })),
  Input: { new: written },
  Textarea: { new: written },
  Editor: { new: () => element() },
  Popover: { new: () => element() },
  TextView: { markdown: (id, words) => element().id(id).child(words) },
  Scrollbar: { new: () => element(), vertical: () => element() },
  InputState: { new: input },
  TextareaState: { new: input },
  EditorState: { new: input },
  VirtualListScrollHandle: { new: input },
};
const none = () => null,
  later = async () => null;
state.herdr = {
  checking: () => false,
  props: () => state.props,
  shared: key => state.shared.get(key),
  setShared: (key, value) => {
    state.shared.set(key, value);
  },
  theme: () => state.theme,
  agents: () => state.agents,
  spaces: () => state.spaces,
  panes: () => state.panes,
  layout: () => state.layout,
  terminals: () => [],
  terminalRows: () => state.rows ?? null,
  fonts: () => ["Inter", "Hack"],
  focused: () => state.focused ?? null,
  window: () => ({ platform: state.platform, active: true, buttons: false, fullscreen: state.fullscreen }),
  settings: () => ({ zoom: state.zoom }),
  appHome: () => "/app",
  closeOverlay: id => {
    state.closed = id;
  },
  openOverlay: spec => `o${state.overlays.push(spec)}`,
  run: (...what) => {
    state.ran.push(what);
  },
  notify: what => {
    state.told.push(what);
    return null;
  },
  playSound: none,
  systemNotify: what => {
    state.told.push({ system: true, ...what });
    return null;
  },
  exec: async (...what) => (state.exec ? state.exec(...what) : { code: 0, stdout: "null", stderr: "" }),
  readTextFile: async file => state.files[file] ?? null,
  /** Like Herdr's: only over what you read, and without that only where nothing is. */
  writeTextFile: async (file, text, was = null) => {
    if ((state.files[file] ?? null) !== was) throw Error("The file changed outside Herdr");
    state.files[file] = text;
  },
  readFile: later,
  listDir: async () => [],
  openTab: later,
  pickFolder: () => state.folder ?? later(),
  pickFiles: () => state.picked ?? later(),
  watchFolder: later,
  nextCommand: () => new Promise(() => {}),
  hc: async (...what) => (state.hc ? state.hc(...what) : null),
};

const STANDS_IN = { "gpui-kit": "kit", "gpui-base": "base", herdr: "herdr" };
registerHooks({
  resolve: (name, from, next) => (STANDS_IN[name] ? { url: `canopy:${STANDS_IN[name]}`, shortCircuit: true } : next(name, from)),
  load: (url, from, next) =>
    url.startsWith("canopy:")
      ? {
          format: "module",
          shortCircuit: true,
          source: `const from = globalThis.__canopy.${url.slice(7)};\n${Object.keys(state[url.slice(7)])
            .map(name => `export const ${name} = from.${name};`)
            .join("\n")}`,
        }
      : next(url, from),
});
/** What an element's functions are handed. Nothing runs by itself here. */
export const cx = {
  notify() {},
  spawn() {},
  sleep: later,
  focus_handle: () => ({ focus() {}, is_focused: () => state.rest !== false }),
  timer: { every() {}, after() {} },
  stop_propagation() {},
  open_url() {},
  /** A view in the view: it is drawn where it lies. */
  new(Class, props) {
    const view = new Class();
    view.init?.(props, cx);
    view.html = () => view.render(cx).html();
    view.texts = (...on) => view.render(cx).texts(...on);
    return view;
  },
};
/** Draws a part, and clicks what has this id in it. What isn't there, or can't be clicked, is an error. */
export function click(part, id, context = cx) {
  state.clicks = new Map();
  part.render(cx);
  if (!state.clicks.has(id)) throw new Error(`Nothing to click with the id ${id}. There is: ${[...state.clicks.keys()].join(", ")}`);
  state.clicks.get(id)({}, context);
}
/** Herdr's theme() for one of BranchCanopy's theme files. */
export const themeFrom = ({ colors, ansi }) => ({ ...colors, ...Object.fromEntries(ansi.map((c, i) => [`ansi${i}`, c])) });
