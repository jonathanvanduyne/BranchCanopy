// Where the editor's text stands: its tab stops, and which lines an edit left alone. Without Herdr's modules, so that Node can test it.

export const PAD = 6,
  TAB = 28; // what Herdr's editor uses, in window pixels: its left margin, and macOS' tab stops
const TABS = 12,
  MAX_ROWS = 6000,
  MAX_LINE = 2000;

/** Can the drawn text match the editor's? Not for huge files, endless lines, or tabs past macOS' last tab stop. */
export const drawable = (lines, char) =>
  lines.length <= MAX_ROWS &&
  lines.every(l => {
    const tab = l.lastIndexOf("\t");
    if (tab < 0) return l.length <= MAX_LINE;
    if (l.length > MAX_LINE || /[^\x00-\x7F]/.test(l.slice(0, tab))) return false;
    let x = 0;
    for (let i = 0; i <= tab; i++) x = l[i] === "\t" ? (Math.floor(x / TAB + 1e-6) + 1) * TAB : x + char;
    return x <= TAB * TABS;
  });

/** A line cut at its tabs: [{width, level}] for a tab, [{text, spans}] for what is between. `stop` and `char`: widths. */
export function tabbed(text, spans, stop, char) {
  const lead = text.search(/\S/),
    out = [];
  for (let i = 0, x = 0, level = 0; i < text.length;) {
    if (text[i] === "\t") {
      const to = (Math.floor(x / stop + 1e-6) + 1) * stop;
      out.push({ width: to - x, level: i < lead ? level++ : null });
      x = to;
      i++;
      continue;
    }
    const at = text.indexOf("\t", i),
      end = at < 0 ? text.length : at;
    out.push({
      text: text.slice(i, end),
      spans: spans.filter(s => s.end > i && s.start < end).map(s => ({ ...s, start: Math.max(0, s.start - i), end: Math.min(end, s.end) - i })),
    });
    x += (end - i) * char;
    i = end;
  }
  return out;
}

/** The new lines' colors until they are worked out: unchanged lines above and below an edit keep theirs. */
export function carry(before, after, spans) {
  const most = Math.min(before.length, after.length);
  let top = 0,
    end = 0;
  while (top < most && before[top] === after[top]) top++;
  while (end < most - top && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return { top, end, spans: [...spans.slice(0, top), ...after.slice(top, after.length - end).map(() => []), ...(end ? spans.slice(-end) : [])] };
}
