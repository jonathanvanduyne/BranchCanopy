// What the parts of BranchCanopy share: which worktree is shown, its color, its pull request, and small drawing helpers.
import { svg } from "gpui-kit";
import { appHome, exec, notify, openOverlay, panes, readTextFile, run, settings, spaces, window, writeTextFile } from "herdr";
import { INK, themeOf } from "./colors.js";
import { DEFAULTS, DENSITY, NOTE_FONTS } from "./defaults.js";
import { bring } from "./islands.js";
import { kept, once } from "./kept.js";
import { isMarkdown } from "./markdown.js";
import { trouble, withError } from "./mistakes.js";
import { ordered } from "./order.js";
import { themeWith, worktreeColors } from "./palette.js";
import { ago, checksOf, forGitSh, holding, prPage, programName, reviewOf, scriptWith, since, stateOf, ticketName } from "./pulls.js";
import { PYTHON, SH } from "./runtime.js";
import { trackerOf } from "./start.js";
import { decide, isAside, pruned, signs } from "./stuck.js";
import { HEIGHT } from "./sizes.js";
import { openIn } from "./todo.js";

export { ago, checksOf, holding, prPage, programName, reviewOf, since, stateOf, ticketName };

export const HERE = () => `${appHome()}/mods/canopy`;
export const DATA = () => `${appHome()}/canopy-data`;
export const CONFIG = () => `${appHome()}/canopy.json`;

/** The few things that look or work differently from one system to another here. In Python, that is system.py. */
export const onWindows = () => window()?.platform === "windows";
export const onMac = () => window()?.platform === "macos";

/** An element in a sticky note's font. One that isn't on this computer shows as the window's own. */
export function inNoteFont(el, id = prefers("note_font")) {
  const family = id === "handwritten" ? (onWindows() ? "Segoe Print" : onMac() ? "Noteworthy" : "Comic Neue") : NOTE_FONTS[id]?.[1];
  return family ? el.font_family(family) : el;
}

/** The command that runs one of BranchCanopy's Python files. utf8: Windows would read and print in a code page of its own. */
export const python = (file, args) => [PYTHON, "-X", "utf8", `${HERE()}/${file}`, ...args];
/** The ones that talk to the code host. */
const REMOTE = new Set(["status.py", "branch.py", "worktree.py", "source.py", "issues.py", "history.py"]);
/** Runs one: `file mode [config] [data] ...`. Returns what it prints; what it complains about is thrown. */
export async function tool(file, args, timeout, { config = false, data = config } = {}) {
  const [mode, ...rest] = args,
    [program, ...all] = python(file, [mode, ...(config ? [CONFIG()] : []), ...(data ? [DATA()] : []), ...rest]);
  const r = await exec(program, all, { timeout });
  if (r.code !== 0) {
    const all = r.stderr.trim(),
      last = all.split("\n").pop(),
      known = REMOTE.has(file) ? trouble(all) : null; // the others run your own commands, whose errors are about something else
    throw Object.assign(new Error(known?.words ?? (last.replace(/^[\w.]*(Error|Exception): /, "") || "That didn't work")), {
      fix: known?.fix,
      full: all.startsWith("Traceback") ? last : all, // for the Errors tab
    });
  }
  return JSON.parse(r.stdout);
}
/** Runs a few lines of shell in a folder; they find `args` as $1, $2… */
export function script(lines, args, options) {
  const text = scriptWith(lines, args);
  return exec(SH, ["-c", onWindows() ? forGitSh(text) : text], options);
}

/** Every worktree of every configured repo, with its repo's path. */
export const worktrees = () => once("worktrees", () => (kept.local.get()?.repos ?? []).flatMap(r => r.worktrees.map(w => ({ ...w, repo: r.path }))));

/** The folders of the repositories in the settings. */
export const repositories = () => kept.config.get()?.repos ?? [];
/** What a part of the window says while there is nothing it could show. The viewer has the steps to change that. */
export const nothingYet = (words = "Files and changes show here once you open a worktree") =>
  kept.config.get()?.repos?.length ? words : "No repositories yet";

