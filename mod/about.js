// The settings' page About: which version this is, what is new, updating, going back and trying out a branch. And What's new, which shows once after an update.
// updates.js knows all of it.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, props } from "herdr";
import { button } from "./button.js";
import { chip, dot } from "./chip.js";
import { INK, TINT } from "./colors.js";
import { ago, busy, icon, openUrl, press } from "./data.js";
import { backdrop, sheet } from "./dialog.js";
import { holdKeys } from "./keys.js";
import { logo } from "./logo.js";
import { looking, wrong } from "./notice.js";
import { legible } from "./palette.js";
import { toggled } from "./preferences.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT } from "./sizes.js";
import { theme } from "./theme.js";
import { change, newer, readVersion, trying, updating, versionNow } from "./updates.js";
import { many } from "./words.js";

const HOME = "https://github.com/jonathanvanduyne/BranchCanopy",
  FEW = 5; // of what is new, before the rest folds
const COLORS = { New: t => t.accent, Better: t => t.positive, Fixed: t => INK.hold ?? t.warning };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]; // prettier-ignore
/** "28 December", and the year if it is another one. `at`: seconds. */
export function dayOf(at, now = new Date()) {
  const d = new Date(at * 1000);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}
/** Asks for what is new, when you open the page. */
export function askNow(dialog, cx, how = "quiet") {
  dialog.asking = true;
  cx.notify();
  cx.spawn(async cx => {
    try {
      await readVersion(how);
      dialog.aboutError = null;
    } catch (e) {
      dialog.aboutError = String(e.message ?? e);
    } finally {
      dialog.asking = false;
      cx.notify();
    }
  });
}

/** One thing that is new: what kind, what it is, and what you can do with it. */
const thing = (i, t) =>
  h_flex()
    .gap(SPACE.roomy)
    .items_start()
    .child(
      h_flex()
        .flex_none()
        .w(50)
        .child(chip(i.kind, COLORS[i.kind](t), t)),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(
          div()
            .text_size(TEXT.control)
            .line_height("18px")
            .when(Boolean(i.text), el => el.font_semibold())
            .text_color(t.foreground)
            .child(i.text ? i.title.replace(/\.$/, "") : i.title),
        )
        .children(i.text ? [div().text_size(TEXT.body).line_height("17px").text_color(t.muted).child(i.text)] : []),
    );
const box = (t, line = t.input, fill = t.background) =>
  v_flex().flex_none().px(SPACE.button).py(SPACE.wide).gap(SPACE.wide).rounded(ROUND.card).border_1().border_color(line).bg(fill);
const line = (words, note, t, control) =>
  h_flex()
    .min_h(HEIGHT.field)
    .gap(SPACE.button)
    .items_center()
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(div().text_size(TEXT.control).text_color(t.foreground).child(words))
        .children(note ? [div().text_size(TEXT.small).line_height("16px").text_color(t.dim).child(note)] : []),
    )
    .children(control ? [control] : []);

/** The version that you have, in words. */
export function named({ sha, at, branch, changed } = {}, other = null) {
  if (!sha) return "without a date";
  const time = new Date(at * 1000).toTimeString().slice(0, 5),
    day = other?.at && dayOf(other.at) === dayOf(at) ? `${dayOf(at)}, ${time}` : dayOf(at); // two of the same day
  return `${branch && branch !== "main" ? `${branch}, ` : ""}from ${day}${changed ? ", with changes of your own" : ""}`;
}

