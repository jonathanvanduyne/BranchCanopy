// The header with several repositories, in the three ways to choose from in the settings (REPO_HEADERS in defaults.js).
// Folded: each has its name and its own brackets, always in the same order. One of them is open and shows its cards. The others are folded to a dot for each
// worktree, or in a narrow window to a name with one number, so that whatever needs you is always in sight.
// Two rows: they are all on top, and one's cards below. Next up: only one, and the way to what needs you anywhere.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { TINT, INK } from "./colors.js";
import { busy, icon, press } from "./data.js";
import { BRACE, brace, homeDots } from "./origin.js";
import { legible } from "./palette.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { many } from "./words.js";

const TOP = (HEIGHT.header - HEIGHT.field) / 2,
  LETTER = 7.4,
  LONGEST = 150 /* the most room for a repository's name */,
  SMALL = 16 /* what a dot takes in the row, with some room around it to hit */,
  LARGE = 22 /* and one with a number */,
  PLUS = 28,
  APART = 14 /* between one repository and the next */,
  DOTS = 8 /* more than these become a number */,
  REST = 28,
  OTHERS = 92;
/** The narrowest card here, wide enough for the start of a branch's name. The names of the repositories need room, too. */
export const SLIM = 156;

const nameWidth = r => Math.min(LONGEST, Math.ceil(r.name.length * LETTER)) + (r.homes.length ? HEIGHT.chip + SPACE.tight : 0);
const needs = n => `${n} of them ${n === 1 ? "needs" : "need"} you`,
  wait = n => `${n} there ${n === 1 ? "needs" : "need"} you`;
const calling = r => r.cards.filter(c => c.calls);
/** All there is to say about a card, for a tooltip. */
const told = c => [c.tip, c.words].filter(Boolean).join("\n");
/** What a number or a sign on a dot says: how much is open there, or that somebody waits. */
const signOf = c => (c.count ? (c.count > 9 ? "9+" : String(c.count)) : "!");

/** Which cards of the open repository show in `room`: [those, the others]. As many as fit with a name that can be read. `more`: how wide the button for the others is. */
export function showing(cards, room, more, choose) {
  const least = c => Math.min(c.want, SLIM) + SPACE.normal;
  for (let n = cards.length; n > 1; n--) {
    const [shown, hidden] = choose(cards, n);
    if (shown.reduce((sum, c) => sum + least(c), hidden.length ? more + SPACE.normal : 0) <= room) return [shown, hidden];
  }
  return cards.length ? choose(cards, 1) : [[], []];
}

/** The dots of a folded repository: [those that show, how many don't]. Those that need you come first, but each stays in its place. */
function dotsOf(r) {
  if (r.cards.length <= DOTS) return [r.cards, []];
  const wanted = new Set([...r.cards].sort((a, b) => Boolean(b.calls) - Boolean(a.calls)).slice(0, DOTS));
  return [r.cards.filter(c => wanted.has(c)), r.cards.filter(c => !wanted.has(c))];
}
const dotWidth = c => (c.calls ? LARGE : SMALL);

/** How wide a folded repository is. `slim`: only its name, and how many need you. */
function foldedWidth(r, slim, braces = true) {
  if (slim || !r.cards.length) return nameWidth(r) + (calling(r).length ? SPACE.close + LARGE : 0);
  const [shown, rest] = dotsOf(r);
  const inside = shown.reduce((sum, c) => sum + dotWidth(c), 0) + (rest.length ? REST : 0);
  if (!braces) return nameWidth(r) + SPACE.close + inside;
  return nameWidth(r) + 2 * (SPACE.close + BRACE + SPACE.tight) + inside - SPACE.close;
}

/** How the folded ones are drawn so that the open one keeps room for cards: "dots", "slim" or, when even that is too much, "others": one button for all. */
export function planned(repos, open, room, more) {
  const folded = repos.filter(r => r !== open),
    frame = open ? nameWidth(open) + SPACE.close + 2 * BRACE + 2 * SPACE.normal + PLUS : 0,
    left = how =>
      room - frame - (how === "others" ? (folded.length ? OTHERS + APART : 0) : folded.reduce((sum, r) => sum + foldedWidth(r, how === "slim") + APART, 0)),
    wants = n =>
      (open?.cards ?? []).slice(0, n).reduce((sum, c) => sum + Math.min(c.want, SLIM) + SPACE.normal, (open?.cards.length ?? 0) > n ? more + SPACE.normal : 0);
  const how = left("dots") >= wants(2) ? "dots" : left("slim") >= wants(1) ? "slim" : "others";
  return { how, room: Math.max(0, left(how)) };
}

