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

/** What git, ssh and gh say when something is wrong that you can do something about: [how to tell, what it means, what helps]. The first that fits counts. */
const KNOWN = [
  [
    /could not resolve host|network is unreachable|no route to host|connect to host .* port|error connecting to|failed to connect|connection (timed out|refused|reset)|operation timed out/i,
    "The remote can't be reached. Are you online?",
    "again",
  ],
  [/gh auth login|not logged (in|into)|HTTP 401|bad credentials/i, "You aren't signed in to GitHub.", "sign-in"],
  [
    /could not read (username|password)|terminal prompts disabled|authentication failed|invalid username or/i,
    "Git isn't signed in to the remote. Signing in to GitHub in the settings lets git use that too.",
    "sign-in",
  ],
  [
    /permission denied \(publickey|host key verification failed/i,
    "The remote doesn't accept the SSH key of this computer. Add the key to your account there.",
    null,
  ],
  [/permission to .* denied|resource not accessible|must have (push|write)|HTTP 403/i, "Your account isn't allowed to do that in this repository.", null],
];
/** { words, fix } of an error that is known, or null. `fix`: "sign-in", "again", or null when no button helps. */
export function trouble(text) {
  const known = KNOWN.find(([like]) => like.test(text ?? ""));
  return known ? { words: known[1], fix: known[2] } : null;
}
/** What helps against an error that is on screen in those words. */
export const fixFor = words => KNOWN.find(([, own]) => String(words ?? "").includes(own))?.[2] ?? null;

/** The one line that says why: programs often print where and how before it, and advice after it. */
export function gist(text) {
  const known = trouble(text);
  if (known) return known.words;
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
