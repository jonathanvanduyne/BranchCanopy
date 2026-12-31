// The settings dialog's tabs for taste: how BranchCanopy looks and what it tells you. Everything shows at once and can be undone the
// same way, so nothing here asks for a confirmation. The dialog itself is setup.js; `prefer` and `bring` are its methods.
import { div } from "gpui-kit";
import { Popover, h_flex, v_flex } from "gpui-base";
import { fonts, playSound, settings } from "herdr";

import { button, closeX, tab } from "./button.js";
import { THEMES, TINT, themeOf } from "./colors.js";
import { agentName, icon, inNoteFont, prefers, press } from "./data.js";
import {
  CARD_ICONS,
  CARD_SHOWS,
  CHAT_SIZES,
  CODE_FONTS,
  CODE_SIZES,
  DENSITY,
  EDITORS,
  FONTS,
  LOOKS,
  MOTION,
  NOTE_FONTS,
  OPEN_CHAT,
  OPEN_WITH,
  REPO_HEADERS,
  SOUNDS,
  editorsFound,
  lookOf,
} from "./defaults.js";
import { field } from "./field.js";
import { kept } from "./kept.js";
import { worktreeColors } from "./palette.js";
import { nothing } from "./notice.js";
import { HEIGHT, ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { toggle } from "./toggle.js";

const ICONS = {
  ticket: ["mods/canopy/external.svg", "Ticket"],
  pull: ["mods/canopy/pull-request.svg", "Pull request"],
  stack: ["server", "App"],
  tests: ["mods/canopy/flask.svg", "Tests"],
};

let wanted = ""; // what you look for, in small letters, while the tab is drawn
const found = (...words) => !wanted || words.some(w => (Array.isArray(w) ? w.join(" ") : (w ?? "")).toLowerCase().includes(wanted));
/** Something in a section that is found by these words. */
class Known {
  constructor(el, words) {
    this.el = el;
    this.found = found(...words);
  }
}
const known = (el, ...words) => new Known(el, words);
/** A section: its name as a heading, and its settings in a box below. While you look for something, only those with it. */
function group(title, note, t, ...all) {
  const whole = wanted && found(title, note),
    inside = all.flat().filter(x => x && (!wanted || whole || (x instanceof Known && x.found)));
  if (!inside.length) return null;
  return v_flex()
    .flex_none()
    .gap(8)
    .child(
      v_flex()
        .gap(2)
        .child(div().text_size(TEXT.heading).font_bold().text_color(t.foreground).child(title))
        .when(Boolean(note), el => el.child(div().text_size(TEXT.body).text_color(t.muted).child(note))),
    )
    .child(
      v_flex()
        .px(14)
        .py(12)
        .gap(10)
        .rounded(ROUND.card)
        .border_1()
        .border_color(t.input)
        .bg(t.background)
        .children(inside.map(x => (x instanceof Known ? x.el : x))),
    );
}

/** One setting: what it does on the left, what changes it on the right. `more`: other words to find it by. */
const row = (words, note, t, control, more = "") => known(line(words, note, t, control), words, note, more);
const line = (words, note, t, control) =>
  h_flex()
    .min_h(32)
    .gap(14)
    .items_center()
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(div().text_size(TEXT.control).child(words))
        .when(Boolean(note), el => el.child(div().text_size(TEXT.small).line_height("16px").text_color(t.dim).child(note))),
    )
    .child(control);

/** An on/off switch for one preference. Its whole row can be clicked. */
function setting(dialog, key, words, note, t) {
  const on = prefers(key);
  return known(
    press(line(words, note, t, toggle(on, t)).id(`prefer-${key}`), (_e, cx) => dialog.prefer(cx, key, !on)),
    words,
    note,
  );
}

/** The same for another page. */
export const toggled = (...what) => setting(...what).el;

/** The palettes you brought in. The one in use is always among them, also when it came with canopy.json. */
export function ownPalettes() {
  const all = kept.palettes.get() ?? [],
    now = kept.config.get()?.palette;
  return now && !all.some(p => p.name === now.name) ? [...all, now] : all;
}

