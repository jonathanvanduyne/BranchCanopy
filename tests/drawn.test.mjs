// Run: node --test tests/*.mjs. Draws every part of the window in many states and in every theme. design/draw.mjs already fails when a size, a color or a
// child is undefined or not a number; here the texts are looked at too.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cx, state, themeFrom } from "../design/draw.mjs";

const { default: BranchCanopy } = await import("../mod/main.js"),
  { THEMES } = await import("../mod/colors.js"),
  { kept } = await import("../mod/kept.js");
const NOW = Date.now(),
  DAY = 86400000,
  MENU = "/w/AB-12-menu",
  OLD = "/w/AB-9-old",
  THEIRS = "/w/theirs";
const tree = (branch, more) => ({ path: `/w/${branch}`, branch, tickets: [], active: NOW / 1000, dirty: 0, stamp: "a", ...more });
const pull = (branch, more) => ({
  number: 1,
  title: "A title",
  url: "https://example.com/1",
  repo: "/r",
  branch,
  base: "main",
  labels: [],
  needs: [],
  unresolved: [],
  tickets: [],
  checks: {},
  reviewers: [],
  threads: { open: 1, resolved: 0 },
  add: 3,
  del: 1,
  files: 2,
  mine: true,
  ...more,
});
const comment = { id: "c1", kind: "thread", author: "sam", text: "Rename this", url: "u", at: "2026-12-28T10:00:00Z", path: "a.ts", line: 3 };
const review = more => ({
  repo: "/r",
  branch: "theirs",
  author: "ann",
  number: 4,
  title: "Theirs",
  add: 3,
  del: 4,
  files: 1,
  at: "2026-12-28T10:00:00Z",
  url: "u",
  ci: "SUCCESS",
  ...more,
});
const job = more => ({
  id: 1,
  kind: "create",
  repo: "/r",
  branch: "q",
  name: "q",
  state: "running",
  steps: ["Getting the latest", "Checking out the files"],
  times: [NOW - 3000, NOW],
  at: NOW,
  ...more,
});
const inspected = { branch: "AB-12-menu", default: "main", files: [" M a", "?? b"], commits: 2, droppable: true, asked: true, seen: "x", main: false };

