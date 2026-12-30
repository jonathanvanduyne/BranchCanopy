// A palette of your own: finds the colors in whatever file they are kept in, and makes the window's colors of them. A color too dark to
// read on the window's background is made lighter, in its own hue. Without Herdr's modules, so that Node can test it.
import { INK, ON_SOLID, PALETTE, themeOf } from "./colors.js";

const MOST = 10,
  LEAST = 6; // colors for worktrees: with fewer, two cards side by side would soon look alike
const NAMED = /primary|brand|accent|main/i,
  GROUND = /(^|[^a-z])(background|bg|canvas|surface)([^a-z]|$)/i;

const hex = rgb =>
  "#" +
  rgb
    .map(v =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase();
const rgbOf = color => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
const isColor = color => /^#[0-9a-f]{6}$/i.test(color);

/** Hue in degrees, saturation and lightness from 0 to 1. */
function hslOf(color) {
  const [r, g, b] = rgbOf(color).map(v => v / 255),
    high = Math.max(r, g, b),
    low = Math.min(r, g, b),
    d = high - low,
    l = (high + low) / 2;
  const h = !d ? 0 : high === r ? ((g - b) / d + 6) % 6 : high === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
}
function fromHsl(h, s, l) {
  const part = n => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return hex([part(0), part(8), part(4)]);
}
const light = color =>
  rgbOf(color)
    .map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
/** How well one color reads on another, from 1 to 21. */
export function contrast(a, b) {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}
/** The color, or the nearest lighter or darker shade of it that can be read on every one of `grounds`. */
function readable(color, grounds, least = 4.5) {
  let [h, s, l] = hslOf(color),
    now = color;
  const on = [grounds].flat(),
    step = light(on[0]) > 0.4 ? -0.01 : 0.01;
  while (on.some(ground => contrast(now, ground) < least) && l > 0.01 && l < 0.99) now = fromHsl(h, s, (l += step));
  return now;
}
/** What you see where `color`, which may let some of it through, lies on `ground`. */
export function over(color, ground) {
  const part = color.length > 7 ? parseInt(color.slice(7), 16) / 255 : 1,
    [a, b] = [rgbOf(color), rgbOf(ground)];
  return hex(a.map((v, i) => v * part + b[i] * (1 - part)));
}
/** What a dialog's, an island's or a row's text can lie on. */
export const GROUNDS = ["popover", "background", "chrome", "raised"];
/** `color` for text or an icon on a tint of `fill`, on whatever is behind that: any of the usual grounds, or `ground`. Text needs 4.5, an icon or an outline
 * 3. Asked for at every redraw, so it is remembered. */
export function legible(color, t, fill = null, { ground = null, least = 4.5 } = {}) {
  const under = ground ? [ground] : GROUNDS.map(name => t[name]);
  return legibleOn(color, fill ? under.map(g => over(fill, g)) : under, least);
}
/** The same, on each of these colors. */
export function legibleOn(color, grounds, least = 4.5) {
  const key = [color, least, ...grounds].join();
  if (!shades.has(key)) shades.set(key, readable(color.slice(0, 7), grounds, least));
  return shades.get(key);
}
const shades = new Map();

/** How different two colors look, from 0 to about 100 (their distance in OKLab). Below 8, two buttons could be taken for each other. */
export function apart(a, b) {
  const at = color => {
    const [r, g, b] = rgbOf(color).map(v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const [l, m, s] = [0.4122 * r + 0.5363 * g + 0.0514 * b, 0.2119 * r + 0.6807 * g + 0.1074 * b, 0.0883 * r + 0.2817 * g + 0.63 * b].map(Math.cbrt);
    return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
  };
  const [x, y] = [at(a), at(b)];
  return 100 * Math.hypot(...x.map((v, i) => v - y[i]));
}
export const APART = 8;
/** The same color, or the nearest other shade of it that can't be taken for one of `actions`, and then for one of `others`. */
function clearOf(color, actions, others, ground) {
  const [h, s, l] = hslOf(color),
    free = c => contrast(c, ground) >= 4.5 && actions.every(a => apart(a, c) >= APART) && others.every(o => apart(o, c) >= APART / 2);
  for (const turn of [0, 12, -12, 24, -24, 40, -40])
    for (let by = 0; by <= 0.45; by += 0.03)
      for (const way of by ? [by, -by] : [0]) {
        const now = turn || way ? fromHsl((h + turn + 360) % 360, s, Math.max(0.05, Math.min(0.95, l + way))) : color;
        if (free(now)) return now;
      }
  return color;
}

/** One color as it is written in CSS, or null. */
function colorIn(text) {
  const short = text.match(/^#?([0-9a-f]{3})[0-9a-f]?$/i),
    long = text.match(/^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i),
    call = text.match(/^(rgb|hsl)a?\(([^)]*)\)$/i);
  if (long) return `#${long[1].toUpperCase()}`;
  if (short)
    return (
      "#" +
      [...short[1]]
        .map(c => c + c)
        .join("")
        .toUpperCase()
    );
  if (!call) return null;
  const parts = call[2].split(/[\s,/]+/).filter(Boolean),
    [a, b, c] = parts.map(parseFloat);
  if (![a, b, c].every(Number.isFinite)) return null;
  return call[1].toLowerCase() === "hsl"
    ? fromHsl(((a % 360) + 360) % 360, Math.min(1, Math.max(0, b / 100)), Math.min(1, Math.max(0, c / 100)))
    : hex([a, b, c].map((v, i) => (parts[i].endsWith("%") ? v * 2.55 : v)));
}
const VALUE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])|\b(?:rgb|hsl)a?\([^)]*\)/gi;

