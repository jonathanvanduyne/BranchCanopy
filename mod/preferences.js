// The settings dialog's tabs for taste: how BranchCanopy looks and what it tells you. Everything shows at once and can be undone the
// same way, so nothing here asks for a confirmation. The dialog itself is setup.js; `prefer` and `bring` are its methods.
import { div } from "gpui-kit";
import { Popover, h_flex, v_flex } from "gpui-base";

import { button, closeX } from "./button.js";
import { THEMES, TINT, themeOf } from "./colors.js";
import { agentName, icon, inNoteFont, prefers, press } from "./data.js";
import { CARD_ICONS, CODE_SIZES, EDITORS, NOTE_FONTS, OPEN_CHAT, REPO_HEADERS, editorsFound } from "./defaults.js";
import { field } from "./field.js";
import { kept } from "./kept.js";
import { worktreeColors } from "./palette.js";
import { ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { toggle } from "./toggle.js";

const ICONS = {
  ticket: ["mods/canopy/external.svg", "Ticket"],
  pull: ["mods/canopy/pull-request.svg", "Pull request"],
  stack: ["server", "App"],
  tests: ["mods/canopy/flask.svg", "Tests"],
};

/** A section: its name as a heading, and its settings in a box below. */
const group = (title, note, t, ...inside) =>
  v_flex()
    .flex_none()
    .gap(8)
    .child(
      v_flex()
        .gap(2)
        .child(div().text_size(TEXT.heading).font_bold().text_color(t.foreground).child(title))
        .when(Boolean(note), el => el.child(div().text_size(TEXT.body).text_color(t.muted).child(note))),
    )
    .child(v_flex().px(14).py(12).gap(10).rounded(ROUND.card).border_1().border_color(t.input).bg(t.background).children(inside));

/** One setting: what it does on the left, what changes it on the right. */
const row = (words, note, t, control) =>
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
  return press(row(words, note, t, toggle(on, t)).id(`prefer-${key}`), (_e, cx) => dialog.prefer(cx, key, !on));
}

/** The palettes you brought in. The one in use is always among them, also when it came with canopy.json. */
export function ownPalettes() {
  const all = kept.palettes.get() ?? [],
    now = kept.config.get()?.palette;
  return now && !all.some(p => p.name === now.name) ? [...all, now] : all;
}

/** A theme or a palette to pick, with its first colors on its own background. */
function swatch(id, name, settings, on, t, fn, remove) {
  return press(
    v_flex()
      .id(`colors-${id}`)
      .flex_none()
      .w(148)
      .rounded(ROUND.card)
      .overflow_hidden()
      .border_2()
      .border_color(on ? t.accent : t.input)
      .hover(s => s.border_color(on ? t.accent : t.dim))
      .child(
        h_flex()
          .h(38)
          .px(11)
          .gap(5)
          .items_center()
          .bg(themeOf(settings).ground)
          .children(
            worktreeColors(settings)
              .slice(0, 6)
              .map(color => div().w(14).h(14).rounded(circle(14)).bg(color)),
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
    swatch(id, theme.name, { theme: id }, !palette && theme === now, t, (_e, cx) => dialog.wear(cx, id)),
  );
  const own = ownPalettes().map((p, i) =>
    swatch(
      `own-${i}`,
      p.name,
      { ...settings, palette: p },
      p.name === palette?.name,
      t,
      (_e, cx) => dialog.prefer(cx, "palette", p),
      closeX(`drop-palette-${i}`, 20, "Remove this palette", t, (_e, cx) => dialog.dropPalette(cx, p.name)),
    ),
  );
  return group(
    "Colors",
    "The whole window, or your own colors on top of the theme you are in",
    t,
    h_flex()
      .flex_wrap()
      .gap(8)
      .children([...themes, ...own]),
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
function cards(dialog, t) {
  const on = prefers("card_icons");
  return h_flex()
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
}

/** A list to choose one value of a preference from. `choices`: {value: name}. `look` may dress a name up. `unlisted` is what to show
 * when the value in use is not among the choices. Only one list is open at a time. */
function choice(dialog, key, choices, t, look = el => el, unlisted = "") {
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

/** Smaller and larger, next to a line of code in that size. */
function codeSize(dialog, t) {
  const size = prefers("code_size"),
    [least, most] = CODE_SIZES;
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
          (_e, cx) => dialog.prefer(cx, "code_size", to),
        );
  return row(
    "Text size",
    null,
    t,
    h_flex()
      .flex_none()
      .gap(6)
      .items_center()
      .child(step("code-smaller", "minus", size - 1))
      .child(h_flex().w(26).justify_center().text_size(TEXT.control).child(String(size)))
      .child(step("code-larger", "plus", size + 1)),
  );
}

export const lookTab = (dialog, t) => [
  colors(dialog, t),
  group("Several repositories", "How the header shows them. With one repository nothing changes", t, repoHeaders(dialog, t)),
  group("Worktree cards", "What you want in the menu behind the three dots", t, cards(dialog, t)),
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
    setting(dialog, "logo", "Logo in the corner", "Off, your worktrees get its room", t),
    setting(dialog, "colored_frames", "Frames in the worktree's color", "Shows at a glance which worktree you are in", t),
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
  group("Code", "", t, codeSize(dialog, t), setting(dialog, "indent_rainbow", "Rainbow indentation", null, t), ...editor(dialog, t)),
];

export const noticesTab = (dialog, t) => [
  group(
    "Tell me when",
    "A notification, wherever you are",
    t,
    setting(dialog, "notify_claude", `${agentName()} is done or has a question`, null, t),
    setting(dialog, "notify_checks", "A check on my pull request fails", null, t),
    setting(dialog, "notify_bots", "A bot comments", "People's comments always reach you", t),
  ),
  group("Reviews", "", t, setting(dialog, "review_bots", "List pull requests by bots too", null, t)),
];