/** A theme or a palette to pick, with its first colors on its own background. */
function swatch(id, name, settings, on, t, fn, { remove, other = null } = {}) {
  return press(
    v_flex()
      .id(`colors-${id}`)
      .flex_1()
      .min_w(108)
      .max_w(148)
      .rounded(ROUND.card)
      .overflow_hidden()
      .border_2()
      .border_color(on ? t.accent : t.input)
      .hover(s => s.border_color(on ? t.accent : t.dim))
      .child(
        h_flex()
          .h(38)
          .children(
            // The one that follows the system is half of each.
            (other ? [settings, other] : [settings]).map((settings, _i, both) =>
              h_flex()
                .flex_1()
                .h_full()
                .px(9)
                .gap(4)
                .items_center()
                .overflow_hidden()
                .bg(themeOf(settings).ground)
                .children(
                  worktreeColors(settings)
                    .slice(0, 6 / both.length)
                    .map(color => div().flex_none().w(11).h(11).rounded(circle(11)).bg(color)),
                ),
            ),
          ),
      )
      .child(
        h_flex()
          .h(30)
          .pl(11)
          .pr(5)
          .gap(4)
          .items_center()
          .bg(on ? t.accent + TINT.soft : t.raised)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(TEXT.body)
              .font_medium()
              .text_color(on ? t.foreground : t.muted)
              .child(name),
          )
          .children(remove ? [remove] : []),
      ),
    fn,
  );
}

/** Proton, Light or Dark, and palettes of your own from a file or from what you copied. Those go on top of the theme you are in. */
function colors(dialog, t) {
  const settings = kept.config.get(),
    palette = settings?.palette ?? null,
    now = themeOf(settings);
  const small = (id, words, tip, fn) => button(id, words, "quiet", t, fn, { size: "compact", tip });
  const themes = Object.entries(THEMES).map(([id, theme]) =>
    swatch(id, theme.name, { theme: id }, !palette && theme === now && settings?.theme !== "system", t, (_e, cx) => dialog.wear(cx, id)),
  );
  const follows = settings?.theme === "system",
    system = swatch("system", "As the system", { theme: "light" }, !palette && follows, t, (_e, cx) => dialog.wear(cx, "system"), {
      other: { theme: "proton" },
    });
  const own = ownPalettes().map((p, i) =>
    swatch(`own-${i}`, p.name, { ...settings, palette: p }, p.name === palette?.name, t, (_e, cx) => dialog.prefer(cx, "palette", p), {
      remove: closeX(`drop-palette-${i}`, 20, "Remove this palette", t, (_e, cx) => dialog.dropPalette(cx, p.name)),
    }),
  );
  return group(
    "Colors",
    "The whole window, or your own colors on top of the theme you are in",
    t,
    known(
      v_flex()
        .gap(8)
        .child(
          h_flex()
            .gap(8)
            .children([...themes, system]),
        )
        .children(own.length ? [h_flex().flex_wrap().gap(8).children(own)] : []),
      "theme dark light system palette",
      ...Object.values(THEMES).map(x => x.name),
    ),
    h_flex()
      .gap(8)
      .items_center()
      .child(div().text_size(TEXT.body).text_color(t.muted).child("Add your own:"))
      .child(
        small(
          "palette-file",
          "Choose a file",
          "CSS, design tokens, a Tailwind file, a VS Code theme, a GIMP palette, or any text with colors in it",
          (_e, cx) => dialog.chooseColors(cx),
        ),
      )
      .child(
        small("palette-paste", "Paste", "Copy some colors first, like #0B5FFF, #FF6B35, or a coolors.co link", (_e, cx) => {
          const text = cx.read_from_clipboard();
          cx.spawn(cx => dialog.bring(cx, text, "Pasted colors"));
        }),
      ),
  );
}

