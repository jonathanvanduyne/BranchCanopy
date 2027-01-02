// The timeline on the settings' page Releases: what isn't in main yet, what is newer than yours, where your window is, and everything that came before. update.py
// reads the stops from the release notes and from git: see `drawn` there.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { button } from "./button.js";
import { chip } from "./chip.js";
import { TINT } from "./colors.js";
import { icon, moves, openUrl, press, since } from "./data.js";
import { reach } from "./keys.js";
import { logo, logoColors } from "./logo.js";
import { legible } from "./palette.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT } from "./sizes.js";
import { change, free, leftFrom, newer, trying, updating } from "./updates.js";
import { many } from "./words.js";

const HOME = "https://github.com/jonathanvanduyne/BranchCanopy";
export const COLORS = { New: t => t.accent, Better: t => t.positive, Fixed: t => t.warning };
const colorOf = (kind, t) => COLORS[kind]?.(t) ?? t.dim;
const RAIL = 46, // what the line has for itself, left of the cards
  MIDDLE = 19, // of the line in it
  LEAF = 17,
  TOP = 20, // where a stop's leaf is
  ME = 38, // the mark of your window
  STEP = 74, // about one stop: as far as your window glides for each one that it passes
  FAR = 3,
  GLIDE = 900;

/** All stops in the order in which they show, each with a name for the page: [{ id, … }]. */
const stopsOf = v =>
  [...v.tries.map(s => ({ ...s, id: `try-${s.branch}` })), ...v.stops.map(s => ({ ...s, id: `had-${s.day}-${s.key}` }))].map((s, i, all) => ({
    ...s,
    nth: all.length - i,
  }));
/** The colors of the logo's awning. Every stop has one of them, counted from the first one, so that it keeps its own when new ones come. */
export const stripes = () => logoColors().stripes;
const inkOf = s => stripes()[(s.nth ?? 0) % stripes().length];
/** The stop where your window is: the branch that you try out, or the newest thing that yours has. */
export function hereOf(v) {
  const branch = trying(),
    all = stopsOf(v);
  if (branch)
    return (
      all.find(s => s.branch === branch) ?? {
        id: `own-${branch}`,
        title: branch,
        text: "It isn't on the line: it was merged since, or it comes from a folder of yours.",
        more: [],
        own: true,
        branch,
        sha: v.tip,
      }
    );
  return all.find(s => s.had) ?? null;
}
/** How many stops your window just passed, for it to glide the last ones: below zero when it comes from further up. It is asked at every drawing. */
function glides(dialog, here, all, cx) {
  const from = (dialog.hereWas ??= leftFrom() ?? here?.id);
  if (!here || from === here.id) return dialog.glide ?? 0;
  dialog.hereWas = here.id;
  const left = all.findIndex(s => s.id === from),
    passed = left - all.findIndex(s => s.id === here.id);
  if (!moves() || left < 0) return 0;
  dialog.up = passed > 0;
  dialog.glide = Math.max(-FAR, Math.min(FAR, passed));
  cx?.timer.after(60, cx => {
    dialog.glide = 0;
    cx.notify();
  });
  cx?.timer.after(GLIDE + 200, cx => {
    dialog.up = false;
    cx.notify();
  });
  return dialog.glide;
}

const LINES = {
  ahead: (el, ink) => el.w(3).bg(ink),
  past: (el, ink) => el.w(3).bg(ink + TINT.heavy),
  open: (el, ink) => el.w(0).border_l(2).border_dashed().border_color(ink),
};
/** A piece of the line, from `top` down to `bottom`, in the color of the stop that it comes from: [kind, ink]. */
const piece = ([kind, ink], top, bottom) =>
  LINES[kind](
    div()
      .absolute()
      .left(MIDDLE - 1)
      .top(top),
    ink,
  ).map(el => (bottom === null ? el.bottom(0) : el.h(bottom - top)));
/** A name on the line: a day, or what isn't merged yet. */
const section = (words, more, line, t) =>
  h_flex()
    .relative()
    .flex_none()
    .h(HEIGHT.control)
    .pl(RAIL)
    .pt(SPACE.tight)
    .gap(SPACE.normal)
    .items_center()
    .text_size(TEXT.small)
    .children(line ? [piece(line, 0, null)] : [])
    .child(div().font_semibold().text_color(t.muted).child(words))
    .children(more ? [div().text_color(t.dim).child(more)] : []);

/** One small thing that came along. */
const small = (i, t) =>
  h_flex()
    .gap(SPACE.normal)
    .items_start()
    .child(
      h_flex()
        .flex_none()
        .w(46)
        .child(chip(i.kind, colorOf(i.kind, t), t)),
    )
    .child(div().flex_1().min_w(0).text_size(TEXT.body).line_height("18px").text_color(t.muted).child([i.title, i.text].filter(Boolean).join(" ")));
const first = text => text.split(/(?<=[.!?])\s+/)[0];

