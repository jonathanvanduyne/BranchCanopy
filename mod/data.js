// What the parts of Canopy share: which worktree is shown, its color, its pull request, and small drawing helpers.
import { svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { appHome, exec, openOverlay, panes, settings, setShared, shared, spaces } from "herdr";

export const PALETTE = ["#539AFC", "#43D08A", "#E0C285", "#C678DD", "#70E1E8", "#FF8A5C", "#F0719B", "#A3BE5C", "#9A8CFF", "#D0A98F"];
export const PYTHON = "/usr/bin/python3";
export const HERE = () => `${appHome()}/mods/canopy`;
export const DATA = () => `${appHome()}/canopy-data`;
export const CONFIG = () => `${appHome()}/canopy.json`;

const inside = (p, dir) => p === dir || p.startsWith(dir + "/");

/** Every worktree of every configured repo, with its repo's path. */
export const worktrees = () => (shared("canopy.local")?.repos ?? []).flatMap(r => r.worktrees.map(w => ({ ...w, repo: r.path })));

/** The worktree a folder is in (the deepest wins: worktrees may sit inside the main checkout). */
export const holding = (folder, all) => all.filter(w => folder && inside(folder, w.path)).sort((a, b) => b.path.length - a.path.length)[0] ?? null;

/** A space belongs to the worktree it was made in, else to where its first terminal is now. */
export function worktreeOf(space, all, live = panes()) {
  if (!space || space.machine) return null;
  const tabs = new Set(space.tabs.map(t => t.id));
  return holding(space.folder, all) ?? holding(live.find(p => tabs.has(p.tab) && p.cwd)?.cwd, all);
}
export const spaceOf = (w, all = worktrees(), live = panes()) => spaces().find(s => worktreeOf(s, all, live)?.path === w.path);
export const current = (all = worktrees()) => worktreeOf(spaces().find(s => s.active), all);

export const reviews = () => shared("canopy.remote")?.reviews ?? [];
const branchKey = w => `${w.repo}\n${w.branch}`;
/** Whose work a worktree holds, when it isn't yours: the pull request's author, also after it is merged. Null for your own. */
export function ownerOf(w) {
  if (!w?.branch) return null;
  const pr = prOf(w), review = reviews().find(r => r.repo === w.repo && r.branch === w.branch);
  return pr ? (pr.mine === false ? pr.author : null) : review?.author ?? shared("canopy.owners")?.[branchKey(w)] ?? null;
}
/** Remembers the owners, since a merged pull request is no longer in the answer. */
export function keepOwners(all) {
  const before = shared("canopy.owners") ?? {}, now = Object.fromEntries(all.map(w => [branchKey(w), ownerOf(w)]).filter(([, who]) => who));
  if (JSON.stringify(before) !== JSON.stringify(now)) setShared("canopy.owners", now);
}
/** Work of a teammate is silver everywhere: no worktree of yours ever gets that color. */
export const REVIEW = "#C5CCD6", EYE = "mods/canopy/eye.svg";
export const colorOf = w => ownerOf(w) ? REVIEW : PALETTE[(shared("canopy.colors")?.[w?.path] ?? 0) % PALETTE.length];
/** What a window of the selected worktree is outlined in. */
export const frameColor = t => { const w = current(); return w ? colorOf(w) : t.input; };
/** Gives every new worktree the least used color, and keeps it. */
export function assignColors(all) {
  const colors = { ...(shared("canopy.colors") ?? {}) };
  let changed = false;
  for (const w of all) if (colors[w.path] === undefined) {
    const used = PALETTE.map((_, i) => Object.values(colors).filter(c => c === i).length);
    colors[w.path] = used.indexOf(Math.min(...used));
    changed = true;
  }
  if (changed) setShared("canopy.colors", colors);
}

export const prs = () => shared("canopy.remote")?.prs ?? [];
export const prOf = w => (w?.branch && prs().find(p => p.repo === w.repo && p.branch === w.branch)) || null;
export const ticketOf = key => shared("canopy.tickets")?.[key] ?? null;
export const needsOf = (pr, tickets) => (pr?.needs.length ?? 0) + tickets.reduce((n, k) => n + (ticketOf(k)?.needs?.length ?? 0), 0);
/** Where tickets live. The key of a GitHub issue is "owner/repo#123", of an Azure DevOps work item "organization/project#123". */
export const tracker = () => { const c = shared("canopy.config"); return ["jira", "github", "azure", "none"].includes(c?.tickets) ? c.tickets : c?.jira?.site ? "jira" : "none"; };
export const trackerName = () => ({ github: "GitHub", azure: "Azure DevOps" })[tracker()] ?? "Jira";
/** What it calls a ticket. */
export const ticketWord = () => ({ github: "GitHub issue", azure: "Azure DevOps work item", none: "Task" })[tracker()] ?? "Jira ticket";
export const ticketName = key => key.includes("#") ? key.slice(key.indexOf("#")) : key;
export const ticketUrl = key => key.includes("#") ? tracker() === "azure" ? `https://dev.azure.com/${key.slice(0, key.lastIndexOf("#")).split("/").map(encodeURIComponent).join("/")}/_workitems/edit/${key.slice(key.lastIndexOf("#") + 1)}` : `https://github.com/${key.replace("#", "/issues/")}` : `${(shared("canopy.config")?.jira?.site ?? "").replace(/\/$/, "")}/browse/${key}`;

/** The code host of a repo, as people call it. */
export const HOSTS = { github: "GitHub", azure: "Azure DevOps" };
export const hostName = repo => HOSTS[shared("canopy.local")?.repos?.find(r => r.path === repo)?.host] ?? "the remote";
/** A pull request's own pages. Azure DevOps shows its checks and conflicts on the first one. */
export const prPage = (pr, page) => pr.host !== "azure" ? `${pr.url}/${page}` : page === "files" ? `${pr.url}?_a=files` : pr.url;

/** Opens a web page in the default browser. Nothing but http(s) gets through: links come from pull requests and tickets. */
export function openUrl(url) {
  if (/^https?:\/\/[^\s]+$/i.test(url ?? "")) exec("/usr/bin/open", [url]).catch(() => null);
}
/** The one slow thing going on: {id, kind: "create"|"open"|"remove", state: "asked"|"running"|"failed", steps, …}. The strip runs it
 *  (jobs.js), so it survives its dialog. While it runs, nothing in Canopy that goes through `press` reacts. */
export const job = () => shared("canopy.job") ?? null;
export const busy = () => ["asked", "running"].includes(job()?.state);
export function startJob(spec) {
  if (busy()) return null;
  const id = `${Date.now()}-${Math.random()}`;
  setShared("canopy.job", { ...spec, id, state: "asked", steps: [], at: Date.now() });
  return id;
}
/** Opens a worktree in a new space, behind a small dialog that shows how far it is. */
export function openWorktree(w) {
  const name = w.branch ?? w.path.split("/").pop();
  if (startJob({ kind: "open", path: w.path, name, argv: argv() })) openOverlay({ mod: "canopy", kind: "dialog", modal: true, width: 420, height: 190, props: { part: "progress" } });
}
export const removeWorktree = w => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 500, height: 720, props: { part: "remove", repo: w.repo, path: w.path } });

