// The settings' page Releases: where you are on the timeline, and the button to get what is new. And What's new, which shows once after an update.
// updates.js knows all of it.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, props } from "herdr";
import { button } from "./button.js";
import { chip, dot } from "./chip.js";
import { TINT } from "./colors.js";
import { prefers, since } from "./data.js";
import { backdrop, sheet } from "./dialog.js";
import { holdKeys } from "./keys.js";
import { logo } from "./logo.js";
import { looking, wrong } from "./notice.js";
import { legible } from "./palette.js";
import { ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { theme } from "./theme.js";
import { COLORS, dayName, hereOf, stripes, timeline } from "./stops.js";
import { change, free, newer, notesNow, readVersion, trying, updating, versionNow } from "./updates.js";
import { many } from "./words.js";

const AWNING = 8,
  STRIPES = 24;
const TWICE = 500; // so long after a click, another one is no double click
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]; // prettier-ignore
/** "today", "yesterday" or "28 December", as the timeline says it. `at`: seconds. */
export function dayOf(at, now = new Date()) {
  const d = new Date(at * 1000);
  return dayName(`${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`, now).replace(/^[TY]/, c => c.toLowerCase());
}
/** Asks for what is new, when you open the page. */
export function askNow(dialog, cx, how = "quiet") {
  dialog.openedAt = Date.now();
  dialog.asking = how;
  const mine = (dialog.askedAs = (dialog.askedAs ?? 0) + 1), // only the last one that asked says how it went
    last = () => mine === dialog.askedAs;
  cx.notify();
  cx.spawn(async cx => {
    try {
      await readVersion(how);
      if (last()) dialog.aboutError = null;
    } catch (e) {
      if (last()) dialog.aboutError = String(e.message ?? e);
    } finally {
      if (last()) dialog.asking = false;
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
/** The version that you have, in words. */
export function named({ sha, at, branch, changed } = {}) {
  if (!sha) return "without a date";
  return `${branch && branch !== "main" ? `${branch}, ` : ""}from ${dayOf(at)}${changed ? ", with changes of your own" : ""}`;
}

/** The stop that is being installed, or was. */
const goingTo = v => [...v.tries, ...v.stops].find(s => s.sha && s.sha === v.going?.sha);
/** The awning of the logo, all along the top. */
const awning = () =>
  h_flex()
    .absolute()
    .top(0)
    .left(0)
    .right(0)
    .h(AWNING)
    .children(
      Array.from({ length: STRIPES }, (_, i) =>
        div()
          .flex_1()
          .h_full()
          .rounded_b(circle(AWNING))
          .when(i === 0, el => el.rounded_tl(ROUND.card))
          .when(i === STRIPES - 1, el => el.rounded_tr(ROUND.card))
          .bg(stripes()[i % stripes().length]),
      ),
    );
/** What is at the top: where you are, and the one thing to do about it. */
function hero(dialog, v, t) {
  const on = trying(),
    runs = updating(),
    fresh = newer(),
    ahead = v.stops.filter(s => !s.had),
    first = v.stops.at(-1)?.day.replace(/ \d{4}$/, ""),
    all = v.stops.reduce((sum, s) => sum + 1 + s.more.length, 0),
    going = goingTo(v);
  const [title, about] = runs
    ? [going ? `On the way to "${going.title}"` : "Updating…", "Your chats and terminals go on. The window blinks once."]
    : on
      ? [
          `You are trying ${v.tries.find(s => s.branch === on)?.title ?? on}`,
          `${fresh ? "There is a newer one of this branch" : `It is ${named({ ...v.now, branch: null })}`}. Your settings, notes and chats stay.`,
        ]
      : fresh
        ? ahead.length
          ? [`${many(ahead.length, "new thing")} since yours`, `${ahead[0].title}${ahead.length > 1 ? `, and ${ahead.length - 1} more` : ""}`]
          : ["There is a newer version", "Small things only: nothing that you would see"]
        : [
            v.looked && v.main && !v.error ? "You have the newest version" : "BranchCanopy",
            v.now?.changed || !first ? `Yours is ${named(v.now)}` : `${many(all, "thing")} grew here since ${first}`,
          ];
  const color = on && !runs ? t.warning : t.accent,
    marked = on || runs || fresh,
    // The page is higher than the others: its button comes to where the mouse just clicked on "Releases", and a second click there means nothing.
    go = to => () => {
      if (Date.now() - (dialog.openedAt ?? 0) <= TWICE) return;
      if (to === "main") return change(to, v.main, hereOf(v)?.id);
      const here = hereOf(v); // what was added to a branch since is code that nobody asked you about
      dialog.picked = here?.id;
      dialog.sure = here?.sha;
    };
  return h_flex()
    .relative()
    .flex_none()
    .overflow_hidden()
    .px(SPACE.button)
    .pt(AWNING + SPACE.wide)
    .pb(SPACE.wide)
    .gap(SPACE.button)
    .items_center()
    .rounded(ROUND.card)
    .border_1()
    .border_color(marked ? color + TINT.line : t.input)
    .bg(marked ? color + TINT.wash : t.background)
    .child(awning())
    .child(logo(38.4, t))
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(div().truncate().text_size(TEXT.heading).font_bold().text_color(t.foreground).child(title))
        .child(div().text_size(TEXT.body).text_color(t.muted).child(about)),
    )
    .children(runs ? [looking("", t)] : [])
    .children(!runs && fresh ? [button("about-update", "Update", on ? "quiet" : "main", t, go(on ?? "main"), free())] : [])
    .children(!runs && on ? [button("about-main", "Back to main", "main", t, go("main"), free())] : []);
}

export function aboutTab(dialog, t, cx) {
  const v = versionNow() && { ...versionNow(), ...notesNow() },
    fails = v?.going?.state === "failed" && Date.now() / 1000 - (v.going.at ?? Infinity) < 600 ? v.going.error : null;
  if (!v) return [dialog.aboutError ? wrong(dialog.aboutError, t) : looking("Looking which version this is…", t)];
  return [
    ...(fails
      ? [wrong(`${goingTo(v)?.title ?? (v.going.to === "main" ? "The new version" : v.going.to)} wasn't installed: ${fails}. Yours is as it was.`, t)]
      : []),
    hero(dialog, v, t),
    ...(dialog.aboutError && !dialog.asking ? [wrong(`Couldn't look what is new: ${dialog.aboutError}`, t)] : []),
    ...(v.error && !dialog.asking ? [div().text_size(TEXT.small).text_color(legible(t.warning, t)).child(`${v.error}. What is new may be missing here.`)] : []),
    timeline(dialog, v, t, cx),
  ];
}
/** Beside the page's last button: looks right now, and says when that was done last. */
export const aboutFoot = (dialog, t) => {
  const { looked, error } = versionNow() ?? {},
    fails = Boolean(error || dialog.aboutError), // what it was is at the top of the page, which may be out of sight
    when = dialog.asking && fails ? null : fails ? "Couldn't check" : looked ? `Checked ${since(looked * 1000)}` : null,
    checks = dialog.asking === "ask"; // the page looks by itself when it opens: nobody waits for that
  return h_flex()
    .gap(SPACE.roomy)
    .items_center()
    .child(
      button("releases-check", checks ? "Checking…" : "Check for new releases", "quiet", t, (_e, cx) => askNow(dialog, cx, "ask"), {
        on: !checks && !updating(),
        busy: checks,
        mark: "mods/canopy/refresh.svg",
        tip: `Asks GitHub now.${prefers("look_for_updates") ? " BranchCanopy also does that by itself once a day, and a dot on the gear says when there is something new (look_for_updates in canopy.json)" : ""}`,
      }),
    )
    .children(
      when && !checks
        ? [
            div()
              .text_size(TEXT.small)
              .text_color(fails ? legible(t.warning, t) : t.dim)
              .child(when),
          ]
        : [],
    );
};

/** A dot on the gear: there is something new. Yellow while you try out a branch. */
export const gearDot = t => {
  const color = trying() ? t.warning : newer() ? t.accent : null;
  return color ? [div().absolute().top(5).right(4).child(dot(color, 7))] : [];
};
export const gearTip = () =>
  trying() ? `Settings\nYou are trying ${trying()}: the way back is under Releases` : newer() ? "Settings\nThere is a new version: see Releases" : "Settings";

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
            .child(div().flex_1().min_w(0).text_size(TEXT.small).text_color(t.dim).child("You find this again in the settings, under Releases"))
            .child(button("news-done", "Nice", "main", t, () => this.close())),
        },
        t,
      ),
    );
  }
}
