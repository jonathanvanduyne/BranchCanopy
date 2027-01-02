// What is said about worktrees, tickets and pull requests. Without Herdr's modules, so that Node can test it.

/** To compare folders: on Windows, Herdr writes them with \ and git with /, and capitals don't count. */
const plain = p => {
  if (!plains.has(p)) {
    if (plains.size > 2000) plains.clear();
    plains.set(p, /^[a-z]:[\\/]|^\\\\/i.test(p) ? p.replaceAll("\\", "/").toLowerCase() : p);
  }
  return plains.get(p);
};
const plains = new Map(); // every card asks for the same few folders at every draw
const inside = (p, dir) => p === dir || p.startsWith(dir + "/");

/** The worktree a folder is in (the deepest wins: worktrees may sit inside the main checkout). */
export const holding = (folder, all) =>
  all.filter(w => folder && inside(plain(folder), plain(w.path))).sort((a, b) => b.path.length - a.path.length)[0] ?? null;

/** What a command starts: "claude" for /usr/local/bin/claude and for C:\Tools\claude.exe. */
export const programName = command =>
  command
    .split(/[\\/]/)
    .pop()
    .replace(/\.(exe|cmd|bat)$/i, "");

const quoted = text => `'${text.replaceAll("'", "'\\''")}'`;
/** Lines for `sh -c` with their arguments written into them. Given apart, Git's sh on Windows would change them: it takes *.md for the files with that name,
 *  and @file for what is in it. MSYS_NO_PATHCONV: nor may it make a Windows path of an argument like /foo. */
export const scriptWith = (lines, args) => `export MSYS_NO_PATHCONV=1; set -- ${args.map(quoted).join(" ")}\n${lines}`;
/** What that sh has to be given to find the same text: it makes \ of \\, except before a " (as in system.py's `shell`). */
export const forGitSh = text => text.replace(/\\+(?![\\"])/g, m => m + m);

/** A long list in parts that fit in a command each: Windows allows about 32,000 characters. */
export function parts(list, most = 200, size = 20000) {
  const out = [];
  let room = 0;
  for (const x of list) {
    if (!out.length || out.at(-1).length >= most || room < x.length + 3) {
      out.push([]);
      room = size;
    }
    out.at(-1).push(x);
    room -= x.length + 3;
  }
  return out;
}

export const ticketName = key => (key.includes("#") ? key.slice(key.indexOf("#")) : key.slice(key.lastIndexOf("/") + 1));
/** A pull request's own pages. Azure DevOps shows its checks and conflicts on the first one. */
export const prPage = (pr, page) => (pr.host !== "azure" ? `${pr.url}/${page}` : page === "files" ? `${pr.url}?_a=files` : pr.url);

const VERDICT = { APPROVED: ["Approved", "positive"], CHANGES_REQUESTED: ["Changes requested", "negative"], REVIEW_REQUIRED: ["Needs review", "info"] };
const CI = {
  SUCCESS: ["Checks pass", "positive"],
  FAILURE: ["Checks fail", "negative"],
  ERROR: ["Checks fail", "negative"],
  PENDING: ["Checks running", "warning"],
  EXPECTED: ["Checks running", "warning"],
};
/** Once everyone who asked for changes is asked to look again, it's their turn: the code host keeps saying "changes requested". */
export function reviewOf(pr) {
  const again = pr.reviewers?.some(r => r.state === "AGAIN") && !pr.reviewers.some(r => r.state === "CHANGES_REQUESTED");
  return pr.review === "CHANGES_REQUESTED" && again ? ["In review again", "info"] : (VERDICT[pr.review] ?? ["No review yet", "muted"]);
}
export const checksOf = pr => CI[pr.ci] ?? ["No checks", "muted"];
/** The one thing to know about a pull request, as [words, theme color]: what blocks it first. */
export function stateOf(pr) {
  if (pr.conflict) return ["Conflicts", "negative"];
  if (checksOf(pr)[1] === "negative") return checksOf(pr);
  if (pr.review === "CHANGES_REQUESTED") return reviewOf(pr);
  if (pr.draft) return ["Draft", "muted"];
  if (checksOf(pr)[1] === "warning") return checksOf(pr);
  return pr.review ? reviewOf(pr) : ["Open", "info"];
}

/** The same as a sentence says it. */
export const since = at => (ago(at) === "now" ? "just now" : `${ago(at)} ago`);
export function ago(iso) {
  const m = Math.max(0, (Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "now" : m < 60 ? `${Math.floor(m)}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

/** A pull request's title without the ticket it starts with: that ticket's own card is right beside it. */
export function bareTitle(title, keys) {
  for (const key of keys) {
    const name = ticketName(key),
      rest = title.trimStart().replace(/^\[/, "");
    if (!rest.toLowerCase().startsWith(name.toLowerCase())) continue;
    const after = rest.slice(name.length),
      bare = after.replace(/^\]?\s*[:\-–—|]?\s*/, "");
    if (bare && !/^[\w]/.test(after)) return bare;
  }
  return title;
}