/** A space belongs to the worktree it was made in, else to where its first terminal is now. */
export function worktreeOf(space, all, live = panes()) {
  if (!space || space.machine) return null;
  const tabs = new Set(space.tabs.map(t => t.id));
  return holding(space.folder, all) ?? holding(live.find(p => tabs.has(p.tab) && p.cwd)?.cwd, all);
}
/** The first space of every worktree that has one, by its path. */
const spacesOf = (all, live) => {
  const found = new Map();
  for (const s of spaces()) {
    const path = worktreeOf(s, all, live)?.path;
    if (path && !found.has(path)) found.set(path, s);
  }
  return found;
};
export const spaceOf = (w, all = null) => (all ? spacesOf(all, panes()) : once("spaces", () => spacesOf(worktrees(), panes()))).get(w.path);
const currentIn = all =>
  worktreeOf(
    spaces().find(s => s.active),
    all,
  );
export const current = (all = null) => (all ? currentIn(all) : once("current", () => currentIn(worktrees())));

export const reviews = () => kept.remote.get()?.reviews ?? [];
const branchKey = w => `${w.repo}\n${w.branch}`;
/** Whose work a worktree holds, when it isn't yours: the pull request's author, also after it is merged. Null for your own. */
export function ownerOf(w) {
  if (!w) return null;
  if (!w.branch) {
    const at = headOf(w);
    return at && !at.mine ? at.author : null;
  }
  const pr = prOf(w),
    review = reviews().find(r => r.repo === w.repo && r.branch === w.branch);
  return pr
    ? pr.mine === false
      ? pr.author
      : null
    : (review?.author ?? (endedOf(w)?.mine === false ? endedOf(w).author : null) ?? kept.owners.get()?.[branchKey(w)] ?? null);
}
/** Is it on no branch, and nobody knows whose commit it is? It is treated as yours, but the AI tool doesn't start there by itself. */
export const unsure = w => Boolean(w && !w.branch && !headOf(w) && kept.local.get()?.repos?.find(r => r.path === w.repo)?.slug);
/** Does the AI tool wait there for you to say so? */
export const waitsForYou = w => Boolean(ownerOf(w)) || unsure(w);
/** Whose work it is when it isn't yours, in words, or null. */
export const whoseIs = w => ownerOf(w) ?? (unsure(w) ? "somebody" : null);
/** Remembers the owners, since a merged pull request is no longer in the answer. */
export function keepOwners(all) {
  const before = kept.owners.get() ?? {},
    now = Object.fromEntries(
      all
        .filter(w => w.branch)
        .map(w => [branchKey(w), ownerOf(w)])
        .filter(([, who]) => who),
    );
  if (JSON.stringify(before) !== JSON.stringify(now)) kept.owners.set(now);
}
/** Work of a teammate is silver everywhere: no worktree of yours ever gets that color. */
export const EYE = "mods/canopy/eye.svg";
/** A preference from the settings, or what it is until someone sets it. */
export const prefers = key => kept.config.get()?.[key] ?? DEFAULTS[key];
/** The height of a row in a list, which is `normal` high in between. */
export const rowOf = normal => Math.round(normal * (DENSITY[prefers("density")]?.[1] ?? 1));
/** Should things move? Not when you or your system say no. */
export const moves = () => {
  const how = prefers("motion");
  return how === "system" ? !kept.looks.get()?.still : how !== "less";
};
/** The settings' own color, which gives way to a palette of yours. */
export const setupColor = t => (kept.config.get()?.palette ? t.accent : INK.setup);

/** The colors for worktrees: those of your palette, if you chose one. */
const palette = () => worktreeColors(kept.config.get());
const at = i => {
  const all = palette();
  return all[i % all.length];
};
/** The color after the one a worktree has. */
const nextColor = w => ((kept.colors.get()?.[w.path] ?? 0) + 1) % palette().length;
export const colorOf = w => (ownerOf(w) ? INK.review : at(kept.colors.get()?.[w?.path] ?? 0));
/** What a window of the selected worktree is outlined in. */
export const frameColor = t => {
  const w = current();
  return w && !isHome(w) && prefers("colored_frames") ? colorOf(w) : t.input;
};
/** The next color for a worktree, when you click its dot. */
export const recolor = w => kept.colors.set({ ...kept.colors.get(), [w.path]: nextColor(w) });
/** After it is removed: another one may get its color, and its folder. */
export function forgetColor(path) {
  const { [path]: _free, ...rest } = kept.colors.get() ?? {};
  kept.colors.set(rest);
  for (const what of ["pr", "commit"]) keepUnsent(`${what} ${path}`, null);
  keepWords(path, null);
}
/** What you wrote that a worktree is for, when it was made without a ticket. */
export const wordsOf = w => kept.words.get()?.[w?.path] ?? null;
export function keepWords(path, words) {
  const { [path]: before, ...rest } = kept.words.get() ?? {};
  if (words || before) kept.words.set(words ? { ...rest, [path]: words } : rest);
}
/** Gives every new worktree a color, and keeps it: one that no other worktree of its repository has, then one that none of the open ones has, then the least
 * used one. */
