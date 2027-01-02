// A Markdown file, to be read: what Herdr's text view gets of it, and where its links go. Without imports, so that Node can test it.

export const isMarkdown = path => /\.(?:md|markdown)$/i.test(path);
const FENCE = /^[\s>]*(?:(?:[-*+]|\d{1,9}[.)])\s+)?(`{3,}|~{3,})/,
  TICKS = 200, // more backticks in a line aren't looked at
  DEEP = 25, // quotes, lists and footnotes in each other, by their marks in one line
  WIDE = 100, // and by how far in such a line begins: each of them takes two spaces or more
  BLOCKS = 200, // blocks of code in lists, each counted where it begins and ends: to Herdr's parser, one that doesn't end has the rest of the list in it
  STARS = 300, // in one paragraph: half of them could be inside of the other half
  OPEN = 2000; // brackets that aren't closed
const TAG =
    "p|div|span|br|hr|a|b|i|em|strong|sub|sup|kbd|details|summary|center|h[1-6]|ul|ol|li|table|thead|tbody|tr|td|th|img|picture|source|small|u|s|del|ins|font",
  TAGS = new RegExp(`</?(?:${TAG})(?:\\s[^<>]{0,1000})?/?>`, "gi");

const MARK = String.raw`(?:>|[-*+](?=[ \t]|$)|\d{1,9}[.)](?=[ \t]|$)|\[\^(?:\\.|[^\]\\\s])+\]:)`,
  LEAD = new RegExp(String.raw`^[ \t]*${MARK}(?:[ \t]|${MARK})*`, "gm"),
  RAW = new RegExp(String.raw`^(?:[ \t]|${MARK})+(?:${"`"}{3}|~{3}|\$\$|<(?![a-z][a-z\d+.-]*:)[a-z/?!])`, "gim");
/** Is so much of a page, as `forReading` gives it, in each other that showing it would take all memory? Herdr draws what is in something else from within that, and a few
 * kilobytes of `>` end the whole app. Each pattern goes over all of the text once: one for every line would take seconds. */
export function tooDeep(page) {
  for (const [lead] of page.matchAll(LEAD)) if (lead.replaceAll("\t", "    ").length > WIDE || lead.match(/>|[-*+]|\d+[.)]|\]:/g).length > DEEP) return true;
  let raw = 0;
  for (const _ of page.matchAll(RAW)) if (++raw > BLOCKS) return true;
  let open = 0;
  for (const [some] of page.matchAll(/\n[ \t]*(?=\n)|\[+|\]+/g)) {
    open = some[0] === "\n" ? 0 : some[0] === "[" ? open + some.length : Math.max(0, open - some.length);
    if (open > OPEN) return true;
  }
  return false;
}
/** The page without what could still do harm, paragraph by paragraph. Where there are too many stars, a hair's breadth of space after each keeps it from making anything bold.
 * And where something could still be a picture, a sign that nobody sees comes between its `!` and its `[`. */
function harmless(lines) {
  const named = lines.some(l => l.includes("]:"));
  let from = 0,
    stars = 0,
    pictures = false,
    link = named;
  const end = to => {
    for (let i = from; i < to && (stars > STARS || (pictures && link)); i++) {
      if (stars > STARS) lines[i] = lines[i].replace(STAR, "$&\u200a");
      if (pictures && link) lines[i] = lines[i].replaceAll("![", "!\u2060[");
    }
    from = to;
    stars = 0;
    pictures = false;
    link = named;
  };
  lines.forEach((line, i) => {
    if (/^[ \t]*$|^ {0,3}[-*+][ \t]/.test(line)) end(i); // here a new paragraph begins
    if (/[*_~]/.test(line)) stars += (line.match(STAR) ?? []).join("").length;
    pictures ||= line.includes("![");
    link ||= line.includes("](");
  });
  end(lines.length);
  return lines.join("\n");
}
const STAR = /\*+|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}_])|(?<!~)~{1,2}(?!~)/gu; // `_` in the middle of a name is only a letter

/** The text for the view. Nothing may be loaded for a file that you only read: a picture becomes its description, as a link if it is on the web. HTML goes, but for what it
 * says, and so does a link to a heading: the view can't go there. Settings at the top of the file show as what they are, and code stays as it is. */
export function forReading(text) {
  const lines = text
      .replace(/^\uFEFF/, "")
      .replace(/\r\n?/g, "\n")
      .split("\n"),
    out = [];
  let from = 0,
    fence = null,
    hidden = false;
  let closes = lines.length - 1; // the last line in which a comment can end
  while (closes >= 0 && !lines[closes].includes("-->")) closes--;
  if (lines[0].trimEnd() === "---") {
    const end = lines.findIndex((l, i) => i && /^(?:---|\.\.\.)\s*$/.test(l));
    if (end > 1) {
      out.push("~~~~yaml", ...lines.slice(1, end), "~~~~", "");
      from = end + 1;
    }
  }
  for (let i = from; i < lines.length; i++) {
    const line = lines[i],
      mark = FENCE.exec(line)?.[1];
    if (fence) {
      if (mark?.[0] === fence[0] && mark.length >= fence.length && line.trimEnd().endsWith(mark)) fence = null;
      out.push(line);
    } else if (hidden || (/^ {0,3}<!--/.test(line) && i <= closes)) {
      // A comment that begins a line, up to where it ends. One in the middle of a sentence shows: it may be what the sentence is about
      const to = line.indexOf("-->", hidden ? 0 : line.indexOf("<!--") + 2);
      hidden = to < 0 && i < closes;
      out.push(to < 0 ? (hidden ? "" : line) : besideCode(line.slice(to + 3), plain));
    } else if (mark) {
      fence = mark;
      out.push(line);
    } else if (/^(?: {4}|\t)/.test(line)) out.push(line);
    else out.push(besideCode(line, plain));
  }
  return harmless(out.join("\n").split("\n"));
}
/** The line with `change` done to what isn't code in it: that is between two equally long runs of backticks. */
function besideCode(line, change) {
  if (!/[<[]/.test(line)) return line;
  const runs = [...line.matchAll(/`+/g)];
  if (runs.length > TICKS) return line;
  let out = "",
    at = 0;
  for (let i = 0; i < runs.length; i++) {
    const end = runs.findIndex((r, k) => k > i && r[0].length === runs[i][0].length);
    if (end < 0) return line; // it may go on in the next line
    const to = runs[end].index + runs[end][0].length;
    out += change(line.slice(at, runs[i].index)) + line.slice(runs[i].index, to);
    at = to;
    i = end;
  }
  return out + change(line.slice(at));
}
const hostOf = address =>
  /^(?:https?:\/\/)?(?:[^/?#]*@)?((?:[\w-]+\.)+[a-z]{2,})(?=[/?#:]|$)/i
    .exec(address.trim())?.[1]
    .toLowerCase()
    .replace(/^www\./, "");
const picture = (words, where) => {
  const name = words || where.split("/").pop() || "Picture";
  return /^https?:/i.test(where) ? `[${name}](${where})` : `*Picture: ${name.replaceAll("*", "")}*`;
};
const plain = text =>
  text
    .replace(TAGS, tag =>
      /^<br/i.test(tag) ? " " : /^<img/i.test(tag) ? picture(/\salt="([^"<>[\]]*)"/i.exec(tag)?.[1] ?? "", /\ssrc="([^"<>()\s]*)"/i.exec(tag)?.[1] ?? "") : "",
    )
    .replace(/\[!\[([^[\]]{0,300})\]\([^()]{0,2000}\)\]/g, "[$1]")
    .replace(/!\[([^[\]]{0,300})\]\(([^()\s]{0,2000})[^()]{0,300}\)/g, (_all, words, where) => picture(words, where))
    .replace(/\[([^[\]]{1,300})\]\(#[^()]{0,300}\)/g, "$1")
    // Words that are an address themselves, but of another place than the link goes to: then the real one shows.
    .replace(/\[([^[\]]{1,300})\]\((https?:[^()\s]{1,2000})([^()]{0,300})\)/gi, (all, words, where, rest) =>
      hostOf(words) && hostOf(words) !== hostOf(where) ? `[${where}](${where}${rest})` : all,
    );

/** Where a link in the file `path` leads: { url } on the web, { file, line } in the worktree, or null: a heading, or something that isn't for a click. */
export function linkOf(href, path) {
  if (/^https?:\/\//i.test(href)) return /^https?:\/\/[^/?#]*[@\\]/i.test(href) ? null : { url: href }; // a name before an @ only looks like the place
  const [, place, line] = /^([^?#]*)(?:\?[^#]*)?(?:#L(\d+))?/.exec(href);
  if (!place || /^[a-z][\w+.-]*:/i.test(place) || place.startsWith("//")) return null;
  let to;
  try {
    to = decodeURIComponent(place);
  } catch {
    return null;
  }
  if (/[\0\\]/.test(to)) return null;
  const parts = to.startsWith("/") ? [] : path.split("/").slice(0, -1);
  for (const part of to.split("/")) {
    if (part === "..") {
      if (!parts.length) return null; // it leads out of the worktree
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  return parts.length ? { file: parts.join("/"), line: Number(line) || null } : null;
}
