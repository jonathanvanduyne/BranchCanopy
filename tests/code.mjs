// The code of the window, for the tests that look for something in it.
import { readFileSync, readdirSync } from "node:fs";

const mod = new URL("../mods/canopy/", import.meta.url);

/** Lines that Prettier wrapped, each back in one: what is written in parentheses or as a chain of calls is found wherever the line breaks. Comments on lines
 * of their own are left out. */
export const joined = text =>
  text
    .replace(/\r\n/g, "\n")
    .replace(/^[ \t]*(?:\/\/.*|\/\*\*[^]*?\*\/[ \t]*)$/gm, "")
    .replace(/([([{])\s*\n\s*/g, "$1")
    .replace(/,?\s*\n\s*(?=[)\]}])/g, "")
    .replace(/\s*\n\s*(?=\.\w)/g, "")
    .replace(/\s*\n\s*(?=[?:] )/g, " ");
/** [{ name, text }] of the JavaScript in mods/canopy/, without the files named in `but`. */
export const code = (...but) =>
  readdirSync(mod)
    .filter(f => f.endsWith(".js") && !but.includes(f))
    .map(name => ({ name, text: joined(readFileSync(new URL(name, mod), "utf8")) }));
/** [{ at, text }]: their lines. `at` is the file and how the line begins, since a joined line has no number anymore. */
export const linesOf = files =>
  files.flatMap(({ name, text }) => text.split("\n").map(line => ({ at: `${name}: ${line.trim().slice(0, 90)}`, name, text: line })));