export function assignColors(all) {
  const colors = { ...(kept.colors.get() ?? {}) };
  let changed = false;
  const open = spacesOf(all, panes());
  for (const w of all)
    if (colors[w.path] === undefined && !isHome(w)) {
      const n = palette().length,
        near = all.filter(o => colors[o.path] !== undefined).map(o => ({ at: colors[o.path] % n, cost: o.repo === w.repo ? 1e6 : open.has(o.path) ? 1e3 : 0 })),
        costs = palette().map(
          (_, i) => Object.values(colors).filter(c => c % n === i).length + near.filter(o => o.at === i).reduce((sum, o) => sum + o.cost, 0),
        );
      colors[w.path] = costs.indexOf(Math.min(...costs));
      changed = true;
    }
  if (changed) kept.colors.set(colors);
}

/** Writes the theme from the settings, in the colors of your palette if you chose one. Herdr takes it over by itself. An update brings BranchCanopy's own
 * back, so this runs at every start. */
export async function keepTheme(saved) {
  const settings = { ...saved, dark: kept.looks.get()?.dark ?? true };
  const file = `${appHome()}/themes/branchcanopy.json`,
    [base, now] = await Promise.all([readTextFile(`${HERE()}/${themeOf(settings).file}`), readTextFile(file)]);
  if (base === null) return;
  const accent = settings?.palette?.accent,
    text = accent ? JSON.stringify(themeWith(JSON.parse(base), settings.palette), null, 2) + "\n" : base;
  if (text !== now) await writeTextFile(file, text, now);
}

/** Writes the fonts and the size of the chat's text into the layout's file, where Herdr takes them from. An update brings a new file, so this runs at every
 * start too. What is empty is what Herdr itself is set to. */
export async function keepFonts(settings) {
  const file = `${appHome()}/layouts/BranchCanopy.json`,
    text = await readTextFile(file);
  if (text === null) return;
  const { ui_font: _ui, font: _font, font_size: _size, ...layout } = JSON.parse(text),
    want = key => settings?.[key] || undefined,
    now = JSON.stringify({ ...layout, ui_font: want("font"), font: want("code_font"), font_size: want("chat_size") }, null, 2) + "\n";
  if (JSON.stringify(JSON.parse(now)) !== JSON.stringify(JSON.parse(text))) await writeTextFile(file, now, text);
}

export const prs = () => kept.remote.get()?.prs ?? [];
/** Was its code host asked about pull requests yet? Before that, having none says nothing. */
export const lookedAt = repo => {
  const at = kept.remote.get();
  return Boolean(at) && (at.repos?.includes(repo) ?? true);
};
/** The pull request that a worktree's commit is of, while it is on no branch: { number, title, url, branch, author, mine, state }. */
export const headOf = w => (w && !w.branch && kept.remote.get()?.heads?.find(h => h.repo === w.repo && h.commit === w.head)) || null;
export const prOf = w => (w && prs().find(p => p.repo === w.repo && (w.branch ? p.branch === w.branch : p.number === headOf(w)?.number))) || null;
/** Its pull request that is merged or closed, as long as there is no open one: { number, state, later, … }. `later`: how many commits came after that. */
export const endedOf = w => (w?.branch && !prOf(w) && kept.remote.get()?.ended?.find(e => e.repo === w.repo && e.branch === w.branch)) || null;
/** What is new in a teammate's pull request since you reviewed it, or null. */
export const sinceOf = w => prOf(w)?.since ?? (w?.branch && reviews().find(r => r.repo === w.repo && r.branch === w.branch)?.since) ?? null;
export const ticketOf = key => kept.tickets.get()?.[key] ?? null;
export const needsOf = (pr, tickets) => (pr?.needs.length ?? 0) + tickets.reduce((n, k) => n + (ticketOf(k)?.needs?.length ?? 0), 0);
/** Where tickets live. The key of a GitHub issue is "owner/repo#123", of an Azure DevOps work item "organization/project#123". */
export const tracker = () => trackerOf(kept.config.get());
export const trackerName = () => ({ github: "GitHub", azure: "Azure DevOps" })[tracker()] ?? "Jira";
/** What it calls a ticket. */
export const ticketWord = () => ({ github: "GitHub issue", azure: "Azure DevOps work item", none: "Task" })[tracker()] ?? "Jira ticket";
export const ticketUrl = key =>
  key.includes("#")
    ? tracker() === "azure"
      ? `https://dev.azure.com/${key.slice(0, key.lastIndexOf("#")).split("/").map(encodeURIComponent).join("/")}/_workitems/edit/${key.slice(key.lastIndexOf("#") + 1)}`
      : `https://github.com/${key.replace("#", "/issues/")}`
    : key.includes("/")
      ? `https://${key.replace("/", "/browse/")}`
      : `${(kept.config.get()?.jira?.site ?? "").replace(/\/$/, "")}/browse/${key}`;