/** A small picture of the header, for each way to show several repositories. */
function sketch(id, t) {
  const colors = worktreeColors(kept.config.get()),
    dot = (i, size = 6) =>
      div()
        .flex_none()
        .size(size)
        .rounded(circle(size))
        .bg(colors[i % colors.length]),
    word = (w, color = t.dim) => div().flex_none().w(w).h(4).rounded(circle(4)).bg(color),
    card = i =>
      h_flex().flex_none().h(12).px(SPACE.tight).gap(3).items_center().rounded(ROUND.hair).border_1().border_color(colors[i]).child(dot(i, 4)).child(word(14)),
    line = (...all) => h_flex().h(16).gap(SPACE.tight).items_center().children(all);
  if (id === "rows") return [line(word(16, t.foreground), dot(0), dot(1), word(14), dot(2), dot(3)), line(card(0), card(1), word(8, t.positive))];
  if (id === "next")
    return [
      line(
        word(16, t.foreground),
        card(0),
        card(1),
        h_flex()
          .h(12)
          .px(SPACE.tight)
          .gap(3)
          .items_center()
          .rounded(ROUND.hair)
          .bg(colors[2] + TINT.medium)
          .child(dot(2, 4))
          .child(word(14, colors[2])),
      ),
    ];
  return [line(word(10), dot(0), dot(1), word(12, t.foreground), card(2), word(10), dot(3), dot(4))];
}
/** How the header shows several repositories. */
function repoHeaders(dialog, t) {
  const now = prefers("repo_header");
  return h_flex()
    .gap(SPACE.normal)
    .children(
      Object.entries(REPO_HEADERS).map(([id, [name, about]]) =>
        press(
          v_flex()
            .id(`header-${id}`)
            .flex_1()
            .min_w(0)
            .rounded(ROUND.card)
            .overflow_hidden()
            .border_2()
            .border_color(id === now ? t.accent : t.input)
            .hover(s => s.border_color(id === now ? t.accent : t.dim))
            .child(v_flex().h(46).px(SPACE.roomy).justify_center().overflow_hidden().bg(t.chrome).children(sketch(id, t)))
            .child(
              v_flex()
                .flex_1()
                .px(SPACE.roomy)
                .py(SPACE.close)
                .gap(1)
                .bg(id === now ? t.accent + TINT.soft : t.raised)
                .child(div().text_size(TEXT.body).font_medium().text_color(t.foreground).child(name))
                .child(div().text_size(TEXT.small).line_height("16px").text_color(t.muted).child(about)),
            ),
          (_e, cx) => dialog.prefer(cx, "repo_header", id),
        ),
      ),
    );
}

/** What the menu on a card offers. */
function cardMenu(dialog, t) {
  const on = prefers("card_icons");
  const picks = h_flex()
    .flex_wrap()
    .gap(6)
    .children(
      CARD_ICONS.map(id =>
        dialog.pick(`icon-${id}`, ICONS[id][1], ICONS[id][0], t.accent, on.includes(id), t, (_e, cx) =>
          dialog.prefer(
            cx,
            "card_icons",
            CARD_ICONS.filter(i => on.includes(i) !== (i === id)),
          ),
        ),
      ),
    );
  return known(
    v_flex().gap(6).child(div().text_size(TEXT.control).child("Its menu behind the three dots has")).child(picks),
    "Its menu behind the three dots has",
    ...Object.values(ICONS).map(([, name]) => name),
  );
}

/** A list to choose one value of a preference from. `choices`: {value: name}. `look` may dress a name up. `unlisted` is what to show
 * when the value in use is not among the choices. `then`: what else a choice does. Only one list is open at a time. */
