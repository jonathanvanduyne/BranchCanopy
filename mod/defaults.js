// The preferences and what each is until you change it. config.default.json says the same to whoever edits the file by hand
// (tests/preferences.test.mjs compares them), and setup.py checks what gets saved. Without imports, so that Node can test it.

/** The icons a worktree's card can have, in their order. */
export const CARD_ICONS = ["ticket", "pull", "stack", "tests"];

/** The smallest and the largest text for code. */
export const CODE_SIZES = [9, 18];

export const DEFAULTS = {
  theme: "proton", colored_frames: true, card_icons: CARD_ICONS, notes: true, handwriting: true, code_size: 11, indent_rainbow: true,
  notify_claude: true, notify_checks: true, notify_bots: false, review_bots: false,
};
