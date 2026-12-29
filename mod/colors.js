// Every color of BranchCanopy that isn't the theme's, by name. The other files take colors only from here and from Herdr's theme(),
// whose names BranchCanopy's theme.json fills in; tests/colors.test.mjs holds them to it. Without imports, so that Node can test it.

/** One per worktree, in the order they are given out. */
export const PALETTE = ["#539AFC", "#43D08A", "#E0C285", "#C678DD", "#70E1E8", "#FF8A5C", "#F0719B", "#A3BE5C", "#9A8CFF", "#D0A98F"];

/** Colors with one meaning, as they are in Proton. `wear` changes the ones another theme has its own for. */
export const INK = {
  review: "#C5CCD6", // a teammate's work
  talk: "#FF7AC6", // unresolved comments: not a color of the to-dos
  ticket: "#4C9AFF", pull: "#B794F6", // where a line in Updates comes from
  setup: "#B794F6",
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
 *  `rainbow` are what it has instead of the ones above. */
export const THEMES = {
  proton: { name: "Proton", file: "theme.json", ground: "#282C34", ink: {}, rainbow: RAINBOW.slice() },
  light: { name: "Light", file: "theme.light.json", ground: "#FFFFFF", rainbow: ["#C9A80024", "#2E9E4F1C", "#B04FB01C", "#1D9A9A1C"],
    ink: { review: "#566173", talk: "#BF1F7C", ticket: "#0B5FD6", pull: "#7440C9", setup: "#7440C9", shell: "#1A7F37", claude: "#AD4F28", codex: "#2A7463", gemini: "#2B5FD0",
      agent: "#AD4F28", header: "#DBE1EA" } },
  dark: { name: "Dark", file: "theme.dark.json", ground: "#141518", ink: { header: "#08090A" }, rainbow: RAINBOW.slice() },
};
export const themeOf = settings => THEMES[settings?.theme] ?? THEMES.proton;
const PROTON = { ...INK };
/** Puts a theme's own INK and RAINBOW in place, for everything drawn after it. */
export function wear(settings) {
  const { ink, rainbow } = themeOf(settings);
  Object.assign(INK, PROTON, ink); Object.assign(RAINBOW, rainbow);
}

/** Code, where the theme's own color is missing or too hard to read: One Dark and GitHub Light. */
export const CODE = {
  dark: { plain: "#d4d4d4", keyword: "#c678dd", string: "#98c379", comment: "#7f848e", function: "#61afef", type: "#e5c07b", number: "#d19a66",
    constant: "#56b6c2", boolean: "#d19a66", operator: "#abb2bf", punctuation: "#8b929e", variable: "#e06c75", "string.escape": "#56b6c2" },
  light: { plain: "#1f2328", keyword: "#cf222e", string: "#0a3069", comment: "#6e7781", function: "#8250df", type: "#953800", number: "#0550ae",
    constant: "#0550ae", boolean: "#0550ae", operator: "#57606a", punctuation: "#57606a", variable: "#953800", "string.escape": "#0a3069" },
};