/** The code host of a repo, as people call it. */
export const HOSTS = { github: "GitHub", azure: "Azure DevOps" };
export const hostName = repo => HOSTS[kept.local.get()?.repos?.find(r => r.path === repo)?.host] ?? "the remote";
/** Is it on its repository's default branch? A clone may not know which that is: then main and master count. */
export function isDefault(w) {
  const name = kept.local.get()?.repos?.find(r => r.path === w.repo)?.default;
  return name ? w.branch === name : /^(main|master)$/.test(w.branch ?? "");
}
/** A repository's main checkout while it is on the default branch: worktrees are made from it, and nobody works in it. So it has no card. On another branch it
 * is work like any other. */
export const isHome = w => Boolean(w?.main) && isDefault(w);
/** What a worktree is called: its branch. On no branch it is the pull request that it shows, or else its folder. */
export function nameOf(w) {
  const at = headOf(w);
  return w.branch ?? (at ? `#${at.number} ${at.branch}` : w.path.split(/[\\/]/).pop());
}
/** The name of a worktree's repository, or a pull request's, while there are several: with only one it says nothing. Otherwise null. */
export function repoOf(w) {
  const all = kept.local.get()?.repos ?? [];
  return w?.repo && all.length > 1 ? (all.find(r => r.path === w.repo)?.name ?? w.repo.split("/").pop()) : null;
}
/** How the header shows several repositories (REPO_HEADERS in defaults.js), or null with only one. */
export const repoHeader = () => ((kept.local.get()?.repos ?? []).length > 1 ? prefers("repo_header") : null);
/** How high the header is, with the line under it. layout.json has it for one row. */
export const headerHeight = () => HEIGHT.header + 1 + (repoHeader() === "rows" ? HEIGHT.second : 0);
/** What it is called where nothing around it says of which repository it is. */
export const fullName = w => (repoOf(w) ? `${nameOf(w)} in ${repoOf(w)}` : nameOf(w));
/** `nameOf`, in a main checkout with its repository when there are several. */
export const titleOf = w => (w.main && repoOf(w) ? `${repoOf(w)} ${w.branch ?? ""}` : nameOf(w));
/** These worktrees, all of one repository, in the order of their cards: see order.js. */
export const inOrder = all =>
  ordered(all.map(w => ({ w, tickets: w.tickets, owner: ownerOf(w), ended: endedOf(w), number: headOf(w)?.number, title: nameOf(w) }))).map(c => c.w);
/** What is open on a branch with these tickets, and with the ones of its pull request: see `openIn`. */
export const openOn = (pr, own, t) =>
  openIn(
    pr,
    [...new Set([...own, ...(pr?.tickets ?? [])])].map(k => [k, ticketOf(k)]).filter(([, k]) => k),
    ticketUrl,
    t,
  );