/** A round thing in the row, with what is in it. */
const pill = (words, color, size = 20) =>
  h_flex()
    .h(size)
    .min_w(size)
    .px(SPACE.tight)
    .items_center()
    .justify_center()
    .rounded(circle(size))
    .bg(color)
    .text_size(TEXT.badge)
    .font_bold()
    .text_color(legible(INK.header, null, null, { ground: color }))
    .child(words);
const place = (id, x, width) =>
  h_flex()
    .id(id)
    .absolute()
    .left(x)
    .top(TOP)
    .w(width)
    .h(HEIGHT.field)
    .items_center()
    .justify_center()
    .opacity(busy() ? 0.4 : 1);

/** A repository's name. `act`: opens a folded one, or folds the one that you only had a look in. */
function name(r, x, { on, act, menu, menuOpen, tip, mark }, t) {
  const words = legible(on ? t.foreground : t.muted, t, null, { ground: INK.header }),
    el = h_flex().id(`strip-repo-${r.path}`).flex_1().min_w(0).h(HEIGHT.small).gap(SPACE.tight).items_center().rounded(ROUND.item).tooltip(tip),
    text = div().min_w(0).truncate().text_size(TEXT.control).text_color(words).child(r.name);
  return place(`strip-name-${r.path}`, x, nameWidth(r) + (mark ? CHEVRON : 0))
    .gap(SPACE.tight)
    .child(
      (act ? press(el, act).hover(s => s.bg(t.hover)) : el)
        .child(on ? text.font_semibold() : text)
        .children(mark ? [icon("chevron-down", ICON.mini, words)] : []),
    )
    .children(r.homes.length ? [homeDots({ repo: r.path, busy: r.homes }, { open: menuOpen, menu: w => menu(w, x) }, INK.header, t)] : []);
}

/** A worktree of a folded repository: a dot in its color. One that needs you is larger, and has the number that its card would have. */
function dotAt(c, x, t) {
  const width = dotWidth(c),
    size = c.calls ? 20 : 10,
    mark = c.calls
      ? pill(signOf(c), c.color)
      : c.working
        ? icon("spinner", ICON.mini, c.color).spin(900)
        : c.loose
          ? div().size(size).rounded(circle(size)).border_1().border_color(c.color)
          : div().size(size).rounded(circle(size)).bg(c.color);
  return press(
    place(`dot-${c.path ?? c.url}`, x, width)
      .rounded(ROUND.item)
      .when(Boolean(c.here), el => el.bg(c.color + TINT.medium))
      .hover(s => s.bg(c.color + TINT.strong))
      .tooltip(told(c)),
    c.go,
  ).child(mark);
}

/** How many need you in a repository that has no room for its dots, and the ones that have none. Both lead to a list. */
const counted = (r, calls, x, act, t) =>
  press(place(`strip-calls-${r.path}`, x, LARGE).tooltip(`${wait(calls.length)}\n${calls.map(c => c.name).join("\n")}`), () => act.list(calls, x)).child(
    pill(String(calls.length), t.negative),
  );
const others = (r, rest, x, act, t) => {
  const n = rest.filter(c => c.calls).length;
  return press(
    place(`strip-rest-${r.path}`, x, REST)
      .rounded(ROUND.item)
      .hover(s => s.bg(t.hover))
      .tooltip(`${many(rest.length, "more worktree")}${n ? `\n${needs(n)}` : ""}`),
    () => act.list(rest, x),
  ).child(
    div()
      .text_size(TEXT.small)
      .when(n > 0, el => el.font_bold())
      .text_color(legible(n ? t.negative : t.muted, t, null, { ground: INK.header }))
      .child(`+${rest.length}`),
  );
};

/** + in the brackets: a worktree of this repository. */
const plus = (r, x, make, t) =>
  press(
    place(`strip-new-${r.path}`, x, PLUS)
      .rounded(ROUND.control)
      .border_1()
      .border_dashed()
      .border_color(t.positive + TINT.heavy)
      .hover(s => s.bg(t.positive + TINT.medium))
      .tooltip(`New Worktree in ${r.name}\nBranches off ${r.from}`),
    () => make(r),
  ).child(icon("plus", ICON.small, legible(t.positive, t, null, { ground: INK.header, least: 3 })));

/** The row, from left to right: [{ fixed, gap, path, draw }]. `inside`: the cards of the open repository as they stand in the row, `act`: what the names, the
 * numbers and + do. */
