// Every color of BranchCanopy that isn't the theme's, by name. The other files take colors only from here and from Herdr's theme(),
// whose names BranchCanopy's theme.json fills in; tests/colors.test.mjs holds them to it. Without imports, so that Node can test it.

/** One per worktree, in the order they are given out. They only tell worktrees apart: green, red, amber, yellow and blue belong to the actions (`actions`
 * below), and none of these comes near
 *  one. tests/colors.test.mjs measures that. LIGHT is the same for a light background. */
export const PALETTE = ["#44E1F9", "#BDDA49", "#EC8EF4", "#F0772D", "#958AE4", "#FEB2C1", "#4AA7B7", "#A1BB8D", "#CD7B9D", "#5EB03D"];
const LIGHT = ["#107C8B", "#3D35C2", "#B85207", "#9921A4", "#35590A", "#7A5AEC", "#D42975", "#92618E", "#593F74", "#990A39"];

/** Colors with one meaning, as they are in Proton. `wear` changes the ones another theme has its own for. */
export const INK = {
  review: "#C5CCD6", // a teammate's work
  talk: "#FF7AC6", // unresolved comments: not a color of the to-dos
  ticket: "#4C9AFF",
  pull: "#B794F6", // where a line in Updates comes from
  setup: "#B794F6",
  // A worktree that is on hold: a clear yellow, next to the sand of something to do. The writing, what is behind it, the same under the pointer, and the
  // outline.
  hold: "#F5D76E",
  holdFill: "#F5D76E22",
  holdOver: "#F5D76E33",
  holdLine: "#A89350",
  shell: "#8BD49C", // a plain terminal, next to the AI tools' colors
  claude: "#E08B6D",
  codex: "#7FB8A4",
  gemini: "#7BA7F7",
  agent: "#E08B6D", // agent: any other AI tool
  header: "#15171C", // darker than anything in the theme: the row that picks the worktree stands above the windows showing it
  pencil: "#33302A", // what is written on a sticky note
  clear: "#00000000",
};

/** The logo for a dark and for a light background: the stripes of its awning from left to right, and the rest of it. They are the brand's, so no theme and no
 * palette changes them: see brand/README.md. */
export const LOGO = {
  dark: { stripes: ["#44E1F9", "#BDDA49", "#EC8EF4", "#F0772D"], ink: "#F4F6FA" },
  light: { stripes: ["#22B8D1", "#8DB520", "#C95BD3", "#F0772D"], ink: "#15171C" },
};

/** What is written on a button in your own main color: the one of the two that reads better on it. */
export const ON_SOLID = { light: "#FFFFFF", dark: "#14171C" };

/** Sticky notes. */
export const PAPER = { sun: "#FFE58A", rose: "#FFC2D1", mint: "#BDEBC8", sky: "#BFDFFF", peach: "#FFD0A8" };

/** How much of a color shows, added to it: `t.accent + TINT.soft`. */
export const TINT = {
  wash: "14", // a dialog's title bar, a quiet row
  soft: "22", // a badge, a button, a selected row
  medium: "33", // a stronger badge, or a soft one or a close button under the pointer
  strong: "44", // a button under the pointer, a thin line
  line: "66", // an outline
  heavy: "88", // an outline that has to be seen
  bar: "AA", // a scroll bar in use
};

/** Indentation in code, one per level. */
export const RAINBOW = ["#FFFF4012", "#7FFF7F12", "#FF7FFF12", "#4FECEC12"];

/** What an action's color means, and the name it has in a theme file, which is Herdr's. `info` is the color of what is selected or has the keyboard too: there
 * the code says `t.accent`. */
export const ROLES = { positive: "done", negative: "blocked", warning: "working", info: "accent", neutral: "dim" };

/** The themes to choose from. With "system" it is Proton while the system is dark, and Light else: `dark` in the settings that the window keeps says which
 * (`takeSettings` in data.js).
 * `light`: is its background light. `file` is the whole theme, `ground` its background (tests/preferences.test.mjs compares the
 * two), `ink` and
 *  `rainbow` are what it has instead of the ones above. `actions` are the colors that mean something, by their role. The window takes them from the theme: see
 * ROLES. Nothing else may look like them. */
export const THEMES = {
  proton: {
    name: "Proton",
    file: "theme.json",
    ground: "#282C34",
    worktrees: PALETTE,
    actions: { positive: "#43D08A", negative: "#FF5C5C", warning: "#E0C285", info: "#5794FF", neutral: "#99A1AF" },
    ink: {},
    rainbow: RAINBOW.slice(),
  },
  light: {
    name: "Light",
    light: true,
    file: "theme.light.json",
    ground: "#FFFFFF",
    worktrees: LIGHT,
    actions: { positive: "#187533", negative: "#CA0F1A", warning: "#8A5A00", info: "#1B60CC", neutral: "#5B6573" },
    rainbow: ["#C9A80024", "#2E9E4F1C", "#B04FB01C", "#1D9A9A1C"],
    ink: {
      review: "#566173",
      talk: "#BF1F7C",
      ticket: "#0B5FD6",
      pull: "#7440C9",
      setup: "#7440C9",
      hold: "#6B5000",
      holdFill: "#FFEA94",
      holdOver: "#FFE16B",
      holdLine: "#DDB62B",
      shell: "#1A7F37",
      claude: "#AD4F28",
      codex: "#2A7463",
      gemini: "#2B5FD0",
      agent: "#AD4F28",
      header: "#DBE1EA",
    },
  },
  dark: {
    name: "Dark",
    file: "theme.dark.json",
    ground: "#141518",
    worktrees: PALETTE,
    actions: { positive: "#43D08A", negative: "#FF5252", warning: "#E8C07D", info: "#6EA8FF", neutral: "#8A919D" },
    ink: { header: "#08090A", hold: "#FFDF5E", holdFill: "#FFDF5E1F", holdOver: "#FFDF5E33", holdLine: "#A8933F" },
    rainbow: RAINBOW.slice(),
  },
};
export const themeOf = settings => THEMES[settings?.theme === "system" ? (settings.dark === false ? "light" : "proton") : settings?.theme] ?? THEMES.proton;
const PROTON = { ...INK };
/** Puts a theme's own INK and RAINBOW in place, for everything drawn after it. */
export function wear(settings) {
  const { ink, rainbow } = themeOf(settings);
  Object.assign(INK, PROTON, ink);
  Object.assign(RAINBOW, rainbow);
}

/** Code, by what a stretch of it is (syntax.js): for a dark and for a light background. tests/syntax.test.mjs checks that each can be read there. */
export const CODE = {
  dark: {
    plain: "#D7DAE0",
    keyword: "#C99BF0",
    string: "#9FD08A",
    "string.escape": "#6FD3D8",
    comment: "#8A93A5",
    function: "#74B4FF",
    type: "#E8C98A",
    variable: "#F0919B",
    number: "#E3A877",
    constant: "#6FD3D8",
    boolean: "#E3A877",
    operator: "#B4BCCB",
    punctuation: "#98A1B2",
  },
  light: {
    plain: "#1F2328",
    keyword: "#A3218E",
    string: "#1B6E3C",
    "string.escape": "#0B6B78",
    comment: "#66707C",
    function: "#1F5FBF",
    type: "#8A5300",
    variable: "#B02A37",
    number: "#A34A00",
    constant: "#0B6B78",
    boolean: "#A34A00",
    operator: "#4B5563",
    punctuation: "#5B6470",
  },
};
