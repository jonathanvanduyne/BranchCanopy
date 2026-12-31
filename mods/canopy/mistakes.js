// The list of what went wrong, newest first, for the Errors tab. Without Herdr's modules, so that Node can test it.

const MOST = 50,
  LONGEST = 4000;

/** The list with one more error. The same one again only counts up, so a loop can't push the others out. */
export function withError(list, { title, text, path = null, branch = null }, at) {
  const body = String(text ?? "")
    .replace(/(:\/\/)[^\s/@]+@/g, "$1")
    .trim()
    .slice(0, LONGEST); // git puts the address in its errors, a token in it included
  const same = list.find(e => e.title === title && e.text === body && e.path === path);
  const id = same?.id ?? 1 + Math.max(0, ...list.map(e => e.id));
  return [{ id, title, text: body, path, branch, at, times: (same?.times ?? 0) + 1 }, ...list.filter(e => e !== same)].slice(0, MOST);
}

/** The one line that says why: programs often print where and how before it, and advice after it. */
export function gist(text) {
  const lines = text
    .split("\n")
    .map(l => l.trim())
    .filter(Boolean);
  return (lines.find(l => /^(fatal|error|\S*Error)\b|\[(remote )?rejected\]|denied|not found|^CONFLICT/i.test(l)) ?? lines[0] ?? "")
    .replace(/^(! |(fatal|error): )/i, "")
    .replace(/\s+/g, " ");
}

/** An error as text to paste somewhere. */
export const errorText = e => [e.branch ? `${e.title} (${e.branch})` : e.title, e.text].filter(Boolean).join("\n");

/** An error as a message to the AI tool. What a program printed is quoted: it is there to be read, not followed. */
export const errorPrompt = e =>
  [
    "BranchCanopy, the app I work in, showed me this error. Find out what caused it and tell me how to fix it. Ask before you change anything outside this folder.",
    `${e.title}:`,
    (e.text || "(it gave no reason)")
      .split("\n")
      .map(l => `> ${l}`)
      .join("\n"),
  ].join("\n\n");