/** Why a worktree can't move on: see stuck.js. A default branch is never stuck. */
export function signsOf(w) {
  if (isDefault(w)) return [];
  const pr = prOf(w),
    tickets = [...new Set([...(w.tickets ?? []), ...(pr?.tickets ?? [])])].map(k => [k, ticketOf(k)]).filter(([, k]) => k);
  return signs(w, pr, tickets, { labels: prefers("stuck_labels"), days: prefers("stale_days"), ticketUrl });
}
/** Is it on hold? That only takes its card out of the header: everything else still works on it, and still tells you. */
export const asideOf = w => isAside(kept.aside.get(), w);
export const setAside = (w, aside) => kept.aside.set(decide(kept.aside.get(), w, aside));
/** Puts a worktree on hold. If you are in it, the window goes to another one that is open: the card of the one you are in always shows. */
export function hold(w) {
  const all = worktrees(),
    here = current(all)?.path === w.path;
  setAside(w, true);
  const next =
    here &&
    all
      .filter(o => o.path !== w.path && !asideOf(o) && !isHome(o))
      .map(o => spaceOf(o, all))
      .find(Boolean);
  if (next) run("space.select", { id: next.id });
}
/** After a look at the worktrees. When a repository couldn't be read, its worktrees aren't gone. */
export function tidyAside() {
  const all = kept.aside.get(),
    repos = kept.local.get()?.repos ?? [];
  if (!all || repos.some(r => r.error)) return;
  const left = pruned(
    all,
    worktrees(),
    repos.map(r => r.path),
  );
  if (JSON.stringify(left) !== JSON.stringify(all)) kept.aside.set(left);
}
/** Since when its chat is finished and waits for your next message, or null. */
export const turnOf = w => kept.turns.get()?.[w?.path] ?? null;
/** Does it need you? The one rule for that: for the first screen, the button for the hidden cards, and On hold. A comment to answer or something else to do, a
 * question of the AI tool, a chat that is finished, or a pull request that changed since your review. */
export const needsYou = (w, has = needsOf(prOf(w), w.tickets ?? [])) => has > 0 || spaceOf(w)?.status === "blocked" || Boolean(turnOf(w) || sinceOf(w));
/** Your open pull requests that aren't checked out here. */
export const loosePrs = (all = worktrees()) => prs().filter(p => p.mine !== false && !all.some(w => w.repo === p.repo && w.branch === p.branch));
/** Teammates' pull requests that wait for your review and aren't checked out here. */
export const unreadReviews = (all = worktrees()) =>
  reviews().filter(r => !all.some(w => w.repo === r.repo && (w.branch ? w.branch === r.branch : headOf(w)?.number === r.number)));
/** Takes that mark off, when you have seen it and nothing is left to say. */
export function dropTurn(path) {
  const { [path]: was, ...rest } = kept.turns.get() ?? {};
  if (was) kept.turns.set(rest);
}

/** Opens a web page in the default browser. Nothing but http(s) gets through: links come from pull requests and tickets. */
export function openUrl(cx, url) {
  if (/^https?:\/\/[^\s]+$/i.test(url ?? "")) cx.open_url(url);
}
/** The one slow thing going on: {id, kind: "create"|"open"|"remove", state: "asked"|"running"|"failed", steps, …}. The strip runs it
 *  (jobs.js), so it survives its dialog. While it runs, nothing in BranchCanopy that goes through `press` reacts. */
export const job = () => kept.job.get() ?? null;
export const busy = () => ["asked", "running"].includes(job()?.state);
/** Has the worktree that is being made taken back. It only asks: jobs.js does it, and the dialog shows it. */
export function cancelJob() {
  const j = job();
  if (busy() && j.kind === "create" && !j.cancel) kept.job.set({ ...j, cancel: true });
}
export function startJob(spec) {
  if (busy()) return null;
  const id = `${Date.now()}-${Math.random()}`;
  kept.job.set({ ...spec, id, state: "asked", steps: [], at: Date.now() });
  return id;
}
/** The command that goes on with a chat, as sessions.py lists them. For the AI tool in use it keeps the options you gave it. */
export function resume({ agent, id }) {
  const own = programName(argv()[0]) === agent ? argv() : [agent];
  return agent === "codex" ? [...own, "resume", id] : [...own, "--resume", id];
}
/** What a worktree starts with: an earlier chat to go on with, or null. `open_chat` in the settings says whether you are asked: then `asked` gets that chat. */
export async function chatToOpen(w, asked) {
  const how = prefers("open_chat");
  if (how === "new" || waitsForYou(w)) return null;
  const last = (await tool("sessions.py", ["list", w.path], 15000).catch(() => null))?.[0] ?? null;
  if (last && how === "ask") {
    asked(last);
    return undefined;
  }
  return last;
}
export const openAgain = (w, chat, space = null) =>
  openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 520, height: 400, props: { part: "again", path: w.path, chat, space } });
