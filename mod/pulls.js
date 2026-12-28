// What is said about worktrees, tickets and pull requests. Without Herdr's modules, so that Node can test it.

const inside = (p, dir) => p === dir || p.startsWith(dir + "/");

/** The worktree a folder is in (the deepest wins: worktrees may sit inside the main checkout). */
export const holding = (folder, all) => all.filter(w => folder && inside(folder, w.path)).sort((a, b) => b.path.length - a.path.length)[0] ?? null;

export const ticketName = key => key.includes("#") ? key.slice(key.indexOf("#")) : key;
/** A pull request's own pages. Azure DevOps shows its checks and conflicts on the first one. */
export const prPage = (pr, page) => pr.host !== "azure" ? `${pr.url}/${page}` : page === "files" ? `${pr.url}?_a=files` : pr.url;

const VERDICT = { APPROVED: ["Approved", "done"], CHANGES_REQUESTED: ["Changes requested", "blocked"], REVIEW_REQUIRED: ["Needs review", "accent"] };
const CI = { SUCCESS: ["Checks pass", "done"], FAILURE: ["Checks fail", "blocked"], ERROR: ["Checks fail", "blocked"], PENDING: ["Checks running", "working"], EXPECTED: ["Checks running", "working"] };
/** Once everyone who asked for changes is asked to look again, it's their turn: the code host keeps saying "changes requested". */
export function reviewOf(pr) {
  const again = pr.reviewers?.some(r => r.state === "AGAIN") && !pr.reviewers.some(r => r.state === "CHANGES_REQUESTED");
  return pr.review === "CHANGES_REQUESTED" && again ? ["In review again", "accent"] : VERDICT[pr.review] ?? ["No review yet", "muted"];
}
export const checksOf = pr => CI[pr.ci] ?? ["No checks", "muted"];
/** The one thing to know about a pull request, as [words, theme color]: what blocks it first. */
export function stateOf(pr) {
  if (pr.conflict) return ["Conflicts", "blocked"];
  if (checksOf(pr)[1] === "blocked") return checksOf(pr);
  if (pr.review === "CHANGES_REQUESTED") return reviewOf(pr);
  if (pr.draft) return ["Draft", "muted"];
  if (checksOf(pr)[1] === "working") return checksOf(pr);
  return pr.review ? reviewOf(pr) : ["Open", "accent"];
}

export function ago(iso) {
  const m = Math.max(0, (Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "now" : m < 60 ? `${Math.floor(m)}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}