export function aboutTab(dialog, t) {
  const v = versionNow(),
    tries = trying(),
    runs = updating(),
    fails = v?.going?.state === "failed" && Date.now() / 1000 - (v.going.at ?? Infinity) < 600 ? v.going.error : null;
  if (!v) return [dialog.aboutError ? wrong(dialog.aboutError, t) : looking("Looking which version this is…", t)];
  const free = !runs && !busy(),
    because = runs ? "One thing at a time" : busy() ? "Wait until the worktree is done" : undefined;
  const update = () => change(tries ?? "main");
  const news = v.news ?? [],
    shown = dialog.allNews ? news : news.slice(0, FEW);
  const fresh = newer(),
    color = tries ? t.warning : t.accent,
    marked = tries || fresh;
  const [title, about] = runs
    ? ["Updating…", "Your chats and terminals go on. The window blinks once."]
    : tries
      ? [
          `You are trying ${tries}`,
          `${fresh ? "There is a newer one of this branch" : `It is ${named({ ...v.now, branch: null }, v.before)}`}. Your settings, notes and chats stay.`,
        ]
      : [
          fresh
            ? news.length
              ? `${many(news.length, "thing")} ${news.length === 1 ? "is" : "are"} new`
              : "There is a newer version"
            : v.looked && v.main && !v.error
              ? "You have the newest version"
              : "BranchCanopy",
          `Yours is ${named(v.now, v.before)}`,
        ];
  const top = box(t, marked ? color + TINT.line : t.input, marked ? color + TINT.wash : t.background)
    .child(
      h_flex()
        .gap(SPACE.button)
        .items_center()
        .child(logo(38.4, t))
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(1)
            .child(div().text_size(TEXT.heading).font_bold().text_color(t.foreground).child(title))
            .child(div().text_size(TEXT.body).text_color(t.muted).child(about)),
        )
        .children(runs ? [looking("", t)] : [])
        .children(!runs && fresh ? [button("about-update", "Update", tries ? "quiet" : "main", t, update, { on: free, tip: because })] : [])
        .children(!runs && tries ? [button("about-main", "Back to main", "main", t, () => change("main"), { on: free, tip: because })] : [])
        .children(
          !runs && !marked
            ? [
                button("about-look", dialog.asking ? "Looking…" : "Look for updates", "quiet", t, (_e, cx) => askNow(dialog, cx, "ask"), {
                  on: !dialog.asking,
                  size: "compact",
                }),
              ]
            : [],
        ),
    )
    .children(
      fresh && news.length
        ? [
            v_flex()
              .gap(SPACE.normal)
              .children(shown.map(i => thing(i, t))),
          ]
        : [],
    )
    .children(fresh && !tries && !news.length ? [div().text_size(TEXT.body).text_color(t.muted).child("Small things only: nothing that you would see.")] : [])
    .children(
      fresh && news.length > FEW && !dialog.allNews
        ? [
            press(
              h_flex()
                .id("about-all")
                .gap(SPACE.tight)
                .items_center()
                .text_size(TEXT.body)
                .text_color(legible(t.accent, t))
                .hover(s => s.underline()),
              (_e, cx) => {
                dialog.allNews = true;
                cx.notify();
              },
            )
              .child(`And ${news.length - FEW} more`)
              .child(icon("chevron-down", ICON.mini, t.accent)),
          ]
        : [],
    );
  const notes = v.notes ?? [],
    days = dialog.allNotes ? notes : [];
  return [
    ...(fails
      ? [
          wrong(
            `${v.going.to === "before" ? "Going back didn't work" : `${v.going.to === "main" ? "The new version" : v.going.to} wasn't installed`}: ${fails}. Yours is as it was.`,
            t,
          ),
        ]
      : []),
    top,
    ...(v.error && !dialog.asking ? [div().text_size(TEXT.small).text_color(legible(t.warning, t)).child(`${v.error}. What is new may be missing here.`)] : []),
    box(t)
      .child(
        line(
          "Go back to the version before",
          v.before ? `The one ${named(v.before, v.now)}. If the new one gets in your way` : "There is none yet: it is kept from the next update on",
          t,
          button("about-before", "Go back", "quiet", t, () => change("before"), { on: free && Boolean(v.before), size: "compact", tip: because }),
        ),
      )
      .child(div().h(1).bg(t.input))
      .child(
        line(
          "Try out a branch",
          "See a pull request in your own window before you merge it",
          t,
          button(
            "about-try",
            dialog.branching ? "Close" : "Choose",
            "quiet",
            t,
            (_e, cx) => {
              dialog.branching = !dialog.branching;
              cx.notify();
            },
            { size: "compact", on: v.branches.length > 0, tip: v.branches.length ? undefined : "There is no other branch right now" },
          ),
        ),
      )
      .children(dialog.branching ? [branches(v, tries, free, t)] : [])
      .child(div().h(1).bg(t.input))
      .child(toggled(dialog, "look_for_updates", "Look for something new once a day", "It only shows a dot on the gear. Nothing installs by itself", t)),
    v_flex()
      .flex_none()
      .gap(SPACE.wide)
      .child(
        h_flex()
          .gap(SPACE.normal)
          .items_center()
          .child(
            press(
              h_flex().id("about-notes").flex_1().gap(SPACE.close).items_center().text_size(TEXT.control).font_semibold().text_color(t.foreground),
              (_e, cx) => {
                dialog.allNotes = !dialog.allNotes;
                cx.notify();
              },
            )
              .child(icon(dialog.allNotes ? "chevron-down" : "chevron-right", ICON.small, t.dim))
              .child("All release notes"),
          )
          .child(button("about-github", "On GitHub", "quiet", t, (_e, cx) => openUrl(cx, HOME), { size: "compact", after: "mods/canopy/external.svg" })),
      )
      .children(
        days.map(d =>
          v_flex()
            .gap(SPACE.normal)
            .child(div().text_size(TEXT.small).font_medium().text_color(t.dim).child(d.date))
            .children(d.items.map(i => thing(i, t))),
        ),
      ),
  ];
}
/** The branches of the repository, the newest first. */
const branches = (v, tries, free, t) =>
  v_flex()
    .id("about-branches")
    .max_h(230)
    .overflow_y_scrollbar()
    .gap(SPACE.hair)
    .child(
      div()
        .px(SPACE.normal)
        .pb(SPACE.tight)
        .text_size(TEXT.small)
        .text_color(t.dim)
        .child("A click installs it. Its code then runs on this computer, as BranchCanopy's always does."),
    )
    .children(
      v.branches.map(b =>
        press(
          h_flex()
            .id(`about-branch-${b.name}`)
            .flex_none()
            .h(HEIGHT.second)
            .px(SPACE.normal)
            .gap(SPACE.normal)
            .items_center()
            .rounded(ROUND.item)
            .when(b.name === tries, el => el.bg(t.selected))
            .when(!free, el => el.opacity(0.5))
            .hover(s => s.bg(t.hover)),
          () => free && b.name !== tries && change(b.name),
        )
          .child(icon("git-branch", ICON.small, b.name === tries ? t.warning : t.dim))
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .child(div().truncate().text_size(TEXT.control).text_color(t.foreground).child(b.name))
              .child(div().truncate().text_size(TEXT.small).text_color(t.dim).child(b.about)),
          )
          .child(
            div()
              .flex_none()
              .text_size(TEXT.small)
              .text_color(t.dim)
              .child(b.name === tries ? "You are trying it" : ago(b.at * 1000)),
          ),
      ),
    );