export function folded({ repos, open, mine, how, inside }, act, t) {
  const parts = [],
    add = (fixed, draw, gap = 0, path = null) => parts.push({ fixed, draw, gap, path });
  for (const r of repos) {
    const on = r === open,
      calls = calling(r);
    if (how === "others" && !on) continue;
    const slim = !on && (how === "slim" || !r.cards.length), // without worktrees there is nothing to put in brackets
      said = calls.length ? `\n${wait(calls.length)}` : "",
      look = {
        on,
        menu: act.menu,
        menuOpen: act.menuOpen,
        act: on && r.path === mine ? null : () => act.show(on ? null : r.path),
        tip: on
          ? r.path === mine
            ? `You are in ${r.name}`
            : `Click to fold ${r.name} again`
          : r.cards.length
            ? `Click to see the worktrees of ${r.name}${said}`
            : `${r.name} has no worktrees yet\nClick to make one there`,
      };
    if (slim) {
      add(nameWidth(r), x => name(r, x, look, t), calls.length ? SPACE.close : APART);
      if (calls.length) add(LARGE, x => counted(r, calls, x, act, t), APART);
      continue;
    }
    add(nameWidth(r), x => name(r, x, look, t), SPACE.close);
    add(BRACE, x => brace("open", x, t), on ? SPACE.normal : SPACE.tight);
    if (on) for (const c of inside) parts.push(c);
    else {
      const [shown, rest] = dotsOf(r);
      for (const c of shown) add(dotWidth(c), x => dotAt(c, x, t));
      if (rest.length) add(REST, x => others(r, rest, x, act, t));
      parts[parts.length - 1].gap = SPACE.tight;
    }
    if (on) add(PLUS, x => plus(r, x, act.make, t), SPACE.normal);
    add(BRACE, x => brace("close", x, t), APART);
  }
  const away = repos.filter(r => r !== open);
  if (how === "others" && away.length) {
    const cards = away.flatMap(r => r.cards),
      n = cards.filter(c => c.calls).length;
    add(
      OTHERS,
      x =>
        press(
          place("strip-others", x, OTHERS)
            .gap(SPACE.close)
            .rounded(ROUND.card)
            .border_1()
            .border_color(t.input)
            .hover(s => s.bg(t.hover))
            .tooltip(`${away.map(r => r.name).join(", ")}${n ? `\n${wait(n)}` : ""}`),
          () => act.list(cards, x),
        )
          .child(
            div()
              .text_size(TEXT.control)
              .text_color(legible(t.muted, t, null, { ground: INK.header }))
              .child(many(away.length, "repo")),
          )
          .children(n ? [pill(String(n), t.negative)] : []),
      SPACE.tight,
    );
    const homes = away.flatMap(r => r.homes);
    if (homes.length)
      add(HEIGHT.chip, x =>
        place("strip-others-home", x, HEIGHT.chip).child(homeDots({ busy: homes }, { open: act.menuOpen, menu: w => act.menu(w, x) }, INK.header, t)),
      );
  }
  return parts;
}

const underlined = (x, width, t) =>
  div()
    .absolute()
    .left(x)
    .top(HEIGHT.header - 3)
    .w(width)
    .h(3)
    .rounded_t(ROUND.hair)
    .bg(t.positive);
/** The first of two rows: every repository with its dots, the one whose cards are below underlined. They never change their places or widths. */
export function tabs({ repos, open, mine, room }, act, t) {
  const width = (r, slim) => foldedWidth(r, slim, false),
    all = slim => repos.reduce((sum, r) => sum + width(r, slim) + APART + SPACE.wide, 0),
    slim = all(false) > room,
    parts = [];
  const add = (fixed, draw, gap = 0) => parts.push({ fixed, draw, gap });
  for (const r of repos) {
    const on = r === open,
      calls = calling(r);
    if (on) add(0, x => underlined(x, width(r, slim), t));
    const look = {
      on,
      menu: act.menu,
      menuOpen: act.menuOpen,
      act: () => act.show(r.path === mine ? null : r.path),
      tip: `${on ? `The worktrees of ${r.name} are below` : `Click to see the worktrees of ${r.name}`}${calls.length ? `\n${wait(calls.length)}` : ""}`,
    };
    const [shown, rest] = slim ? [[], []] : dotsOf(r);
    add(nameWidth(r), x => name(r, x, look, t), shown.length || (slim && calls.length) ? SPACE.close : 0);
    if (slim && calls.length) add(LARGE, x => counted(r, calls, x, act, t));
    for (const c of shown) add(dotWidth(c), x => dotAt(c, x, t));
    if (rest.length) add(REST, x => others(r, rest, x, act, t));
    parts[parts.length - 1].gap = APART + SPACE.wide;
  }
  return parts;
}

