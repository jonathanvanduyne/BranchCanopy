// Every color of BranchCanopy that isn't the theme's, by name. The other files take colors only from here and from Herdr's theme(),
// whose names BranchCanopy's theme.json fills in; tests/colors.test.mjs holds them to it. Without imports, so that Node can test it.

/** One per worktree, in the order they are given out. They only tell worktrees apart: green, red, amber, yellow and blue belong to the actions (`actions` below), and none of these comes near
 *  one. tests/colors.test.mjs measures that. LIGHT is the same for a light background. */
export const PALETTE = ["#44E1F9", "#BDDA49", "#EC8EF4", "#F0772D", "#958AE4", "#FEB2C1", "#4AA7B7", "#A1BB8D", "#CD7B9D", "#5EB03D"];
const LIGHT = ["#107C8B", "#3D35C2", "#B85207", "#9921A4", "#35590A", "#7A5AEC", "#D42975", "#92618E", "#593F74", "#990A39"];

/** Colors with one meaning, as they are in Proton. `wear` changes the ones another theme has its own for. */
export const INK = {
  review: "#C5CCD6", // a teammate's work
  talk: "#FF7AC6", // unresolved comments: not a color of the to-dos
  ticket: "#4C9AFF", pull: "#B794F6", // where a line in Updates comes from
  setup: "#B794F6",
  // A worktree that is on hold: a clear yellow, next to the sand of something to do. The writing, what is behind it, the same under the pointer, and the outline.
  hold: "#F5D76E", holdFill: "#F5D76E22", holdOver: "#F5D76E33", holdLine: "#A89350",
  shell: "#8BD49C", // a plain terminal, next to the AI tools' colors
  claude: "#E08B6D", codex: "#7FB8A4", gemini: "#7BA7F7", agent: "#E08B6D", // agent: any other AI tool
  header: "#15171C", // darker than anything in the theme: the row that picks the worktree stands above the windows showing it
  pencil: "#33302A", // what is written on a sticky note
  clear: "#00000000",
};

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

/** The themes to choose from. `file` is the whole theme, `ground` its background (tests/preferences.test.mjs compares the two), `ink` and
 *  `rainbow` are what it has instead of the ones above. `actions` are the colors that mean something, under the names they have in the theme, where the window takes them from:
 *  positive is `done`, negative `blocked`, warning `working`, info `accent`, neutral `dim`. Nothing else may look like them. */
export const THEMES = {
  proton: { name: "Proton", file: "theme.json", ground: "#282C34", worktrees: PALETTE, actions: { done: "#43D08A", blocked: "#FF3D3D", working: "#E0C285", accent: "#518FFF", dim: "#6B727E" }, ink: {}, rainbow: RAINBOW.slice() },
  light: { name: "Light", file: "theme.light.json", ground: "#FFFFFF", worktrees: LIGHT, actions: { done: "#1A7F37", blocked: "#D9101C", working: "#8A5A00", accent: "#1F6FEB", dim: "#717B8A" }, rainbow: ["#C9A80024", "#2E9E4F1C", "#B04FB01C", "#1D9A9A1C"],
    ink: { review: "#566173", talk: "#BF1F7C", ticket: "#0B5FD6", pull: "#7440C9", setup: "#7440C9", hold: "#6B5000", holdFill: "#FFEA94", holdOver: "#FFE16B", holdLine: "#DDB62B", shell: "#1A7F37", claude: "#AD4F28", codex: "#2A7463", gemini: "#2B5FD0",
      agent: "#AD4F28", header: "#DBE1EA" } },
  dark: { name: "Dark", file: "theme.dark.json", ground: "#141518", worktrees: PALETTE, actions: { done: "#43D08A", blocked: "#FF3D3D", working: "#E8C07D", accent: "#6EA8FF", dim: "#6E7580" }, ink: { header: "#08090A", hold: "#FFDF5E", holdFill: "#FFDF5E1F", holdOver: "#FFDF5E33", holdLine: "#A8933F" }, rainbow: RAINBOW.slice() },
};
export const themeOf = settings => THEMES[settings?.theme] ?? THEMES.proton;
const PROTON = { ...INK };
/** Puts a theme's own INK and RAINBOW in place, for everything drawn after it. */
export function wear(settings) {
  const { ink, rainbow } = themeOf(settings);
  Object.assign(INK, PROTON, ink); Object.assign(RAINBOW, rainbow);
}

/** Code, by what a stretch of it is (syntax.js): for a dark and for a light background. tests/syntax.test.mjs checks that each can be read there. */
export const CODE = {
  dark: { plain: "#D7DAE0", keyword: "#C99BF0", string: "#9FD08A", "string.escape": "#6FD3D8", comment: "#8A93A5", function: "#74B4FF", type: "#E8C98A", variable: "#F0919B",
    number: "#E3A877", constant: "#6FD3D8", boolean: "#E3A877", operator: "#B4BCCB", punctuation: "#98A1B2" },
  light: { plain: "#1F2328", keyword: "#A3218E", string: "#1B6E3C", "string.escape": "#0B6B78", comment: "#66707C", function: "#1F5FBF", type: "#8A5300", variable: "#B02A37",
    number: "#A34A00", constant: "#0B6B78", boolean: "#A34A00", operator: "#4B5563", punctuation: "#5B6470" },
};
