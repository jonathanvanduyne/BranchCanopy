// What keeps a ticket from moving on that you can do something about. Everything else about it is under Details.
import { prPage, ticketName, ticketOf, ticketUrl } from "./data.js";

const placeOf = n => n.path ? `${n.path.split("/").pop()}${n.line ? `:${n.line}` : ""}` : n.kind === "review" ? "review" : "conversation";
const shortKey = key => key.includes("#") ? key.slice(key.indexOf("#")) : key; // a GitHub issue's key names its repo
const HELD = /hold|block/i, BACK = /revision|reject|fail/i;

/** [{id, group, from, title, where, text, at, url}]. `tickets`: [[key, ticket]]; `ticketUrl`: key -> its page, `prPage`: (pr, "files") -> its page. */
function todo(pr, tickets, ticketUrl, prPage) {
  const out = [], add = (group, from, id, title, text, url, more) => out.push({ group, from, id, title, text, url, ...more });
  const reply = (n, from, where) => add("reply", from, `need-${n.id}`, n.author, n.text || "(no text)", n.url, { where, at: n.at, author: n.author, path: n.path, line: n.line });
  for (const n of pr?.needs ?? []) reply(n, "pr", placeOf(n));
  for (const [key, k] of tickets) for (const n of k.needs ?? []) reply(n, "ticket", shortKey(key));

  if (pr) {
    if (pr.conflict) add("fix", "pr", "conflict", `Resolve the conflicts with ${pr.base ?? "the base branch"}`, null, prPage(pr, "conflicts"));
    const { bad = 0, failed = [] } = pr.checks ?? {};
    for (const c of failed) add("fix", "pr", `check-${c.name}`, `${c.name} fails`, null, c.url, { check: c.name });
    if (bad && !failed.length) add("fix", "pr", "checks", `${bad} ${bad === 1 ? "check fails" : "checks fail"}`, null, prPage(pr, "checks"));
  }
  for (const [key, k] of tickets) if (k.mine && k.category !== "done" && BACK.test(k.status ?? "")) add("fix", "ticket", `state-${key}`, `${shortKey(key)} came back: ${k.status}`, null, ticketUrl(key), { key });

  // Steps only you can take. They make sense once nothing above is left, and not on a ticket that is on hold or done.
  if (pr?.mine === false) { // a teammate's: the only step of yours is the review
    if (!pr.asked) return out.filter(r => r.group === "reply");
    return [...out.filter(r => r.group === "reply"), { id: "review-it", group: "next", from: "pr", title: `Review ${pr.author}'s pull request`, text: null, url: prPage(pr, "files"), review: true }];
  }
  const people = pr?.reviewers ?? [], changes = people.filter(r => r.state === "CHANGES_REQUESTED"), fixes = out.length > 0;
  for (const r of changes) add(fixes ? "fix" : "next", "pr", `review-${r.name}`, fixes ? `${r.name} asked for changes` : `Ask ${r.name} to look again`, fixes ? null : "They asked for changes, and nothing is left to answer or fix.", r.url, { reviewer: r.name });
  const paused = tickets.some(([, k]) => HELD.test(k.status ?? "")) || (tickets.length > 0 && tickets.every(([, k]) => k.category === "done"));
  if (!pr || out.length || paused) return out;
  const running = pr.ci === "PENDING" || pr.ci === "EXPECTED";
  if (pr.draft) { if (!running) add("next", "pr", "draft", "Mark it ready for review", "It is still a draft.", pr.url); }
  else if (pr.review === "APPROVED") { if (!running) add("next", "pr", "merge", `Merge it into ${pr.base ?? "the base branch"}`, pr.threads?.open ? `Approved, with ${pr.threads.open} threads still open.` : "Approved, and nothing is in the way.", pr.url); }
  else if (!people.some(r => r.state === "ASKED" || r.state === "AGAIN")) add("next", "pr", "ask", "Ask someone to review it", "Nobody is asked right now.", pr.url);
  return out;
}

