// What BranchCanopy needs before it can work, and how far that is. The setup dialog and the main window's guide both go by this.
// Without Herdr's modules, so that Node can test it.
import { programName } from "./pulls.js";

const TITLES = { claude: "Claude Code", codex: "Codex", gemini: "Gemini CLI" };

const hasSite = set => Boolean(set?.jira?.site || Object.keys(set?.jira?.sites ?? {}).length);
/** Where tickets live, as the settings say: "jira", "github", "azure" or "none". */
export const trackerOf = set => (["jira", "github", "azure", "none"].includes(set?.tickets) ? set.tickets : hasSite(set) ? "jira" : "none");
/** Whether somebody chose that, also if it was "none". */
export const chosen = set => Boolean(set?.tickets) || hasSite(set);

/** The trackers to choose from. Another code host's own is left out, unless it is what you chose. `host`: null while there is no repository, "none" when none of
 * them is on one. */
export const trackersFor = (host, set) =>
  ["jira", "github", "azure", "none"].filter(id => (chosen(set) && id === trackerOf(set)) || !host || !["github", "azure"].includes(id) || id === host);

/** How often Claude looks at your tickets. */
export const ticketMinutes = set => Math.max(5, set?.jira_minutes ?? 15);

/** How Claude's last look at Jira went: "reading", "failed", "works", or "unknown" before the first. `keys`: the tickets it is asked for. */
export const claudeReads = (jira, keys, tickets) =>
  jira?.asking ? "reading" : jira?.error ? "failed" : (keys ?? []).some(k => tickets?.[k]?.status) ? "works" : "unknown";

/** What is done, out of `setup.py state` and the settings: {repos, agent, host, tickets}. */
export function progress(s, set) {
  const repos = s.repos ?? [],
    tool = s.agents?.[programName(set?.agent?.[0] ?? "claude")],
    kind = trackerOf(set),
    boards = Object.values(s.boards ?? {});
  const hosts = s.host === "github" ? [Boolean(s.github?.signed)] : s.host === "azure" ? Object.values(s.azure ?? {}).map(a => a.ok !== false) : []; // null: no answer, so nothing for you to do
  const sites = [...(s.site ? [s.jira_token] : []), ...(s.own_sites ?? []).map(o => o.token)]; // the login of each Jira site in use
  return {
    repos: repos.length > 0 && !repos.some(r => r.error),
    agent: tool ? tool.installed && tool.signed !== false : true, // any other command is taken to work
    host: repos.length > 0 && hosts.every(Boolean),
    tickets:
      chosen(set) &&
      (kind === "none" ||
        (kind === "jira"
          ? sites.length > 0 && (Boolean(s.by_agent) || sites.every(Boolean))
          : kind === "azure"
            ? boards.length > 0 && !s.unplaced?.length && boards.every(ok => ok === true || ok === null)
            : Boolean(s.github?.signed))),
  };
}

/** The guide's steps: [{id, state, title, about, action}]. state: "done", "next" (the one to do now), "later", or "checking" while `now` isn't known. */
export function steps(now, set) {
  const name = TITLES[programName(set?.agent?.[0] ?? "claude")] ?? "your AI tool",
    some = (set?.repos ?? []).length > 0;
  const all = [
    {
      id: "repos",
      title: "Add your repositories",
      about: some ? "One of them can't be read." : "Choose a folder you cloned, or a workspace that holds several.",
      action: some ? "See which" : "Add repositories",
      done: some ? now?.repos : false,
    },
    { id: "agent", title: `Get ${name} ready`, about: "Install it and sign in, or pick another AI tool.", action: "Set it up", done: now?.agent },
    {
      id: "host",
      title: "Sign in to your code host",
      about: some ? "So that pull requests, reviews and checks show here." : "GitHub or Azure DevOps. It is found from your repositories.",
      action: "Sign in",
      skip: some,
      done: some ? now?.host : false,
    },
    {
      id: "tickets",
      title: now?.tickets && trackerOf(set) === "none" ? "Work without tickets" : "Connect your tickets",
      about: "Where your tickets are. You can also work without.",
      action: "Choose",
      done: now?.tickets,
      optional: true,
    },
  ];
  const next = all.find(s => s.done === false);
  return all.map(({ done, ...s }) => ({ ...s, state: done ? "done" : done === undefined ? "checking" : s.id === next?.id ? "next" : "later" }));
}
/** Can you work? Tickets are optional, and so is the sign-in to the code host when you `skipped` it: everything on this computer works without. */
export const ready = (now, skipped = false) => Boolean(now?.repos && now.agent && (now.host || skipped));
