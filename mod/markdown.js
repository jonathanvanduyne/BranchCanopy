// A Markdown file, to be read: what Herdr's text view gets of it, and where its links go. Without imports, so that Node can test it.

export const isMarkdown = path => /\.(?:md|markdown)$/i.test(path);
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The text without what can't be shown: comments go, a link to a heading becomes plain words, and a picture its description, as a link if it is on the web. Nothing is loaded for a file that you
 * only read. Settings at the top of the file show as what they are. Code stays as it is. */
export function forReading(text) {
  const lines = text
      .replace(/^\uFEFF/, "")
      .replace(/\r\n/g, "\n")
      .split("\n"),
    out = [];
  let from = 0;
  if (lines[0]?.trimEnd() === "---") {
    const end = lines.findIndex((l, i) => i && /^(?:---|\.\.\.)\s*$/.test(l));
    if (end > 1) {
      out.push("~~~~yaml", ...lines.slice(1, end), "~~~~", "");
      from = end + 1;
    }
  }
  let words = [],
    hidden = false, // in a comment that goes over several lines
    fence = null;
  const say = () => {
    if (words.length) out.push(plain(words.join("\n")));
    words = [];
  };
  for (const line of lines.slice(from)) {
    const mark = FENCE.exec(line)?.[1];
    if (fence) {
      out.push(line);
      if (mark?.[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length).trim()) fence = null;
    } else if (mark && !hidden) {
      say();
      fence = mark;
      out.push(line);
    } else {
      words.push(line);
      const [opens, closes] = [line.lastIndexOf("<!--"), line.lastIndexOf("-->")];
      if (opens >= 0 || closes >= 0) hidden = opens > closes;
    }
  }
  say();
  return out.join("\n");
}
/** What is between two pieces of code. */
function plain(text) {
  let out = "",
    at = 0;
  for (;;) {
    const from = text.indexOf("<!--", at),
      to = from < 0 ? -1 : text.indexOf("-->", from);
    if (to < 0) break;
    out += text.slice(at, from);
    at = to + 3;
  }
  return (out + text.slice(at))
    .split(/(`+[^`\n]+`+)/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/\[!\[([^[\]\n]{0,300})\]\([^()\n]{0,2000}\)\]/g, "[$1]")
            .replace(/!\[([^[\]\n]{0,300})\]\(([^()\s]{0,2000})[^()\n]{0,300}\)/g, picture)
            .replace(/\[([^[\]\n]{1,300})\]\(#[^)\n]{0,300}\)/g, "$1"),
    )
    .join("");
}
const picture = (_all, words, where) => {
  const name = words || where.split("/").pop() || "Picture";
  return /^https?:/i.test(where) ? `[${name}](${where})` : `*Picture: ${name.replaceAll("*", "")}*`;
};

/** Where a link in the file `path` leads: { url } on the web, { file, line } in the worktree, or null: a heading, or something that isn't for a click. */
export function linkOf(href, path) {
  if (/^https?:\/\//i.test(href)) return { url: href };
  const [, place, line] = /^([^?#]*)(?:\?[^#]*)?(?:#L(\d+))?/.exec(href);
  if (!place || /^[a-z][\w+.-]*:/i.test(place) || place.startsWith("//") || place.includes("\\")) return null;
  let to;
  try {
    to = decodeURIComponent(place);
  } catch {
    return null;
  }
  const parts = to.startsWith("/") ? [] : path.split("/").slice(0, -1);
  for (const part of to.split("/")) {
    if (part === "..") {
      if (!parts.length) return null; // it leads out of the worktree
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  return parts.length && !/[\0\\]/.test(to) ? { file: parts.join("/"), line: Number(line) || null } : null;
}
