// Colored indentation, as the Indent Rainbow extension for VS Code draws it: its four colors, one per level.

export const RAINBOW = ["#FFFF4012", "#7FFF7F12", "#FF7FFF12", "#4FECEC12"];

/** Spaces per level: how far lines most often step in from the one before. `rows`: [{kind, text}], tabs already spaces. */
export function stepOf(rows) {
  const seen = {};
  let last = 0;
  for (const { kind, text } of rows) {
    if (kind === "@") { last = null; continue; } // a diff's next part starts anywhere
    const n = text.search(/\S/);
    if (n < 0) continue;
    if (last !== null && n > last && n - last <= 8 && n - last > 1) seen[n - last] = (seen[n - last] ?? 0) + 1;
    last = n;
  }
  return Number(Object.keys(seen).sort((a, b) => seen[b] - seen[a] || a - b)[0] ?? 4);
}

/** A line's indentation cut into levels, and what is left: {levels: ["    ", …], rest, spans}. Blank lines have no levels. */
export function indentOf(text, spans, step) {
  const n = Math.max(0, text.search(/\S/)), levels = [];
  for (let i = 0; i < n; i += step) levels.push(text.slice(i, Math.min(n, i + step)));
  return { levels, rest: text.slice(n), spans: n ? spans.filter(s => s.end > n).map(s => ({ ...s, start: Math.max(0, s.start - n), end: s.end - n })) : spans };
}