function choice(dialog, key, choices, t, look = el => el, unlisted = "", then = () => {}) {
  const now = prefers(key),
    show = (open, cx) => {
      dialog.picking = open ? key : null;
      cx.notify();
    };
  const name = id => look(div().flex_1().min_w(0).truncate(), id).child(choices[id] ?? unlisted);
  return Popover.new(key)
    .anchor("bottom_right")
    .open(dialog.picking === key)
    .on_open_change(show)
    .trigger(
      h_flex()
        .id(`${key}-open`)
        .flex_none()
        .w(180)
        .h(30)
        .px(10)
        .gap(6)
        .items_center()
        .rounded(ROUND.control)
        .bg(t.raised)
        .border_1()
        .border_color(t.input)
        .text_size(TEXT.control)
        .cursor_pointer()
        .hover(s => s.bg(t.hover))
        .child(name(now))
        .child(icon("chevron-down", 12, t.dim)),
    )
    .content(
      v_flex()
        .w(180)
        .p(4)
        .gap(2)
        .rounded(ROUND.control)
        .bg(t.popover)
        .border_1()
        .border_color(t.border)
        .shadow_lg()
        .text_size(TEXT.control)
        .text_color(t.foreground)
        .children(
          Object.keys(choices).map(id =>
            press(
              h_flex()
                .id(`${key}-${id}`)
                .h(28)
                .px(8)
                .gap(6)
                .items_center()
                .rounded(ROUND.item)
                .hover(s => s.bg(t.selected))
                .child(name(id))
                .when(id === now, el => el.child(icon("check", 13, t.accent))),
              (_e, cx) => {
                show(false, cx);
                dialog.prefer(cx, key, id);
                then(id);
              },
            ),
          ),
        ),
    );
}

/** The fonts, each written in itself. */
const noteFont = (dialog, t) => choice(dialog, "note_font", Object.fromEntries(Object.entries(NOTE_FONTS).map(([id, [name]]) => [id, name])), t, inNoteFont);

/** Your own editor, for the button above a file: those that this computer has, and any other by its command. */
function editor(dialog, t) {
  const here = dialog.state?.editors,
    name = EDITORS[prefers("editor")],
    unlisted = here ? `${name} (not found)` : name;
  return [
    row("Open files in", "The button above a file opens it there, at the same line", t, choice(dialog, "editor", editorsFound(here), t, undefined, unlisted)),
    ...(prefers("editor") === "other"
      ? [
          v_flex()
            .gap(4)
            .child(field("editor-command", dialog.opener, dialog.opening, t))
            .child(
              div()
                .text_size(TEXT.small)
                .line_height("16px")
                .text_color(t.dim)
                .child("The command of an editor with a window of its own. $FILE, $LINE and $FOLDER are filled in."),
            ),
        ]
      : []),
  ];
}

/** Smaller and larger. `least` and `most`: how far it goes, `now`: what it is, also when Herdr says so. */
function sizes(dialog, key, words, note, now, [least, most], t) {
  const step = (id, mark, to) =>
    to < least || to > most
      ? h_flex()
          .w(28)
          .h(28)
          .items_center()
          .justify_center()
          .opacity(0.4)
          .child(icon(mark, 13, t.dim))
      : press(
          h_flex()
            .id(id)
            .w(28)
            .h(28)
            .items_center()
            .justify_center()
            .rounded(ROUND.control)
            .bg(t.raised)
            .hover(s => s.bg(t.hover))
            .child(icon(mark, 13, t.foreground)),
          (_e, cx) => dialog.prefer(cx, key, to),
        );
  return row(
    words,
    note,
    t,
    h_flex()
      .flex_none()
      .gap(6)
      .items_center()
      .child(step(`${key}-smaller`, "minus", now - 1))
      .child(h_flex().w(26).justify_center().text_size(TEXT.control).child(String(now)))
      .child(step(`${key}-larger`, "plus", now + 1)),
    "text size larger smaller",
  );
}

