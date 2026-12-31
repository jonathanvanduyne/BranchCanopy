// The preferences and what each is until you change it. config.default.json says the same to whoever edits the file by hand
// (tests/preferences.test.mjs compares them), and setup.py checks what gets saved. Without imports, so that Node can test it.

/** What the menu on a worktree's card can have besides On hold, in its order. */
export const CARD_ICONS = ["ticket", "pull", "stack", "tests"];

/** The fonts a sticky note can have: what the settings call each, and its family. Those without one depend on the computer (data.js). */
export const NOTE_FONTS = {
  handwritten: ["Handwritten"],
  app: ["Same as the window"],
  comic: ["Comic Sans", "Comic Sans MS"],
  arial: ["Arial", "Arial"],
  verdana: ["Verdana", "Verdana"],
  georgia: ["Georgia", "Georgia"],
  times: ["Times New Roman", "Times New Roman"],
  courier: ["Courier New", "Courier New"],
};

/** The editors a file can be opened in, and what the settings call them. ide.py knows how to start each. */
export const EDITORS = {
  vscode: "VS Code",
  cursor: "Cursor",
  zed: "Zed",
  sublime: "Sublime Text",
  idea: "IntelliJ IDEA",
  pycharm: "PyCharm",
  webstorm: "WebStorm",
  xcode: "Xcode",
  other: "Other",
};

/** The editors to choose from: those found on this computer, and Other. `found` is ide.py's {editor: whether it is here}. */
export const editorsFound = (found = {}) => Object.fromEntries(Object.entries(EDITORS).filter(([id]) => id === "other" || found[id]));

/** Where a skill in the Skills dialog comes from: skills.py's `origin`, and what the dialog calls it. */
export const SKILL_GROUPS = {
  repo: "This repository",
  own: "Yours, in every repository",
  other: "In this repository, for other AI tools",
  more: "Plugins and built in",
};

/** What a worktree starts with that has an earlier chat. */
export const OPEN_CHAT = { ask: "Ask me", last: "Continue the last chat", new: "Start a new chat" };

/** How the header shows several repositories: [what the settings call it, what it does]. */
export const REPO_HEADERS = {
  fold: ["Folded", "The others fold to a dot for each worktree"],
  rows: ["Two rows", "Repositories on top, their worktrees below"],
  next: ["Next up", "One at a time, and a button to what needs you"],
};

/** What a card can say besides its name: what the settings call it. */
export const CARD_SHOWS = {
  dirty: "Uncommitted files",
  turn: "Your turn",
  notes: "Sticky notes",
  state: "Merged, closed or new commits",
  owner: "Whose it is",
};
/** How much room lists take: [name, what a row's height is multiplied by]. */
export const DENSITY = { roomy: ["Roomy", 1.2], normal: ["Normal", 1], compact: ["Compact", 0.84] };
/** How much moves in the window. */
export const MOTION = { system: "As the system", all: "Everything", less: "As little as possible" };
/** What you hear with a notification. The first two are Herdr's own. */
export const SOUNDS = { done: "A soft one", blocked: "One that asks for you", none: "Nothing" };
/** Which islands show when BranchCanopy opens. */
export const OPEN_WITH = { last: "As I left it", all: "All of them", focus: "Only the chat" };
/** Fonts to choose from, as far as this computer has them. */
export const FONTS = ["Geist", "Inter", "SF Pro Text", "Segoe UI", "Helvetica Neue", "Roboto", "Ubuntu", "Cantarell", "Noto Sans", "Open Sans", "DejaVu Sans", "Arial", "Verdana", "Atkinson Hyperlegible", "OpenDyslexic"]; // prettier-ignore
export const CODE_FONTS = ["JetBrains Mono", "SF Mono", "Menlo", "Monaco", "Cascadia Code", "Consolas", "Fira Code", "Geist Mono", "IBM Plex Mono", "Source Code Pro", "Hack", "Ubuntu Mono", "DejaVu Sans Mono", "Noto Sans Mono", "Courier New"]; // prettier-ignore

/** The smallest and the largest text for code. */
export const CODE_SIZES = [9, 18];
export const CHAT_SIZES = [9, 24];

export const DEFAULTS = {
  theme: "proton",
  logo: true,
  colored_frames: true,
  card_icons: CARD_ICONS,
  notes: true,
  plan_board: true,
  messages: true,
  look_for_updates: true,
  note_font: "handwritten",
  code_size: 11,
  indent_rainbow: true,
  editor: "vscode",
  editor_command: "",
  stuck_labels: ["do not merge", "dnm", "blocked", "on hold"],
  stale_days: 14,
  skills_hidden: [],
  skill_groups_hidden: [],
  notify_claude: true,
  notify_checks: true,
  notify_bots: false,
  review_bots: false,
  push_new: true,
  open_chat: "ask",
  repo_header: "fold",
  card_shows: Object.keys(CARD_SHOWS),
  density: "normal",
  motion: "system",
  sound: "done",
  open_with: "last",
  font: "",
  code_font: "",
  chat_size: 0,
};

/** Whole looks: each sets the same settings, so that one takes the place of the other. */
const PLAIN = Object.fromEntries(
  ["colored_frames", "logo", "repo_header", "card_shows", "density", "motion", "sound", "open_with"].map(key => [key, DEFAULTS[key]]),
);
export const LOOKS = {
  normal: ["Normal", "As BranchCanopy comes", PLAIN],
  calm: [
    "Calm",
    "Few colors and numbers, no sound",
    { ...PLAIN, colored_frames: false, card_shows: ["turn"], motion: "less", sound: "none", repo_header: "next" },
  ],
  everything: ["Everything", "All there is to know, at once", { ...PLAIN, repo_header: "rows", density: "compact", open_with: "all" }],
  small: ["Small screen", "More room for what you work on", { ...PLAIN, logo: false, density: "compact", card_shows: ["dirty", "turn"] }],
  chat: ["Chat first", "Opens with only the chat", { ...PLAIN, card_shows: ["turn", "state"], repo_header: "next", open_with: "focus" }],
};
/** Which of them is on, or null when you changed something since. */
export const lookOf = prefers =>
  Object.keys(LOOKS).find(id => Object.entries(LOOKS[id][2]).every(([key, value]) => JSON.stringify(prefers(key)) === JSON.stringify(value))) ?? null;
