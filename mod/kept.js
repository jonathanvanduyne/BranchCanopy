// What the parts of the window tell each other. Each part is a copy of its own that sees nothing of the others, so what they share goes through Herdr's
// `shared`, under one of these names. It also survives
// a restart. This is the only file that knows the keys: use `kept.colors.get()` and `kept.colors.set(…)`. Each has one owner, or a few, that may set it; the
// others call a function of theirs, such as `report`.
// tests/kept.test.mjs holds the files to it.
import { setShared, shared } from "herdr";

let drawn = null, // what was read during the drawing that goes on
  began = 0;
const LONGEST = 100; // Herdr stops a drawing after 50 ms, and then nobody gets to clear `drawn`
const going = () => drawn && (Date.now() - began < LONGEST || (drawn = null));
/** Draws a part, and reads each thing once for it. Herdr copies all of it at every read, and one row of cards asks for the pull requests hundreds of times: with a
 * few repositories that took longer than the 50 ms it gives a drawing, and then the header stood still. */
export function drawing(draw) {
  drawn = new Map();
  began = Date.now();
  try {
    return draw();
  } finally {
    drawn = null;
  }
}
function read(key) {
  if (!going()) return shared(key);
  if (!drawn.has(key)) drawn.set(key, shared(key));
  return drawn.get(key);
}
/** What `make` gives, worked out once for the drawing that goes on. Outside of one it is made anew every time. */
export function once(key, make) {
  if (!going()) return make();
  if (!drawn.has(key)) drawn.set(key, make());
  return drawn.get(key);
}
/** `by`: the files that set it. A value isn't changed in place: give `set` another one, or nobody hears of it. */
const part = (name, by) => ({
  by,
  get: () => read(`canopy.${name}`),
  set(value) {
    drawn?.clear();
    setShared(`canopy.${name}`, value);
  },
});