/** A dot on the gear: there is something new. Yellow while you try out a branch. */
export const gearDot = t => {
  const color = trying() ? t.warning : newer() ? t.accent : null;
  return color ? [div().absolute().top(5).right(4).child(dot(color, 7))] : [];
};
export const gearTip = () =>
  trying() ? `Settings\nYou are trying ${trying()}: About has the way back` : newer() ? "Settings\nThere is a new version: see About" : "Settings";

/** What's new: once, after an update. */
export class News {
  init(_props, cx) {
    holdKeys(this, cx);
  }
  close() {
    closeOverlay(props().overlay);
  }
  render() {
    const t = theme(),
      { items = [] } = props(),
      sorted = Object.keys(COLORS).flatMap(k => items.filter(i => i.kind === k));
    return backdrop(this, "canopy-news", t).child(
      sheet(
        this,
        {
          id: "news",
          mark: "mods/canopy/new.svg",
          title: "What's new",
          color: t.accent,
          bar: true,
          rows: v_flex()
            .gap(SPACE.wide)
            .children(sorted.map(i => thing(i, t))),
          foot: h_flex()
            .items_center()
            .child(div().flex_1().min_w(0).text_size(TEXT.small).text_color(t.dim).child("You find this again in the settings, under About"))
            .child(button("news-done", "Nice", "main", t, () => this.close())),
        },
        t,
      ),
    );
  }
}