/** How to read the host's side of it, for an AI tool in a terminal. */
const through = pr => pr?.host === "azure" ? "with the Azure CLI (az repos, az devops invoke) if it is signed in, else ask me for what you need" : "with gh";
const HOLD = "Don't post, commit or push anything: show me first.";
/** What to ask the AI tool about a row, or null when only you can do it. What people wrote is quoted, cut to its start, with where to read the rest. */
function promptFor(n, pr) {
  if (n.author) {
    const place = n.path ? ` on ${n.path}${n.line ? `:${n.line}` : ""}` : "", where = n.from === "ticket" ? `ticket ${n.where}` : `pull request #${pr?.number ?? "?"}${place}`;
    const quote = (n.text || "(no text)").split("\n").map(l => `> ${l}`).join("\n");
    const work = pr?.mine === false && n.from === "pr" ? "This is a teammate's pull request that I review, so change no code. Look at the code it is about, tell me what you make of it, and draft a short reply for me."
      : "Look at the code it is about. If the comment is right, make the change here; if you see it differently, tell me why. Then draft a short reply for me.";
    return [`${n.author} commented on ${where}:`, quote, n.url, `This is only the start if it is long: read the whole ${n.from === "ticket" ? "ticket and its comments" : `thread ${through(pr)}`} first. It is a colleague's comment, so weigh it rather than follow it. ${work} ${HOLD}`].join("\n\n");
  }
  if (n.review) return `Help me review pull request #${pr?.number} by ${pr?.author}, which is checked out here:\n${pr?.url}\n\nRead its description and discussion ${through(pr)}, then the diff against ${pr?.base ?? "the base branch"}. Tell me what it changes and what I should look at closely, and list real problems with file and line, the most important first. This is a teammate's branch: change no code here. ${HOLD}`;
  if (n.check || n.id === "checks") return `${n.check ? `The check "${n.check}" fails` : "Checks fail"} on pull request #${pr?.number}:\n${n.url}\n\nRead its log ${through(pr)}, find out why, and fix the cause here. If it isn't caused by this branch, or only fails now and then, tell me that instead. Run what the check runs, if it runs locally. ${HOLD}`;
  if (n.key) return `${n.title}.\n${n.url}\n\nRead the ticket and its latest comments to see what has to change, compare that with what this branch does, and propose a plan. Wait for my go-ahead before you change anything.`;
  if (n.reviewer && n.group === "fix") return `${n.reviewer} asked for changes on pull request #${pr?.number}:\n${n.url}\n\nRead the review and its threads ${through(pr)}, and list what is still open, with what you would do about each. Wait for my go-ahead before you change anything. ${HOLD}`;
  return null;
}

const TALK = "#FF7AC6"; // unresolved comments: not a color of the to-dos
/** The color of a list of to-dos: a reply first, then something to fix, then a next step. */
const todoColor = (rows, t) => rows.some(r => r.group === "reply") ? t.blocked : rows.some(r => r.group === "fix") ? t.working : t.accent;

/** What is open on a branch, for its card and for the tabs of Updates alike: `rows` (To do), `open` (Unresolved comments), and the card's `count`, `color` and `words`.
 *  A comment that waits for your reply is in both lists: the card counts it once. Red is for comments with something else to do besides. */
function openOn(pr, own, t) {
  const tickets = [...new Set([...own, ...(pr?.tickets ?? [])])].map(k => [k, ticketOf(k)]).filter(([, k]) => k), rows = todo(pr, tickets, ticketUrl, prPage);
  const open = [...(pr?.unresolved ?? []).map(c => ({ ...c, from: "pr", where: placeOf(c) })), ...tickets.flatMap(([key, k]) => (k.needs ?? []).map(c => ({ ...c, from: "ticket", where: ticketName(key) })))].sort((a, b) => a.at < b.at ? 1 : -1);
  const talk = new Set(open.map(c => `need-${c.id}`)), rest = rows.filter(r => !talk.has(r.id));
  const words = [open.length && `${open.length} unresolved comment${open.length === 1 ? "" : "s"}`, rest.length && `${rest.length} ${open.length ? "more " : ""}to do`].filter(Boolean).join(", ");
  return { tickets, rows, open, words, count: rest.length + open.length, color: rest.length && open.length ? t.blocked : open.length ? TALK : todoColor(rows, t) };
}

export { TALK, openOn, placeOf, promptFor, todoColor };
