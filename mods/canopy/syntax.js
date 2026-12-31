// Colors for code: in the editor and in diffs. Each language is a few modes, and a mode is a list of rules, tried in their order wherever
// the line has got to. What goes on over several lines (a comment, a template, a heredoc) is a mode that stays open at a line's end.
// The languages are in languages.js. Without Herdr's modules, so that Node can test it.
import { CODE, TINT } from "./colors.js";
import { legibleOn, over } from "./palette.js";
import { FILES, LANGUAGES, NAMES, PROGRAMS } from "./languages.js";

const LONGEST = 5000; // characters of a line that get colors: longer ones are made by a machine
const ESCAPE = /\\(?:u\{[^}]*\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|.)/g;

// --- which language ----------------------------------------------------------------

/** The language of a file, by its name, else by the program its first line asks for. Null for one we have no colors for. */
export function langOf(path, first = "") {
  const name = path.split("/").pop(),
    found = NAMES.find(([re]) => re.test(name));
  if (found) return found[1];
  const end = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  if (FILES[end]) return FILES[end];
  const [program, ...rest] = first.startsWith("#!")
    ? first
        .slice(2)
        .trim()
        .split(/\s+/)
        .map(w => w.split("/").pop())
    : [""];
  return PROGRAMS[(program === "env" ? (rest.find(w => w[0] !== "-") ?? "") : program).replace(/[\d.]+$/, "")] ?? null;
}

/** The first line of the file that a diff is of, or "" when the diff begins further down. `lines`: from the first "@@" on. */
export function firstLineOf(lines) {
  if (!/^@@ -\d+(?:,\d+)? \+1(?:,\d+)? @@/.test(lines[0] ?? "")) return "";
  return (
    lines
      .slice(1)
      .find(l => l[0] === "+" || l[0] === " ")
      ?.slice(1) ?? ""
  );
}

// --- one line ----------------------------------------------------------------------

const ready = new Map();
/** A mode with its rules joined into one expression: the group that matched tells which rule it was. */
function modeOf(lang, name) {
  const id = `${lang} ${name}`;
  if (!ready.has(id)) {
    const mode = LANGUAGES[lang].modes[name];
    ready.set(id, { ...mode, re: new RegExp(mode.rules.map(r => `(${r.re.source})`).join("|"), LANGUAGES[lang].anyCase ? "gi" : "g") });
  }
  return ready.get(id);
}

/** What a word is, by the lists of its language and by what stands around it. */
function wordKind(words, text, start, end, before) {
  const word = text.slice(start, end),
    known = words.known.get(words.anyCase ? word.toLowerCase() : word),
    dotted = text[start - 1] === "." && text[start - 2] !== ".";
  if (known && !dotted) return known;
  if (words.names[before]) return words.names[before];
  let next = end;
  while (text[next] === " ") next++;
  if (text[next] === "(" && (next === end || !words.spaced)) return "function";
  if (words.capitals && /^[A-Z]/.test(word)) return /^[A-Z][A-Z0-9_]+$/.test(word) ? "constant" : "type";
  return dotted ? "variable" : null;
}

/** Colors one line. `state` is what was still open at the end of the line before: a list of modes, [] at the start of a file.
 *  Returns {spans: [{start, end, kind}], state}. Text without a span is plain. */
export function lineSpans(text, lang, state = []) {
  const spans = [],
    open = state.slice(),
    { words } = LANGUAGES[lang];
  const put = (start, end, kind) => {
    const last = spans[spans.length - 1];
    if (!kind || start >= end) return;
    if (last && last.kind === kind && last.end === start) last.end = end;
    else spans.push({ start, end, kind });
  };
  const top = () => open[open.length - 1] ?? { mode: "main" };

  if (top().until !== undefined) {
    // a heredoc goes on until a line that says so
    if (text.trim() === top().until) {
      open.pop();
      put(0, text.length, "keyword");
    } else put(0, Math.min(text.length, LONGEST), "string");
    return { spans, state: open };
  }
  const stop = Math.min(text.length, LONGEST),
    later = [];
  let at = 0,
    before = "",
    stuck = 0;
  while (at < stop) {
    const mode = modeOf(top().lang ?? lang, top().mode),
      list = top().lang ? LANGUAGES[top().lang].words : words;
    mode.re.lastIndex = at;
    const m = mode.re.exec(text),
      from = m ? Math.min(m.index, stop) : stop;
    put(at, from, mode.kind);
    if (!m || from >= stop) break;
    const rule = mode.rules[m.slice(1).findIndex(g => g !== undefined)],
      end = from + m[0].length;
    if (from > at && /\S/.test(text.slice(at, from))) before = "";
    if (rule.when && !rule.when(text, from, m[0])) {
      put(from, from + 1, mode.kind ?? "operator");
      at = from + 1;
      before = "";
      continue;
    }
    if (rule.word) {
      put(from, end, wordKind(list, text, from, end, before));
      before = m[0];
    } else {
      put(from, end, rule.kind ?? mode.kind);
      if (rule.kind === "string" && m[0].includes("\\") && !rule.raw) escapes(spans, m[0], from);
      if (m[0].trim()) before = "";
    }
    if (rule.until) later.push({ until: rule.until(m[0]) }); // starts on the next line
    if (rule.pop) open.pop();
    for (const next of rule.push ?? []) open.push(typeof next === "string" ? { mode: next, ...(top().lang ? { lang: top().lang } : {}) } : next);
    stuck = end === at ? stuck + 1 : 0; // a rule may match nothing to leave a mode, but not forever
    at = stuck > 8 ? at + 1 : end;
  }
  while (open.length && modeOf(top().lang ?? lang, top().mode).line) open.pop(); // what never goes on after its line
  return { spans, state: [...open, ...later.reverse()] };
}