/** Its pull request, which opens on GitHub. */
const pull = (s, i, t) =>
  press(
    reach(
      div()
        .id(`stop-pr-${i}`)
        .flex_none()
        .text_size(TEXT.small)
        .text_color(t.dim)
        .hover(el => el.underline().text_color(t.foreground))
        .tooltip("Open the pull request on GitHub"),
      t,
      { line: false },
    ),
    (_e, cx) => {
      cx.stop_propagation();
      openUrl(cx, `${HOME}/pull/${s.pr}`);
    },
  ).child(`#${s.pr}`);

/** One stop. `state`: "open" isn't merged, "ahead" is newer than yours, "here" is yours, "past" is older. */
function stop(dialog, s, i, { state, above, below, glide }, v, t) {
  const open = dialog.picked === s.id,
    sure = open && Boolean(s.sha) && dialog.sure === s.sha, // not when it was changed since you were asked
    here = state === "here",
    ink = inkOf(s),
    short = first(s.text),
    more = s.more.length + (short === s.text ? 0 : 1),
    other = s.kind && s.kind !== "New", // most of them are
    facts = other || (s.branch && !s.own) || (s.more.length && (!open || sure)),
    // Going there: not while another one is on its way, and never to one that has no way back.
    // There is a newer one of the branch that you try: other code than the one you said yes to, so you are asked again.
    again = here && Boolean(s.branch) && newer(),
    goes = !here && s.can && !updating() && (state === "open" || (state === "past" && open)), // the way back only on the one that you picked
    pick = (on, really) => () => {
      dialog.picked = on ? s.id : null;
      dialog.sure = on && really ? s.sha : null;
    };
  const card = press(
    reach(
      v_flex()
        .id(`stop-${i}`)
        .px(SPACE.wide)
        .py(SPACE.normal)
        .gap(SPACE.hair)
        .rounded(ROUND.card)
        .border_1()
        .border_color(here ? t.accent + TINT.line : open ? ink + TINT.heavy : t.popover)
        .bg(here ? t.accent + TINT.wash : open ? t.hover : t.popover)
        .hover(el => (here ? el.bg(t.accent + TINT.soft) : el.bg(t.hover).border_color(ink + TINT.line))),
      t,
    ),
    pick(!open, false),
  )
    .child(
      h_flex()
        .min_h(HEIGHT.small)
        .gap(SPACE.normal)
        .items_center()
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .gap(SPACE.normal)
            .items_center()
            .child(
              div()
                .min_w(0)
                .flex_shrink_1()
                .when(sure, el => el.max_h(44).overflow_hidden())
                .text_size(TEXT.title)
                .font_semibold()
                .text_color(state === "past" ? t.muted : t.foreground)
                .child(s.title),
            )
            .children(s.pr ? [pull(s, i, t)] : []),
        )
        .children(
          here
            ? [
                h_flex()
                  .flex_none()
                  .h(HEIGHT.small)
                  .items_center()
                  .text_size(TEXT.body)
                  .font_semibold()
                  .text_color(legible(t.accent, t))
                  .child("Your window is here"),
              ]
            : goes
              ? [
                  // No higher than the row, or the title would jump when you open it.
                  h_flex()
                    .flex_none()
                    .h(HEIGHT.small)
                    .items_center()
                    .child(
                      button(
                        `stop-go-${i}`,
                        sure ? "Not now" : state === "open" ? "Try it" : "Go back here",
                        "quiet",
                        t,
                        pick(!sure || state === "past", !sure),
                        {
                          size: "compact",
                          ...free(),
                        },
                      ),
                    ),
                ]
              : [],
        )
        .children(more || (state === "past" && s.can) ? [icon(open ? "chevron-down" : "chevron-right", ICON.small, t.dim)] : []),
    )
    .children(
      s.text
        ? [
            div()
              .text_size(TEXT.body)
              .line_height("18px")
              .when(sure, el => el.max_h(36).overflow_hidden())
              .text_color(state === "past" ? t.dim : t.muted)
              .child(open && !sure ? s.text : short), // while you are asked, nothing that somebody wrote pushes the question away
          ]
        : [],
    )
    .children(
      !facts
        ? []
        : [
            h_flex()
              .h(HEIGHT.small)
              .gap(SPACE.normal)
              .items_center()
              .text_size(TEXT.small)
              .text_color(t.dim)
              .children(other ? [chip(s.kind, colorOf(s.kind, t), t)] : [])
              .children(s.branch && !s.own ? [div().min_w(0).truncate().child(s.branch)] : [])
              .children(state === "open" && s.at ? [since(s.at * 1000)] : [])
              .children(s.more.length && (!open || sure) ? [`+ ${many(s.more.length, "small thing")}`] : []),
          ],
    )
    .children(
      open && !sure && s.more.length
        ? [
            v_flex()
              .pt(SPACE.tight)
              .gap(SPACE.close)
              .children(s.more.map(m => small(m, t))),
          ]
        : [],
    )
    .children(
      sure && (goes || again)
        ? [
            h_flex()
              .mt(SPACE.close)
              .pt(SPACE.roomy)
              .gap(SPACE.wide)
              .items_center()
              .border_t(1)
              .border_color(t.input)
              .child(
                button(
                  `stop-sure-${i}`,
                  "Put it in my window",
                  "main",
                  t,
                  () => {
                    pick(false)();
                    change(s.branch ?? "main", s.sha, hereOf(v)?.id);
                  },
                  { size: "compact" },
                ),
              )
              .children(again ? [button(`stop-not-${i}`, "Not now", "quiet", t, pick(false), { size: "compact" })] : [])
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .text_size(TEXT.small)
                  .line_height("16px")
                  .text_color(t.dim)
                  .child(
                    `${s.branch ? `Code from the branch ${s.branch}${s.own ? "" : ", not merged yet,"} then` : "That version's code then"} runs on this computer. Your notes, chats and settings stay, and the way back is one click.`,
                  ),
              ),
          ]
        : [],
    );
  return div()
    .relative()
    .flex_none()
    .pl(RAIL)
    .pb(SPACE.hair)
    .children(above ? [piece(above, 0, TOP)] : [])
    .children(below ? [piece(below, TOP, null)] : [])
    .children(
      here
        ? []
        : [
            div()
              .absolute()
              .left(MIDDLE - (LEAF - 1) / 2)
              .top(TOP - LEAF / 2)
              // So that the line ends at it.
              .child(
                div()
                  .absolute()
                  .left(-1)
                  .top(-1)
                  .w(LEAF + 2)
                  .h(LEAF + 2)
                  .bg(t.popover),
              )
              .child(icon(state === "open" ? "mods/canopy/leaf-open.svg" : "mods/canopy/leaf.svg", LEAF, ink)),
          ],
    )
    .child(card)
    .children(here ? [me(glide, t)] : []);
}
/** Your window on the line. When it came from another stop, it glides the last way. */
const me = (glide, t) =>
  h_flex()
    .absolute()
    .left(0)
    .top(TOP - ME / 2 + glide * STEP)
    .w(ME)
    .h(ME)
    .items_center()
    .justify_center()
    .rounded(ROUND.card)
    .bg(t.chrome)
    .border_2()
    .border_color(t.accent)
    .shadow_lg()
    .when(moves(), el => el.transition("top", { duration: GLIDE, easing: "ease-out" }))
    .child(logo(24, t));