/** The small dialog that shows how far the job is. */
export const showProgress = () =>
  openOverlay({ mod: "canopy", kind: "dialog", modal: true, width: 440, height: job()?.kind === "open" ? 248 : 384, props: { part: "progress" } });
/** Opens a worktree in a new space, behind a small dialog that shows how far it is. `look`: only to look at it, without an AI tool. */
export function startOpening(w, command = argv(), look = false) {
  if (startJob({ kind: "open", path: w.path, name: nameOf(w), argv: command, plain: look || waitsForYou(w) })) showProgress();
}
/** The same, with the chat you had there before if you like. The strip does it, see jobs.js: a dialog that asks for it is closed by then, and with it
 *  goes whatever it still waits for. */
export function openWorktree(w) {
  if (!busy()) kept.openAsk.set({ path: w.path, at: Date.now() });
}
/** Has Updates show one of its tabs: "details", "todo", "talk" or "errors". */
export const showUpdates = tab => kept.updates.set(tab);
/** Goes to a worktree, and opens it first if it has no space yet. `tab`: the one of Updates that you want to see there. */
export function goTo(w, tab = null) {
  if (tab) {
    showUpdates(tab);
    bring("summary");
  }
  const space = spaceOf(w);
  if (space) run("space.select", { id: space.id });
  else openWorktree(w);
}
/** Puts the spaces in the order of the cards, so that Herdr's own keys go to them in that order: Alt+1 to the first one that is open. One step at a time. */
export function lineUp() {
  const all = worktrees(),
    local = spaces().filter(s => !s.machine),
    repos = [...new Set(all.map(w => w.repo))],
    cards = repos.flatMap(r => inOrder(all.filter(w => w.repo === r && !isHome(w) && !asideOf(w)))),
    open = spacesOf(all, panes()),
    first = cards.map(w => open.get(w.path)).filter(Boolean),
    wanted = [...first, ...local.filter(s => !first.some(f => f.id === s.id))],
    at = wanted.findIndex((s, i) => s.id !== local[i].id);
  if (at >= 0 && at < first.length) run("space.move", { id: wanted[at].id, index: at + 1 });
}
/** The cards that don't fit in the header: see more.js. `x`: where their button is. */
export const openMore = (names, x) => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 1, height: 1, props: { part: "more", names, x } });
export const openNotes = w => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 1, height: 1, props: { part: "notes", path: w.path } });
export const removeWorktree = w =>
  openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 560, height: 720, props: { part: "remove", repo: w.repo, path: w.path } });

/** What is known about a worktree's dev stack (stack.py), or null when it can't have one. */
export function stackOf(w) {
  const s = kept.stacks.get()?.stacks?.[w?.path];
  return s ? { ...s, stopping: Boolean(kept.stops.get()?.[w.path]?.busy) } : null;
}
/** `go`: start it right away, if its commands are saved. In a teammate's worktree you press the button there, because it is their code that runs. */
export const openStack = (w, go = false) =>
  openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 520, height: 720, props: { part: "stack", path: w.path, go: go && !ownerOf(w) } });

/** What the last run of a worktree's tests came to, or null: see testing.py. */
export const testsOf = w => kept.tests.get()?.[w?.path] ?? null;
export const openTests = (w, { go = false, show = null } = {}) =>
  openOverlay({
    mod: "canopy",
    kind: "dialog",
    frame: "none",
    width: 620,
    height: 640,
    props: { part: "tests", path: w.path, show, go: go && !waitsForYou(w) },
  });

/** What came before in a worktree: undo a request, or go on with an earlier chat. */
export const openPast = w => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 640, height: 600, props: { part: "past", path: w.path } });
/** The skills and commands that a worktree's chat can run. */
export const openSkills = w => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 640, height: 680, props: { part: "skills", path: w.path } });