const NEXT = 290,
  NEXT_SLIM = 56,
  CHEVRON = 20;
/** The worktree to go to after this one: one that the AI tool stands still in comes first, then the others in their order. `seen`: the cards that are in sight. */
export function nextUp(repos, seen) {
  const all = repos.flatMap(r => calling(r)).filter(c => !c.here && !seen.includes(c));
  return { all, first: all.find(c => c.blocked) ?? all[0] ?? null };
}
/** The room for the cards when only one repository shows, and whether the button at the end has words. */
export function alone(open, room, more) {
  const frame = nameWidth(open) + CHEVRON + SPACE.close + 2 * BRACE + 2 * SPACE.normal + PLUS + APART,
    least = open.cards.slice(0, 1).reduce((sum, c) => sum + Math.min(c.want, SLIM) + SPACE.normal, open.cards.length > 1 ? more + SPACE.normal : 0),
    slim = room - frame - NEXT < least;
  return { slim, room: Math.max(0, room - frame - (slim ? NEXT_SLIM : NEXT)) };
}
/** One repository, and at the end what needs you anywhere else. A click on its name lists the worktrees of all of them. */
export function oneByOne({ repos, open, inside, cards, slim }, act, t) {
  const parts = [],
    add = (fixed, draw, gap = 0) => parts.push({ fixed, draw, gap }),
    every = repos.flatMap(r => r.cards),
    homes = repos.flatMap(r => r.homes),
    named = { ...open, homes },
    { all, first } = nextUp(repos, cards);
  add(
    nameWidth(named) + CHEVRON,
    x =>
      name(
        named,
        x,
        { on: true, act: () => act.list(every, x), menu: act.menu, menuOpen: act.menuOpen, tip: "Click for the worktrees of every repository", mark: true },
        t,
      ),
    SPACE.close,
  );
  add(BRACE, x => brace("open", x, t), SPACE.normal);
  parts.push(...inside);
  add(PLUS, x => plus(open, x, act.make, t), SPACE.normal);
  add(BRACE, x => brace("close", x, t), APART);
  const quiet = words =>
    div()
      .flex_none()
      .text_size(TEXT.small)
      .text_color(legible(t.muted, t, null, { ground: INK.header }))
      .child(words);
  if (!first) {
    if (!slim)
      add(NEXT, x =>
        place("strip-clear", x, NEXT)
          .justify_start()
          .gap(SPACE.close)
          .child(icon("circle-check", ICON.small, legible(t.positive, t, null, { ground: INK.header, least: 3 })))
          .child(quiet("Nothing else needs you")),
      );
    return parts;
  }
  const from = repos.find(r => r.cards.includes(first));
  add(slim ? NEXT_SLIM : NEXT, x => {
    const width = slim ? NEXT_SLIM : NEXT,
      number = press(
        h_flex()
          .id("strip-next-all")
          .flex_none()
          .h(HEIGHT.small)
          .items_center()
          .tooltip(`${all.length} ${all.length === 1 ? "needs" : "need"} you\nClick to see ${all.length === 1 ? "it" : "them"} in a list`),
        (_e, cx) => {
          cx.stop_propagation();
          act.list(all, x);
        },
      ).child(pill(String(all.length), t.negative));
    return press(
      place("strip-next", x, width)
        .justify_start()
        .px(SPACE.normal)
        .gap(SPACE.close)
        .rounded(ROUND.card)
        .border_1()
        .border_color(first.color + TINT.heavy)
        .bg(first.color + TINT.wash)
        .hover(s => s.bg(first.color + TINT.medium))
        .tooltip(`Go to what needs you next\n${told(first)}\nin ${from.name}`),
      first.go,
    )
      .children(slim ? [] : [quiet("Next up")])
      .children(
        slim
          ? []
          : [
              div().flex_none().size(9).rounded(circle(9)).bg(first.color),
              div()
                .flex_shrink_1()
                .min_w(0)
                .truncate()
                .text_size(TEXT.control)
                .font_semibold()
                .text_color(legible(first.color, t, first.color + TINT.wash, { ground: INK.header }))
                .child(first.name),
              quiet(from.name).max_w(90).truncate(),
            ],
      )
      .child(div().flex_1())
      .child(number)
      .child(icon("chevron-right", ICON.small, legible(t.muted, t, null, { ground: INK.header, least: 3 })));
  });
  return parts;
}