/** What is known about a worktree's dev stack (stack.py), or null when it can't have one. */
export const stackOf = w => shared("canopy.stacks")?.stacks?.[w?.path] ?? null;
export const openStack = w => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 500, height: 640, props: { part: "stack", path: w.path } });

export const openReviews = () => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 760, height: 560, props: { part: "reviews" } });

/** The AI tools Canopy knows. Any other command works too: it is taken to accept its first message as an argument, as most do. */
export const AGENTS = {
  claude: { name: "Claude", title: "Claude Code", color: "#E08B6D", icon: "icons/claude.svg" },
  codex: { name: "Codex", title: "Codex", color: "#7FB8A4", icon: "icons/agent.svg" },
  gemini: { name: "Gemini", title: "Gemini CLI", color: "#7BA7F7", icon: "icons/gemini.svg", ask: ["-i"] },
};
export const argv = () => { const a = shared("canopy.config")?.agent; return a?.length ? a : ["claude"]; };
export function agentOf() {
  const n = argv()[0].split("/").pop();
  return AGENTS[n] ?? { name: n[0].toUpperCase() + n.slice(1), color: "#E08B6D", icon: "icons/agent.svg" };
}
export const agentName = () => agentOf().name;
/** The command that starts a chat with `text` as its first message, and stays open. */
export const argvWith = text => [...argv(), ...(agentOf().ask ?? []), text];

export const openSetup = () => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 600, height: 760, props: { part: "setup" } });

/** The dialog for a new worktree: from a ticket, or for `branch` (a pull request that isn't checked out yet). */
export const newWorktree = (repo, branch) => openOverlay({ mod: "canopy", kind: "dialog", modal: true, width: 540, height: branch ? 250 : 452, props: { part: "new", repo, ...(branch ? { branch } : {}) } });

/** The file the viewer shows, kept per worktree. mode: "file" or "diff". */
export const opened = root => shared("canopy.open")?.[root] ?? null;
export const openFile = (root, path, mode = "file", line = null) => setShared("canopy.open", { ...(shared("canopy.open") ?? {}), [root]: { path, mode, line, at: Date.now() } });

/** Edits in the viewer that aren't saved yet, by the file's full path: {base: the file they started from, text}. */
export const drafts = () => shared("canopy.drafts") ?? {};
export function keepDraft(full, draft) {
  const { [full]: before, ...rest } = drafts();
  if (draft ? before?.text !== draft.text || before.base !== draft.base : before) setShared("canopy.drafts", draft ? { ...rest, [full]: draft } : rest);
}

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

export const zoomed = size => ({ w: size.width / (settings().zoom || 1), h: size.height / (settings().zoom || 1) });

export function ago(iso) {
  const m = Math.max(0, (Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "now" : m < 60 ? `${Math.floor(m)}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

export const chip = (text, color, t) => h_flex().flex_none().h(18).px(6).items_center().rounded(5).bg(color + "22").text_size(10.5).text_color(color).whitespace_nowrap().child(text);
/** A clickable that never starts a window drag or a text selection, and does nothing while a worktree is being opened or removed. */
export const press = (el, fn) => el.cursor_pointer().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((e, cx) => { if (busy()) return; fn(e, cx); cx.notify(); });
/** Icons come from the shipped window chrome mod. */
export const icon = (name, size, color) => svg(name.includes("/") ? name : `mods/workspace-chrome/${name}.svg`).size(size).flex_none().text_color(color);
export const MARK = { A: "done", M: "working", D: "blocked", U: "blocked" }; // git status letter -> theme color
export const mono = () => settings().font_family ?? "JetBrains Mono";