/** A font: Herdr's own, or one of those that this computer has. The one in use is always among them. */
function font(dialog, key, words, note, all, t) {
  const here = new Set(fonts()),
    now = prefers(key),
    list = [...new Set([...all.filter(f => here.has(f)), ...(now ? [now] : [])])];
  return row(
    words,
    note,
    t,
    choice(dialog, key, Object.fromEntries([["", "As it comes"], ...list.map(f => [f, f])]), t, (el, id) => (id ? el.font_family(id) : el)),
  );
}
/** What a card says. */
function cardShows(dialog, t) {
  const on = prefers("card_shows"),
    all = Object.keys(CARD_SHOWS);
  return known(
    v_flex()
      .gap(6)
      .child(div().text_size(TEXT.control).child("A card says"))
      .child(
        h_flex()
          .flex_wrap()
          .gap(6)
          .children(
            all.map(id =>
              dialog.pick(`card-${id}`, CARD_SHOWS[id], on.includes(id) ? "check" : "plus", t.accent, on.includes(id), t, (_e, cx) =>
                dialog.prefer(
                  cx,
                  "card_shows",
                  all.filter(i => on.includes(i) !== (i === id)),
                ),
              ),
            ),
          ),
      ),
    "A card says",
    ...Object.values(CARD_SHOWS),
  );
}
/** A small picture of the window in a look: its header, and which islands there are. */
function miniature(look, t) {
  const colors = worktreeColors(kept.config.get()),
    tight = look.density === "compact";
  const bar = w => div().flex_none().w(w).h(2).rounded(ROUND.hair).bg(t.input),
    island = lines =>
      v_flex()
        .p(3)
        .gap(tight ? 2 : 4)
        .overflow_hidden()
        .rounded(ROUND.hair)
        .border_1()
        .border_color(look.colored_frames ? colors[0] : t.input)
        .children(Array.from({ length: tight ? lines + 1 : lines }, (_, i) => bar([14, 9, 12, 7][i % 4]))),
    dots = (some, size) =>
      h_flex()
        .gap(2)
        .children(some.map(i => div().flex_none().size(size).rounded(circle(size)).bg(colors[i])));
  const files = island(4).flex_1().h_full();
  return v_flex()
    .h(54)
    .p(5)
    .gap(3)
    .bg(t.chrome)
    .children(look.repo_header === "rows" ? [dots([0, 1, 2, 3], 3), dots([0, 1], 4)] : [dots(look.repo_header === "next" ? [0] : [0, 1, 2], 4)])
    .child(
      h_flex()
        .flex_1()
        .min_h(0)
        .gap(3)
        .children(look.open_with === "focus" ? [files] : [v_flex().flex_1().h_full().gap(3).child(island(1)).child(island(2).flex_1()), files]),
    );
}
/** Whole looks. Each is a start: what you change after that stays. */
function looks(dialog, t) {
  const now = lookOf(prefers),
    tile = ([id, [name, about, look]]) =>
      press(
        v_flex()
          .id(`look-${id}`)
          .flex_1()
          .min_w(0)
          .rounded(ROUND.card)
          .overflow_hidden()
          .border_2()
          .border_color(id === now ? t.accent : t.input)
          .hover(s => s.border_color(id === now ? t.accent : t.dim))
          .tooltip(about)
          .child(miniature(look, t))
          .child(
            h_flex()
              .h(HEIGHT.compact)
              .justify_center()
              .items_center()
              .bg(id === now ? t.accent + TINT.soft : t.raised)
              .text_size(TEXT.small)
              .font_medium()
              .text_color(id === now ? t.foreground : t.muted)
              .child(name),
          ),
        (_e, cx) => dialog.preferAll(cx, look),
      );
  return known(
    v_flex()
      .gap(SPACE.normal)
      .child(h_flex().gap(SPACE.normal).children(Object.entries(LOOKS).map(tile)))
      .child(
        div()
          .text_size(TEXT.small)
          .text_color(t.dim)
          .child(now ? LOOKS[now][1] : "Your own mix"),
      ),
    ...Object.values(LOOKS).flatMap(([name, about]) => [name, about]),
  );
}
const names = all => Object.fromEntries(Object.entries(all).map(([id, name]) => [id, Array.isArray(name) ? name[0] : name]));

