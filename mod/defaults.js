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

/** The smallest and the largest text for code. */
export const CODE_SIZES = [9, 18];

export const DEFAULTS = {
  theme: "proton",
  logo: true,
  colored_frames: true,
  card_icons: CARD_ICONS,
  notes: true,
  plan_board: true,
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
};