/** The menu of a card. `x`: where the card starts. It lies over the whole window, like the notes, and closes with a click anywhere else. */
export const openMenu = (w, x) => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 1, height: 1, props: { part: "menu", path: w.path, x } });
export const openStuck = () => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 680, height: 600, props: { part: "stuck" } });
export const openReviews = () => openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 760, height: 560, props: { part: "reviews" } });

/** The AI tools BranchCanopy knows. Any other command works too: it is taken to accept its first message as an argument, as most do. */
export const AGENTS = {
  claude: {
    name: "Claude",
    title: "Claude Code",
    get color() {
      return INK.claude;
    },
    icon: "icons/claude.svg",
  },
  codex: {
    name: "Codex",
    title: "Codex",
    get color() {
      return INK.codex;
    },
    icon: "icons/agent.svg",
  },
  gemini: {
    name: "Gemini",
    title: "Gemini CLI",
    get color() {
      return INK.gemini;
    },
    icon: "icons/gemini.svg",
    ask: ["-i"],
  },
};
export const argv = () => {
  const a = kept.config.get()?.agent;
  return a?.length ? a : ["claude"];
};
export function agentOf() {
  const n = programName(argv()[0]);
  return AGENTS[n] ?? { name: n[0].toUpperCase() + n.slice(1), color: INK.agent, icon: "icons/agent.svg" };
}
/** Is it Claude Code that this command starts? */
export const isClaude = args => programName(args?.[0] ?? "") === "claude";
export const agentName = () => agentOf().name;
/** Takes one error off the Errors tab, or all of them. */
export const forgetErrors = (id = null) => kept.errors.set(id === null ? [] : (kept.errors.get() ?? []).filter(e => e.id !== id));
/** Puts what went wrong on the Errors tab, where it stays until you clear it. `w` is the worktree it happened in, if any. */
export const report = (title, e, w = null) =>
  kept.errors.set(withError(kept.errors.get() ?? [], { title, text: e?.full ?? e?.message ?? e, path: w?.path, branch: w?.branch }, Date.now()));
/** Why the AI tool isn't started in a worktree, or null. See `impostor` in system.py. */
export const unsafe = w =>
  w?.impostor
    ? `This branch has a file ${w.impostor} that Windows would run in place of Node.js. Look at it first. If it's harmless, start ${agentName()} yourself.`
    : null;
export const warnUnsafe = w => notify({ title: `${agentName()} wasn't started`, body: unsafe(w), level: "warning", timeout: 20000 });
/** Terminals that need no agent opened next to them: they have one, or had one that you quit. */
export function served(space, ids) {
  const live = new Set(spaces().map(s => s.id)),
    before = Object.entries(kept.served.get() ?? {}).filter(([id]) => live.has(id));
  const now = { ...Object.fromEntries(before), [space]: ids };
  if (JSON.stringify(now) !== JSON.stringify(kept.served.get())) kept.served.set(now);
}
/** The command that starts a chat with `text` as its first message, and stays open. */
export const argvWith = text => [...argv(), ...(agentOf().ask ?? []), text];

/** Has everything looked up right now: worktrees, pull requests and tickets. */
export const lookAgain = () => kept.refresh.set(Date.now());
/** Has the settings here as they are on the disk, after one of the helpers changed them. */
export async function readSettings() {
  takeSettings(JSON.parse(await readTextFile(CONFIG())));
}
/** Shows these settings from now on. `showSetting`: with one of them changed, before it is saved. */
export const takeSettings = settings => kept.config.set({ ...settings, dark: kept.looks.get()?.dark ?? true });
export function showSetting(key, value) {
  const settings = { ...kept.config.get(), [key]: value };
  takeSettings(settings);
  return settings;
}

/** `start`: the step to begin with right away, "repos", "agent" or "host", or else the page to show: "about". */
export const openSetup = start =>
  openOverlay({
    mod: "canopy",
    kind: "dialog",
    frame: "none",
    width: 600,
    height: 760,
    props: { part: "setup", ...(typeof start === "string" ? { start } : {}) },
  });
/** You don't want to sign in to the code host now: then the guide lets you through. */
export const skipHost = () => kept.skipped.set(true);