export const kept = {
  /** canopy.json: the repositories and every setting. `readSettings` in data.js has it here again after a change */
  config: part("config", ["data.js"]),
  /** { repos }: the worktrees of every repository, as status.py's `local` prints them */
  local: part("local", ["background.js"]),
  /** { prs, reviews, repos, error, … }: pull requests and what waits for your review, as status.py's `remote` prints them, put together by look.js. `repos`:
   *  the ones that were asked about */
  remote: part("remote", ["background.js"]),
  /** { ticket's key: the ticket, with `at`, when it was read } */
  tickets: part("tickets", ["background.js"]),
  /** { asking, error } of the slower way to read tickets, through the AI tool */
  jira: part("jira", ["background.js"]),
  /** True while pull requests are being looked up */
  looking: part("looking", ["background.js"]),
  /** When somebody last asked for a look at everything, right now */
  refresh: part("refresh", ["data.js"]),
  /** { worktree's path: which color of the palette } */
  colors: part("colors", ["data.js"]),
  /** { branch: its author }, of teammates' branches. Kept, since a merged pull request is in no answer anymore */
  owners: part("owners", ["data.js"]),
  /** { worktree's path: { branch, aside } } of what is on hold: see stuck.js */
  aside: part("aside", ["data.js"]),
  /** { worktree's path: what you wrote that it is for }, of those made without a ticket */
  words: part("words", ["data.js"]),
  /** { worktree's path: [{ id, text, color }] }, the sticky notes */
  notes: part("notes", ["notes.js"]),
  /** { worktree's path: when its chat was finished }, until you reply in it: see bell.js */
  turns: part("turns", ["bell.js", "data.js"]),
  /** The one slow thing going on, or null: see jobs.js */
  job: part("job", ["data.js", "jobs.js"]),
  /** { path, at }: the worktree that somebody asked to open */
  openAsk: part("openAsk", ["data.js"]),
  /** { path, at } of the card's menu that is open, for the dots on that card */
  menu: part("menu", ["menu.js"]),
  /** { space: [terminals] } that need no AI tool opened beside them */
  served: part("served", ["data.js"]),
  /** { worktree's path: mark } of teammates' branches in which you let the AI tool start: see allow.js */
  allowed: part("allowed", ["allow.js"]),
  /** { stacks: { worktree's path: … } }, the dev stacks as stack.py knows them */
  stacks: part("stacks", ["stack.js"]),
  /** { worktree's path: the tabs its dev stack was started in } */
  stackTabs: part("stackTabs", ["serve.js", "stack.js"]),
  /** When somebody asked to look at the dev stacks right now */
  stacksAsk: part("stacksAsk", ["stack.js"]),
  /** { path, at }: the app that somebody asked to stop */
  stopAsk: part("stopAsk", ["stack.js"]),
  /** { worktree's path: { busy } or { error, at } } of apps being stopped */
  stops: part("stops", ["stack.js"]),
  /** { worktree's path: how its last checks went }, as testing.py prints it */
  tests: part("tests", ["background.js"]),
  /** { path, all, at, auto }: the checks that somebody asked for. `auto`: they look at what the AI tool changed */
  testAsk: part("testAsk", ["tests.js"]),
  /** { worktree's path: { at, branch } }: the ones to check once their chat has finished what it was just asked to fix */
  recheck: part("recheck", ["tests.js"]),
  /** { found: { worktree's path: what it can be checked with }, logs: { a failed check's page: the lines of its log that say why } }: so that a copy of the island shows the same */
  checked: part("checked", ["checks-view.js"]),
  /** { worktree's path: when the request that its chat works on began } */
  asked: part("asked", ["past.js"]),
  /** When undo.py last noted or changed something */
  undone: part("undone", ["past.js"]),
  /** What update.py's `state` prints: which version this is, and whether there is something new */
  version: part("version", ["updates.js"]),
  /** { stops, tries }: the timeline that the page Releases draws, as update.py's `state` prints them */
  versionNotes: part("versionNotes", ["updates.js"]),
  /** { worktree's path: the plan on its board }, as plan.py keeps them */
  plans: part("plans", ["plans.js"]),
  /** { dark, still }: how the system looks, as system.py's `looks` prints it. Only while a setting follows it */
  looks: part("looks", ["background.js"]),
  /** What git says about the selected worktree: see git.js */
  git: part("git", ["git.js"]),
  /** { worktree's path: { path, mode, line, at } }, the file that the viewer shows */
  open: part("open", ["data.js"]),
  /** { file: { text, base } }, edits that aren't saved */
  drafts: part("drafts", ["data.js"]),
  /** { path, at }: the file that somebody asked to save, while the viewer has it open */
  saveAsk: part("saveAsk", ["data.js"]),
  /** { what it is for: … }, what you wrote in a dialog or as a commit message and didn't use yet: see `unsent` in data.js */
  unsent: part("unsent", ["data.js"]),
  /** The name of the field on an island that has the keyboard, or null */
  writing: part("writing", ["keys.js"]),
  /** { name, at }: the field that gets the keyboard back */
  writeOn: part("writeOn", ["keys.js"]),
  /** Which tab of the explorer is open */
  tab: part("tab", ["explorer.js", "focus.js"]),
  /** How Source Control shows the files of a branch: "files", "fits" (together) or "order" (of reading) */
  view: part("view", ["maps.js"]),
  /** { root, files, between, limited, error }: which file of a branch uses which, as map.py reads it */
  map: part("map", ["maps.js"]),
  /** { worktree's path: { file: which version of it you have read } }: see review.js */
  read: part("read", ["review.js"]),
  /** { path, label, open, files: [{ path, change, add, del }], more }: what the last request in the selected worktree changed, as undo.py's `last` prints it */
  request: part("request", ["source.js"]),
  /** Whether the changes are shown as a tree of folders */
  tree: part("tree", ["source-view.js"]),
  /** Which tab of the summary is open */
  updates: part("updates", ["data.js"]),
  /** What went wrong lately, for the Errors tab: see mistakes.js */
  errors: part("errors", ["data.js"]),
  /** What is signed in and set up, as setup.py prints it */
  setup: part("setup", ["setup.js", "viewer.js"]),
  /** True when you didn't want to sign in to the code host */
  skipped: part("skipped", ["data.js"]),
  /** { space, tab, at }: where the AI tool was started, until it shows */
  starting: part("starting", ["jobs.js"]),
  /** Palettes that you gave a name */
  palettes: part("palettes", ["setup.js"]),
  /** [{ name, arr }]: arrangements of the islands that you gave a name */
  layouts: part("layouts", ["islands.js"]),
  /** { n, arr, at } or { n, failed, at }: the arrangement that the layout's file gets, until Herdr shows it */
  going: part("going", ["islands.js"]),
  /** { id, mode, field, at }: the overlay with the cards, while it is there, and the field that gets the keyboard back after it */
  cards: part("cards", ["islands.js"]),
  /** [arrangement]: how the islands were before each of your last changes */
  steps: part("steps", ["islands.js"]),
  /** { when, x, y, shift }: where an island was last let go by its handle: see arranger.js */
  released: part("released", ["grip.js"]),
  /** { in: the number of the arrangement, ids }: the islands that go if you let go of the line now, or null */
  leaving: part("leaving", ["seam.js"]),
  /** The name of the layout that you chose last */
  chosen: part("chosen", ["islands.js"]),
  /** The island that you asked for last: in a narrow window, it stays */
  wanted: part("wanted", ["focus.js", "islands.js"]),
  /** The islands that are hidden for now because the window is too narrow */
  crowd: part("crowd", ["focus.js"]),
  /** { island: { col, row, alone, w, h } }: where each was before it was put away, for when it comes back */
  spots: part("spots", ["islands.js"]),
  /** How wide the window is, in pixels of the screen, for dragging the lines between the islands */
  wide: part("wide", ["seam.js"]),
  /** How high the islands are together, for the same */
  high: part("high", ["seam.js"]),
};