/** The pages, each with its sections. Whoever looks for something looks in all of them. */
const PAGES = { theme: "Theme", header: "Header", window: "Window", code: "Code" };
const pages = (dialog, t) => ({
  theme: [
    group("Start from a look", "It sets several of the things below at once", t, looks(dialog, t)),
    colors(dialog, t),
    group(
      "Text",
      "",
      t,
      font(dialog, "font", "Font", "Of the window", FONTS, t),
      font(dialog, "code_font", "Font for code", "In the editor, the chat and the terminals", CODE_FONTS, t),
      sizes(dialog, "chat_size", "Size in the chat", "And in the terminals", prefers("chat_size") || Math.round(settings().font_size ?? 14), CHAT_SIZES, t),
      row("Rows in lists", "Files, changes and the first screen", t, choice(dialog, "density", names(DENSITY), t), "density compact roomy space"),
    ),
  ],
  header: [
    group(
      "Several repositories",
      "How the header shows them. With one repository nothing changes",
      t,
      known(repoHeaders(dialog, t), ...Object.values(REPO_HEADERS).flat()),
    ),
    group("Worktree cards", "", t, cardShows(dialog, t), cardMenu(dialog, t)),
  ],
  window: [
    group(
      "Opening worktrees",
      "",
      t,
      setting(dialog, "push_new", "Push the new branch right away", "Off, it stays on this computer until you publish it", t),
      row("With an earlier chat", "When you open a worktree, or after a restart", t, choice(dialog, "open_chat", OPEN_CHAT, t)),
    ),
    group(
      "Window",
      "",
      t,
      row("When BranchCanopy opens, show", "The islands beside the chat", t, choice(dialog, "open_with", OPEN_WITH, t), "islands focus summary files"),
      row("What moves", "Menus that slide, dots that glide", t, choice(dialog, "motion", MOTION, t), "motion animation less"),
      setting(dialog, "logo", "Logo in the corner", "Off, your worktrees get its room", t),
      setting(dialog, "colored_frames", "Frames in the worktree's color", "Shows at a glance which worktree you are in", t),
      setting(dialog, "messages", "Chat as messages", "With buttons for what Claude Code asks. Its terminal stays one click away", t),
      setting(
        dialog,
        "plan_board",
        "Plan board",
        `${agentName()} keeps its plan on a board beside the chat. For that it gets a skill in your own folder of skills`,
        t,
      ),
      setting(dialog, "notes", "Sticky notes", "In the menu on a card. Those you write hang on the card", t),
      row("Sticky note font", null, t, noteFont(dialog, t)),
    ),
  ],
  code: [
    group(
      "Code",
      "",
      t,
      sizes(dialog, "code_size", "Text size", "In the editor", prefers("code_size"), CODE_SIZES, t),
      setting(dialog, "indent_rainbow", "Rainbow indentation", null, t),
      ...editor(dialog, t),
    ),
  ],
});
/** The pages' names, and a field to find something in all of them. */
export function lookTab(dialog, t) {
  wanted = dialog.find.value().trim().toLowerCase();
  try {
    const every = pages(dialog, t),
      page = dialog.page ?? "theme",
      some = (wanted ? Object.values(every).flat() : every[page]).filter(Boolean);
    return [
      h_flex()
        .flex_none()
        .gap(SPACE.hair)
        .items_center()
        .children(
          Object.entries(PAGES).map(([id, words]) =>
            tab(`look-page-${id}`, words, !wanted && id === page, null, t, () => {
              dialog.page = id;
              dialog.find.set_value("");
            }),
          ),
        )
        .child(div().flex_1())
        .child(field("settings-find", dialog.find, dialog.finding, t).w(190)),
      ...(some.length ? some : [nothing("No setting has that in it", t)]),
    ];
  } finally {
    wanted = "";
  }
}

export const noticesTab = (dialog, t) => [
  group(
    "Tell me when",
    "A notification, wherever you are",
    t,
    setting(dialog, "notify_claude", `${agentName()} is done or has a question`, null, t),
    setting(dialog, "notify_checks", "A check on my pull request fails", null, t),
    setting(dialog, "notify_bots", "A bot comments", "People's comments always reach you", t),
    row(
      "What you hear",
      "With each of these",
      t,
      choice(dialog, "sound", SOUNDS, t, undefined, "", id => id !== "none" && playSound(id)),
    ),
  ),
  group("Reviews", "", t, setting(dialog, "review_bots", "List pull requests by bots too", null, t)),
];