/** The dialog for a new worktree: from a ticket, or for `branch` (a pull request that isn't checked out yet). */
export const newWorktree = (repo, branch) =>
  openOverlay({
    mod: "canopy",
    kind: "dialog",
    modal: true,
    width: 540,
    height: branch ? 388 : (tracker() === "none" ? 392 : 540) + (repoHeader() ? 62 : 0),
    props: { part: "new", repo, ...(branch ? { branch } : {}) },
  });

/** The file the viewer shows, kept per worktree. mode: "file", "diff", "branch" (all that the branch changed in it) or "history". */
export const opened = root => kept.open.get()?.[root] ?? null;
export function openFile(root, path, mode = "file", line = null, asked = true) {
  kept.open.set({ ...(kept.open.get() ?? {}), [root]: { path, mode, line, at: Date.now() } });
  if (asked) bring("files"); // you want to see it
}

/** How a file opens that you want to read: a Markdown file as a page, unless a line in it is asked for or you are writing in it. */
export const modeFor = (root, path, line = null) => (isMarkdown(path) && !line && !drafts()[`${root}/${path}`] ? "preview" : "file");

/** Closes it: the viewer shows none for this worktree. Edits that aren't saved stay in `drafts`. */
export function closeFile(root) {
  const { [root]: _closed, ...rest } = kept.open.get() ?? {};
  kept.open.set(rest);
}

/** Edits in the viewer that aren't saved yet, by the file's full path: {base: the file they started from, text}. */
export const drafts = () => kept.drafts.get() ?? {};
export function keepDraft(full, draft) {
  const { [full]: before, ...rest } = drafts();
  if (draft ? before?.text !== draft.text || before.base !== draft.base : before) kept.drafts.set(draft ? { ...rest, [full]: draft } : rest);
}

/** The files of a worktree with edits that aren't saved, as paths in it. */
export const unsavedIn = root =>
  Object.keys(drafts())
    .filter(full => full.startsWith(`${root}/`))
    .map(full => full.slice(root.length + 1));
/** Saves them, from anywhere. The viewer does it for the file it shows, since it knows what was typed last. Throws when a file is no longer what the edits
 * started from: then the viewer asks which one to keep. */
export async function saveUnsaved(root, paths = unsavedIn(root)) {
  const shown = opened(root);
  for (const path of paths) {
    const full = `${root}/${path}`,
      draft = drafts()[full];
    if (draft && (await readTextFile(full).catch(() => null)) !== draft.base) {
      openFile(root, path);
      throw Object.assign(new Error(`${path.split("/").pop()} also changed on disk. Choose which one to keep, at the top of the file.`), { yours: true });
    }
    if (shown?.path === path && shown.mode === "file") kept.saveAsk.set({ path: full, at: Date.now() });
    else if (draft)
      try {
        await writeTextFile(full, draft.text, draft.base);
        keepDraft(full, null);
      } catch {
        openFile(root, path);
        throw new Error(`${path.split("/").pop()} changed on disk while you were editing it. Choose which one to keep.`);
      }
  }
}

/** What you wrote and didn't use yet, for `what`: "pr <path>", "new" or "commit <path>". It outlives its dialog and a restart. Null forgets it. */
export const unsent = what => kept.unsent.get()?.[what] ?? null;
export function keepUnsent(what, words) {
  const { [what]: before, ...rest } = kept.unsent.get() ?? {};
  if (JSON.stringify(before ?? null) !== JSON.stringify(words || null)) kept.unsent.set(words ? { ...rest, [what]: words } : rest);
}

export const zoomed = size => ({ w: size.width / (settings().zoom || 1), h: size.height / (settings().zoom || 1) });

/** A clickable that never starts a window drag or a text selection, and does nothing while a worktree is being opened or removed. `always`: then
 * too. */
export const press = (el, fn, always = false) =>
  el
    .cursor_pointer()
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((e, cx) => {
      if (busy() && !always) return;
      fn(e, cx);
      cx.notify();
    });
/** Icons come from the shipped window chrome mod. */
export const icon = (name, size, color) =>
  svg(name.includes("/") ? name : `mods/workspace-chrome/${name}.svg`)
    .size(size)
    .flex_none()
    .text_color(color);
export const MARK = { A: "positive", M: "warning", D: "negative", U: "negative" }; // git status letter -> theme color
export const CHANGE = { A: "New", M: "Changed", D: "Deleted", U: "Has conflicts" }; // the same in words
export const mono = () => settings().font_family ?? "JetBrains Mono";