/** Where the line begins. */
const planted = (line, t) =>
  h_flex()
    .relative()
    .flex_none()
    .h(HEIGHT.second)
    .pl(RAIL)
    .items_center()
    .child(piece(line, 0, 16))
    .child(
      div()
        .absolute()
        .left(MIDDLE - ICON.large / 2)
        .top(14)
        .child(icon("mods/canopy/sprout.svg", ICON.large, t.positive)),
    )
    .child(div().px(SPACE.wide).text_size(TEXT.small).text_color(t.dim).child("This is where it was planted"));
/** "Today", "Yesterday" or "28 December", with the year only if it is long ago. `day`: as the release notes write it. */
export function dayName(day, now = new Date()) {
  const at = new Date(`${day} 12:00`),
    ago = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12) - at) / 86400000);
  return ago === 0 ? "Today" : ago === 1 ? "Yesterday" : Math.abs(ago) < 300 ? day.replace(/ \d{4}$/, "") : day;
}

/** The whole line, the newest at the top. */
export function timeline(dialog, v, t, cx) {
  const here = hereOf(v),
    all = stopsOf(v),
    glide = glides(dialog, here, all, cx),
    main = all.filter(s => !s.branch),
    // The one that you try is at the top: its question opens there.
    open = [...(here?.branch ? [here] : []), ...all.filter(s => s.branch && s.id !== here?.id)],
    at = main.findIndex(s => s.had); // the newest thing that yours has, or had before you tried a branch
  const rows = [];
  let line = null; // what comes from the stop above
  const put = (s, state, kind) => {
    const below = [kind, inkOf(s)];
    rows.push(stop(dialog, s, rows.length, { state: s.id === here?.id ? "here" : state, above: line, below, glide }, v, t));
    line = below;
  };
  if (open.length) rows.push(section("Not merged yet", "Try one before it is in", null, t));
  for (const s of open) put(s, "open", "open");
  main.forEach((s, i) => {
    const ahead = at < 0 || i < at;
    if (s.day !== main[i - 1]?.day) rows.push(section(dayName(s.day), null, line, t));
    put(s, ahead ? "ahead" : "past", i < at ? "ahead" : "past");
  });
  if (main.length) rows.push(planted(line, t));
  const whole = v_flex().id("about-timeline");
  // What comes later is drawn over what came before. So that your window glides up over the line, and not under it, they come in turned order meanwhile.
  return dialog.up ? whole.flex_col_reverse().children(rows.reverse()) : whole.children(rows);
}