/** Every color in a text, as [{name, color}] in its order: JSON (design tokens, a VS Code theme), CSS, SCSS, a Tailwind file, a GIMP palette, a coolors.co
 * link, or a plain list. */
export function colorsIn(text) {
  const found = [],
    add = (name, color) => {
      if (color && !found.some(f => f.color === color && f.name === name)) found.push({ name, color });
    };
  try {
    const walk = (value, name) => {
      if (typeof value === "string") {
        if (/^#|^(rgb|hsl)/i.test(value.trim())) add(name, colorIn(value.trim()));
      } else if (value && typeof value === "object")
        for (const [key, inside] of Object.entries(value)) walk(inside, /^\$?value$|^\d+$|^hex$/i.test(key) && name ? name : name ? `${name}.${key}` : key);
    };
    walk(JSON.parse(text), "");
    if (found.length) return found;
  } catch {
    /* not JSON: read it as text */
  }
  if (/^GIMP Palette/.test(text)) {
    for (const [, r, g, b, name] of text.matchAll(/^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*(.*)$/gm)) add(name.trim(), hex([r, g, b].map(Number)));
    return found;
  }
  for (const line of text.split("\n"))
    for (const m of line.matchAll(VALUE)) {
      const name = line.slice(0, m.index).match(/([\w$.-]+)["']?\s*[:=]\s*["']?[^:=]*$/)?.[1] ?? "";
      add(name, colorIn(m[0]));
    }
  if (!found.length)
    for (const m of text.matchAll(/(?<![0-9a-z])[0-9a-f]{6}(?![0-9a-z])/gi)) if (!/^\d{6}$/.test(m[0]) || /coolors/.test(text)) add("", colorIn(m[0]));
  return found;
}

/** What the window uses of them: {accent, ground, colors}, or null if there is no color in it but greys. */
export function paletteOf(found, base) {
  const vivid = found.filter(f => {
    const [, s, l] = hslOf(f.color);
    return s >= 0.25 && l > 0.08 && l < 0.95;
  });
  if (!vivid.length) return null;
  const brand = vivid.find(f => NAMED.test(f.name) && !GROUND.test(f.name)) ?? vivid.find(f => !GROUND.test(f.name)) ?? vivid[0];
  const ground = found.find(f => GROUND.test(f.name) && light(f.color) < 0.05)?.color ?? null;
  const differ = (a, b) => {
    const [h, , l] = hslOf(a),
      [h2, , l2] = hslOf(b),
      d = Math.abs(h - h2);
    return Math.min(d, 360 - d) >= 14 || Math.abs(l - l2) >= 0.25;
  };
  const colors = [];
  for (const color of [brand, ...vivid.filter(f => f !== brand && f.color !== ground)].map(f => readable(f.color, base)))
    if (colors.length < MOST && colors.every(c => differ(c, color))) colors.push(color);
  for (const color of PALETTE) if (colors.length < LEAST && colors.every(c => differ(c, color))) colors.push(color);
  return { accent: brand.color, ground, colors };
}

/** BranchCanopy's theme in these colors. Its greys take the background's hue and stay as light as they were, so everything reads as
 *  before; green, amber and red keep their meaning. */
export function themeWith(theme, { accent, ground }) {
  const [h, s] = ground ? hslOf(ground) : [],
    greys = ["canvas", "chrome", "background", "surface", "raised", "popover", "hover", "selected", "border", "input"];
  const tinted = color => (ground ? fromHsl(h, Math.min(s, 0.35), hslOf(color)[2]) : color),
    colors = { ...theme.colors };
  for (const name of greys) colors[name] = tinted(colors[name]);
  const all = [...GROUNDS, "canvas", "hover", "selected"].map(name => colors[name]);
  colors.accent = readable(accent, all);
  for (const name of ["muted", "dim", "done", "blocked", "working", "idle"]) colors[name] = readable(colors[name], all); // a colored background may be lighter than the grey it came from
  colors.solid = readable(accent, colors.popover, 1.8);
  colors.solid_foreground = contrast(ON_SOLID.light, colors.solid) >= contrast(ON_SOLID.dark, colors.solid) ? ON_SOLID.light : ON_SOLID.dark;
  return { ...theme, background: tinted(theme.background), selection: tinted(theme.selection), cursor: colors.accent, colors };
}

/** The worktrees' colors: the ones from the settings, if they are any good, or the theme's own. All of them can be read in the theme, and none can be taken
 * for the color of an action. */
export function worktreeColors(settings) {
  const own = Array.isArray(settings?.palette?.colors) ? settings.palette.colors.filter(isColor) : [],
    { ground, actions, worktrees } = themeOf(settings);
  if (!own.length) return worktrees;
  const accent = isColor(settings.palette.accent ?? "") ? settings.palette.accent : null,
    key = [ground, accent, ...own].join();
  if (!seen.has(key)) {
    const taken = Object.values(accent ? { ...actions, info: readable(accent, ground) } : actions),
      out = []; // your main color is the color of the buttons
    for (const color of own) out.push(clearOf(readable(color, ground), taken, out, ground));
    seen.set(key, out);
  }
  return seen.get(key);
}
const seen = new Map(); // this is asked for every card at every redraw

const WRITTEN = ["review", "talk", "ticket", "pull", "setup", "shell", "claude", "codex", "gemini", "agent"];
/** After `wear`: the colors of BranchCanopy's own that things are written in, in a shade that can be read on this theme's grounds, whatever they are. */
export function dress(t) {
  for (const name of WRITTEN) INK[name] = legible(INK[name], t);
}