/** Cuts the escapes out of the string that was put last. */
function escapes(spans, text, from) {
  const whole = spans.pop(),
    end = whole.end;
  let at = whole.start;
  for (const m of text.matchAll(ESCAPE)) {
    if (from + m.index > at) spans.push({ start: at, end: from + m.index, kind: "string" });
    at = from + m.index + m[0].length;
    spans.push({ start: from + m.index, end: at, kind: "string.escape" });
  }
  if (at < end) spans.push({ start: at, end, kind: "string" });
}

// --- many lines, a little at a time --------------------------------------------------

/** The work of coloring rows: {kind: "+" "-" " " "@", text}. A diff holds two files at once, so what is open is kept for each. */
export const highlightJob = (rows, lang) => ({ rows, lang: LANGUAGES[lang] ? lang : null, next: 0, old: [], now: [], spans: [] });

/** Goes on for about `ms` milliseconds. Returns null while there is more to do, else the spans of every row. */
export function highlightStep(job, ms = 10) {
  if (!job.lang) return job.rows.map(() => []);
  const until = Date.now() + ms;
  for (; job.next < job.rows.length; job.next++) {
    if (job.next % 16 === 15 && Date.now() >= until && job.spans.length === job.next && job.paused !== job.next) {
      job.paused = job.next;
      return null;
    }
    const { kind, text } = job.rows[job.next];
    if (kind === "@") {
      job.old = [];
      job.now = [];
      job.spans.push([]);
      continue;
    } // what was open above isn't in the diff
    const removed = kind === "-",
      got = lineSpans(text, job.lang, removed ? job.old : job.now);
    if (kind === " ") job.old = JSON.stringify(job.old) === JSON.stringify(job.now) ? got.state : lineSpans(text, job.lang, job.old).state;
    if (removed) job.old = got.state;
    else job.now = got.state;
    job.spans.push(got.spans);
  }
  return job.spans;
}

// --- drawing -------------------------------------------------------------------------

/** How bright a color is, from 0 to 1, as the eye sees it (WCAG's relative luminance). */
function brightness(color) {
  const part = i => {
    const v = parseInt(color.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5);
}
/** The colors for each kind, and `plain` for the rest. They can be read on the theme's background, and on the green and red of a diff's lines. */
export function colors(t) {
  const light = /^#[0-9a-f]{6}/i.test(t.background ?? "") && brightness(t.background) > 0.18,
    set = light ? CODE.light : CODE.dark; // from there on, black is easier to read than white
  const grounds = [t.background, ...[t.ansi1, t.ansi2].filter(Boolean).map(tone => over(tone + TINT.soft, t.background))];
  return { ...Object.fromEntries(Object.entries(set).map(([kind, color]) => [kind, legibleOn(color, grounds)])), plain: t.foreground ?? set.plain };
}
/** The same for Herdr's own editor, which has its own idea of plain text. */
export function editorSyntax(t) {
  const { plain: _plain, ...kinds } = colors(t);
  return kinds;
}

/** A line as elements, one for each stretch of a color. */
export function renderLine(div, text, spans, c) {
  const out = [],
    add = (start, end, color) => {
      if (end > start) out.push(div().flex_none().whitespace_nowrap().text_color(color).child(text.slice(start, end)));
    };
  let at = 0;
  for (const s of spans) {
    const start = Math.max(at, s.start),
      end = Math.min(text.length, s.end);
    if (end <= start) continue;
    add(at, start, c.plain);
    add(start, end, c[s.kind] ?? c.plain);
    at = end;
  }
  add(at, text.length, c.plain);
  return out;
}