/** A window with something in every corner of it. */
function full(theme) {
  state.shared = new Map();
  state.unfolded = true;
  state.files = {};
  state.exec = null;
  state.theme = themeFrom(JSON.parse(readFileSync(new URL(`../${THEMES[theme].file}`, import.meta.url), "utf8")));
  kept.config.set({ repos: ["/r"], tickets: "jira", theme, jira: { site: "https://example.atlassian.net" }, editor: "other" });
  kept.local.set({
    repos: [
      {
        path: "/r",
        name: "shop",
        default: "main",
        host: "github",
        worktrees: [
          tree("main", { path: "/r", main: true, dirty: 1 }),
          tree("AB-12-menu", { tickets: ["AB-12"], dirty: 3 }),
          tree("AB-9-old", { active: (NOW - 30 * DAY) / 1000 }),
          tree("AB-20-search"),
          tree("theirs"),
        ],
      },
    ],
  });
  kept.remote.set({
    prs: [
      pull("AB-12-menu", {
        conflict: true,
        needs: [comment],
        unresolved: [comment],
        review: "CHANGES_REQUESTED",
        ci: "FAILURE",
        checks: { bad: 1, failed: [{ name: "lint", url: "u" }] },
      }),
      pull("loose", { number: 7 }),
    ],
    reviews: [review({ yours: true }), review({ branch: "y", author: "bob", number: 5, draft: true, ci: "PENDING" })],
  });
  kept.tickets.set({ "AB-12": { status: "In Progress", summary: "One menu", needs: [], category: "indeterminate", due: "2020-01-01" } });
  kept.aside.set({ [OLD]: { branch: "AB-9-old", aside: true } });
  kept.stacks.set({
    stacks: { [MENU]: { set: true, running: true, url: "http://localhost:4100" }, "/w/AB-20-search": { set: false, url: "http://localhost:4110" } },
  });
  kept.tests.set({
    [OLD]: {
      state: "failed",
      failed: 3,
      passed: 1,
      stamp: "a",
      failures: [{ name: "adds up", file: "a.js", line: 3, message: "no" }],
      ran: [],
      alone: ["x.js"],
      seconds: 3,
    },
    [MENU]: { state: "passed", failed: 0, passed: 24, stamp: "a", failures: [], ran: [], alone: [] },
  });
  kept.errors.set([{ id: 1, title: "Couldn't push", text: "no\nway", at: NOW - 60000, times: 2, branch: "AB-12-menu", path: MENU }]);
  kept.notes.set({ [MENU]: [{ id: "1", text: "Try it with 0", color: "sun" }] });
  state.spaces = [
    {
      id: "s1",
      name: "AB-12-menu",
      folder: MENU,
      active: true,
      status: "working",
      tabs: [
        { id: "t1", active: true, named: false },
        { id: "t2", named: true, name: "App" },
      ],
    },
  ];
  state.agents = [{ space: "s1", tab: "t1", address: "x", status: "blocked" }];
  state.panes = [];
}
const shown = mode => () => {
  kept.git.set({
    root: MENU,
    folder: MENU,
    files: [
      { path: "src/a.js", status: "M", add: 3, del: 1 },
      { path: "b.js", status: "A", fresh: true, add: 2 },
    ],
    hasHead: true,
    stamp: "a",
    branch: "AB-12-menu",
    stashes: [],
    commits: [],
  });
  kept.open.set({ [MENU]: { path: "src/a.js", mode, at: 1 } });
};
/** [name, props, what else is going on]. */
const STATES = [
  ["header", { part: "strip" }],
  ["header, while one is made", { part: "strip" }, () => kept.job.set(job())],
  [
    "header, in the main checkout",
    { part: "strip" },
    () => {
      state.spaces[0].folder = "/r";
    },
  ],
  [
    "header, on the first day",
    { part: "strip" },
    () => {
      kept.local.set({ repos: [] });
      kept.config.set({ repos: [] });
      kept.remote.set({ prs: [] });
      state.spaces = [];
    },
  ],
  ...["details", "todo", "comments", "errors"].map(tab => [`summary, ${tab}`, { part: "status" }, () => kept.updates.set(tab)]),
  ["chat", { part: "chat" }],
  ["the messages of a chat", { part: "talk" }],
  [
    "chat, a teammate's",
    { part: "chat" },
    () => {
      state.spaces[0].folder = THEIRS;
      state.agents = [];
    },
  ],
  ...["files", "changes", "search"].map(tab => [`explorer, ${tab}`, { part: "explorer" }, () => kept.tab.set(tab)]),
  ["viewer", { part: "viewer" }],
  ...["diff", "history"].map(mode => [`viewer, ${mode}`, { part: "viewer" }, shown(mode)]),
  [
    "viewer, on the first day",
    { part: "viewer" },
    () => {
      kept.config.set({ repos: [] });
      state.spaces = [];
      kept.local.set({ repos: [] });
    },
  ],
  ...["none", "wide", "columns", "rows", "chat-left", "chat-right", "chat-foot"].map(side => [`edge, ${side}`, { part: "edge", side }]),
  ["new worktree", { part: "new", repo: "/r" }],
  ["new worktree, found", { part: "new", repo: "/r" }, p => Object.assign(p, { found: { key: "AB-1", title: "x" }, error: "bad", made: "/x" })],
  ["a pull request", { part: "new", repo: "/r", branch: "theirs" }],
  ["menu", { part: "menu", path: MENU, x: 84 }],
  ["menu, of a main checkout", { part: "menu", path: "/r", x: 0 }],
  ["remove, looking", { part: "remove", repo: "/r", path: MENU }],
  [
    "remove",
    { part: "remove", repo: "/r", path: MENU },
    p => {
      p.state = inspected;
    },
  ],
  ["remove, decided", { part: "remove", repo: "/r", path: MENU }, p => Object.assign(p, { state: inspected, discard: true, drop: true, error: "e" })],
  [
    "done with the main checkout",
    { part: "remove", repo: "/r", path: "/r" },
    p => {
      p.state = { ...inspected, main: true };
    },
  ],
  ["removing", { part: "remove", repo: "/r", path: MENU }, () => kept.job.set(job({ kind: "remove" }))],
  ["progress", { part: "progress" }, () => kept.job.set(job())],
  ["progress, failed", { part: "progress" }, () => kept.job.set(job({ state: "failed", error: "no" }))],
  [
    "a pull request to open",
    { part: "pr", path: MENU },
    p => {
      p.draft = { branch: "a", base: "main", commits: 1, dirty: 2, title: "t", body: "b" };
    },
  ],
  ["app", { part: "stack", path: MENU }],
  [
    "app, not set up",
    { part: "stack", path: "/w/AB-20-search" },
    p => {
      p.options = [{ start: "npm run dev", label: "dev" }];
    },
  ],
  ["app, stopping", { part: "stack", path: MENU }, () => kept.stops.set({ [MENU]: { busy: true } })],
  ["app, gone", { part: "stack", path: "/no" }],
  ["tests", { part: "tests", path: OLD }, p => Object.assign(p, { options: [], now: [{ folder: "", command: "npm t" }], menu: true })],
  [
    "the past",
    { part: "past", path: MENU },
    p => {
      p.requests = [{ id: 1, at: NOW - 9e5, label: "Do it", files: 2 }];
    },
  ],
  [
    "earlier chats",
    { part: "past", path: MENU },
    p => Object.assign(p, { tab: "chats", chats: [{ agent: "claude", id: 1, title: "Hello", at: NOW / 1000 - 99 }] }),
  ],
  [
    "skills",
    { part: "skills", path: MENU },
    p => {
      p.rows = [
        { name: "a", say: "/a", about: "Does a", origin: "repo", file: "f" },
        { name: "b", say: "/b", about: "", origin: "own", file: "~/g" },
      ];
    },
  ],
  ["what is new", { part: "news", items: [{ kind: "New", title: "a", text: "" }] }],
  ["reviews", { part: "reviews" }],
  ["on hold", { part: "stuck" }],
  ["on hold, empty", { part: "stuck" }, () => kept.aside.set({})],
  ["notes", { part: "notes", path: MENU }],
  [
    "a teammate's branch",
    { part: "allow", path: THEIRS, spec: {}, found: { files: Array.from({ length: 9 }, (_, i) => ({ path: `.claude/${i}.md`, gone: i === 1 })), mark: "m" } },
  ],
  ["a teammate's branch, quiet", { part: "allow", path: THEIRS, spec: {}, found: { files: [], mark: "m" } }],
  ...["connect", "look", "notices", "about"].map(tab => [
    `settings, ${tab}`,
    { part: "setup" },
    p =>
      Object.assign(p, {
        tab,
        state: {
          repos: [
            { path: "/r", name: "shop", host: "github", slug: "a/b" },
            { path: "/z", name: "z", error: "gone" },
          ],
          host: "github",
          github: { installed: true, signed: true, who: "me" },
          agents: { claude: { installed: true, signed: false } },
          editors: ["vscode"],
          jira_token: null,
        },
      }),
  ]),
];

for (const theme of Object.keys(THEMES))
  test(`every part draws in the theme ${THEMES[theme].name}, and none says undefined, null or NaN`, () => {
    for (const [name, props, more] of STATES) {
      full(theme);
      state.props = { overlay: "1", ...props };
      const all = new BranchCanopy();
      all.init(null, cx);
      if (props.part === "strip") all.part.width = 1500;
      more?.(all.part);
      const words = all
        .render(cx)
        .html()
        .replace(/style="[^"]*"/g, "");
      assert.doesNotMatch(words, /\b(undefined|null|NaN)\b|\[object /, name);
    }
  });
