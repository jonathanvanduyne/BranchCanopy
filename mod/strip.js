// The top row: a card per worktree that isn't on hold, then your open pull requests that have none yet, then +.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, run, settings, window } from "herdr";
import { Background } from "./background.js";
import { button, closeX } from "./button.js";
import { badge, chip } from "./chip.js";
import { hint } from "./choices.js";
import { INK, TINT } from "./colors.js";
import {
  EYE,
  agentName,
  asideOf,
  busy,
  colorOf,
  current,
  dropTurn,
  endedOf,
  goTo,
  headerHeight,
  icon,
  inOrder,
  isHome,
  job,
  lineUp,
  loosePrs,
  needsOf,
  needsYou,
  newWorktree,
  onMac,
  openMenu,
  openMore,
  openOn,
  openReviews,
  openSetup,
  openStuck,
  openUrl,
  ownerOf,
  prOf,
  prefers,
  press,
  recolor,
  removeWorktree,
  repoHeader,
  reviews,
  sinceOf,
  spaceOf,
  stateOf,
  ticketOf,
  titleOf,
  turnOf,
  worktrees,
  zoomed,
} from "./data.js";
import { COMMANDS, listen } from "./commands.js";
import { dots } from "./dots.js";
import { SLIM, alone, folded, oneByOne, planned, showing, tabs } from "./fold.js";
import { crowd, open } from "./focus.js";
import { openArranger } from "./islands.js";
import { busyHomes } from "./home.js";
import { kept } from "./kept.js";
import { gearDot, gearTip } from "./about.js";
import { logo, logoWidth } from "./logo.js";
import { about } from "./menu.js";
import { nameFor } from "./more.js";
import { noteRoom, noteTabs } from "./notes.js";
import { endOf, newOf } from "./order.js";
import { BRACE, brace, origin, originOf } from "./origin.js";
import { legible, over } from "./palette.js";
import { HEIGHT, ICON, ROUND, TEXT, circle } from "./sizes.js";
import { theme } from "./theme.js";
import { newer, trying } from "./updates.js";
import { many } from "./words.js";

const LIGHTS = 78,
  BUTTON = 34,
  GAP = 8,
  SIDE = BRACE + GAP /* what a bracket takes in the row */,
  CARD = 32,
  EDGE = 10 /* what the second row keeps free at the window's edges */,
  ADD = 128 /* + New Worktree there */,
  TOP = 8,
  ASKED = 104,
  STUCK = 92,
  GEAR = 30,
  ISLANDS = 1600 /* the narrowest header with the button to arrange them beside the gear: in a smaller one a card needs the room */,
  LOGO = 28.8 /* so that its stripes are whole pixels apart */,
  WORDS = 900 /* the narrowest header with its name in it */,
  AMPLE = 1200 /* and the narrowest one with words around the branch at its start */,
  NAMED = 210 /* room for a name that can be read */,
  MORE = 78 /* the button for the cards that don't fit */,
  FEW = 48 /* the same with several repositories, whose names need room, too */,
  ROOMY = 1500 /* and the narrowest header with its name in it then */,
  ROOMIER = 172 /* the card you are in has room for its uncommitted files from here on */,
  TIGHT = 200 /* a card narrower than this keeps its room for the name */,
  TURN = 60 /* the words "Your turn" on a card */,
  MOST = 440; // LIGHTS clears the Mac's window buttons, which are as large at every zoom
const COMING = "coming"; // in place of a path, for the worktree being made
/** Does a card say this? It is a setting. */
const shows = id => prefers("card_shows").includes(id);
const STATUS = { working: "working", blocked: "blocked", done: "done", idle: "idle" };

/** [the cards that show, the others], each in the order they came in. `room`: how many fit beside the button for the others, `all`: how many without it. The one
 * that is called `show` is always there, then come those that `call` for you, and then the first ones. */
export function fitting(cards, room, all, show) {
  if (cards.length <= Math.max(1, all)) return [cards, []];
  const rank = c => (c.path && c.path === show ? 0 : c.calls ? 1 : 2),
    seen = new Set([...cards].sort((a, b) => rank(a) - rank(b)).slice(0, Math.max(1, room)));
  return [cards.filter(c => seen.has(c)), cards.filter(c => !seen.has(c))];
}

/** How wide the cards get in `room`: as they would like to be, or else each less by the same share, but none under its `least`. The one at `mine`, the card you
 * are in, takes what it wants first. */
export function shares(wants, room, mine = -1, least = () => NAMED) {
  const floor = some => some.reduce((sum, w) => sum + least(w), 0);
  if (mine >= 0) {
    const rest = wants.filter((_, i) => i !== mine),
      own = Math.max(least(wants[mine]), Math.min(wants[mine], room - floor(rest))),
      others = shares(rest, room - own, -1, least);
    return [...others.slice(0, mine), own, ...others.slice(mine)];
  }
  const small = new Set();
  for (;;) {
    const rest = wants.filter((_, i) => !small.has(i)),
      share = Math.min(1, (room - floor(wants.filter((_, i) => small.has(i)))) / rest.reduce((all, w) => all + w, 0)),
      more = wants.flatMap((w, i) => (!small.has(i) && w * share < least(w) ? [i] : []));
    if (!more.length) return wants.map((w, i) => (small.has(i) ? least(w) : w * share));
    for (const i of more) small.add(i);
  }
}

export class Strip {
  init(_props, cx) {
    this.width = 1200;
    this.offset = 0;
    this.top = TOP;
    if (checking()) return;
    this.background = new Background();
    this.background.start(cx);
    cx.timer.every(60, cx => this.menus(cx));
    cx.timer.every(1000, () => lineUp());
    cx.timer.every(250, () => this.fit());
    cx.timer.every(500, crowd);
    listen(cx, COMMANDS);
    const how = kept.config.get() && prefers("open_with");
    if (how && how !== "last") cx.timer.after(400, () => open(how));
  }

  /** Gives the header the height that its rows need: see `headerHeight`. */
  fit() {
    const px = headerHeight();
    if (this.high === undefined || Math.abs(this.high - px) < 1) this.asked = null;
    else if (this.asked !== px) {
      this.asked = px;
      run("layout.resize", { id: "strip", px });
    }
  }

  /** A small badge that opens something of its own: the card under it must not get the click. */
  badge(id, color, ink, tip, url, ...children) {
    return press(
      h_flex()
        .id(id)
        .flex_none()
        .h(17)
        .px(6)
        .gap(4)
        .items_center()
        .rounded(circle(17))
        .bg(color + TINT.soft)
        .text_size(TEXT.badge)
        .font_medium()
        .text_color(ink)
        .hover(s => s.bg(color + TINT.medium))
        .tooltip(tip)
        .children(children),
      (_e, cx) => {
        cx.stop_propagation();
        openUrl(cx, url);
      },
    );
  }

  /** What a pull request needs, in one badge: its state's color, and how many replies wait on you. */
  pull(pr, tickets, t) {
    const [words, tone] = stateOf(pr),
      needs = needsOf(pr, tickets),
      ink = legible(t[tone], t, t[tone] + TINT.medium, { ground: INK.header });
    return this.badge(
      `pr-${pr.number}`,
      t[tone],
      ink,
      `#${pr.number} ${pr.title}\n${words}${needs ? `, ${needs} waiting on your reply` : ""}`,
      pr.needs[0]?.url ?? pr.url,
      icon("mods/canopy/pull-request.svg", 11, ink),
      `#${pr.number}`,
      words,
    );
  }
  /** The notification dot on a card's corner, with how much is open on it, in the color of the tab under Updates that lists it. Without a number it is only
   * the AI tool that waits. */
  corner(n, color, t) {
    if (!n) return div().absolute().top(-5).right(-4).w(14).h(14).rounded(circle(14)).bg(t.negative).border_2().border_color(INK.header);
    return badge(n, color, INK.header, t);
  }
  /** A card's place in the row. The dot sits on its corner, outside what the card itself may draw. */
  place(x, width, { count, color }, alert, faded, t, card) {
    return div()
      .absolute()
      .left(x)
      .top(this.top)
      .w(width)
      .h(CARD)
      .opacity(faded ? 0.4 : 1)
      .child(card)
      .when(alert, el => el.child(this.corner(count, color, t)));
  }

  /** A button of the header with a number on its corner. The number lies beside the button, not in it, or the button's outline would run through it. A click
   * on either opens the same. */
  counted(right, width, faded, open, number, el) {
    return div()
      .absolute()
      .right(right)
      .top(TOP)
      .w(width)
      .h(CARD)
      .opacity(faded ? 0.4 : 1)
      .child(el)
      .children(number ? [press(number, () => open())] : []);
  }
  /** Opens a worktree's menu below `x`, and keeps in mind whose it is: see `menus`. */
  menu(w, x) {
    this.menuOf = w.path;
    openMenu(w, x);
  }
  /** The three dots at the end of a card's badge: everything else you can do with the worktree. They take the color of what is going on. */
  dots(w, x, color) {
    const what = about(w),
      told = hint(what),
      tone = told ? theme()[told[0]] : color,
      open = this.menuOf === w.path;
    return press(
      dots(w.path, tone, { open, busy: what.tests?.running || what.stopping })
        .id(`menu-${w.path}`)
        .when(Boolean(told) || open, el => el.bg(tone + TINT.soft))
        .hover(s => s.bg(tone + TINT.strong))
        .tooltip([...(told ? [told[1]] : []), "Everything else for this worktree"].join("\n")),
      (_e, cx) => {
        cx.stop_propagation();
        this.over = null;
        this.menu(w, x);
      },
    );
  }
  /** Notices that the menu is gone, however it was closed: it says that it is there as long as it is. */
  menus(cx) {
    const now = kept.menu.get(),
      path = now && Date.now() - now.at < 1500 ? now.path : null;
    if (path) {
      if (this.menuOf !== path) cx.notify();
      this.menuOf = this.menuSeen = path; // the menu of a main checkout leads to the other ones
    } else if (this.menuOf && this.menuSeen === this.menuOf) {
      this.menuOf = this.menuSeen = null;
      cx.notify();
    }
  }

  /** How wide a card would like to be: its branch name in full, next to what else it shows, but never less than `least`. */
  want(branch, pr, rest, least = NAMED) {
    return Math.max(least, Math.min(MOST, 46 + (branch?.length ?? 13) * 6.7 + (pr ? 48 + stateOf(pr)[0].length * 6 + String(pr.number).length * 6 : 0) + rest));
  }

  /** One row: the branch name as a badge in the worktree's color, with the dots that open its menu, then its uncommitted files. */
  card(w, x, width, selected, t) {
    const color = colorOf(w),
      owner = ownerOf(w),
      tickets = w.tickets ?? [],
      pr = prOf(w),
      has = openOn(pr, tickets, t),
      notes = shows("notes") && noteTabs(w),
      space = spaceOf(w),
      status = STATUS[space?.status];
    const now = busy() ? job() : null,
      mine = Boolean(now) && (now.path === w.path || (now.kind === "create" && now.repo === w.repo && now.branch === w.branch)),
      alert = has.count > 0 || status === "blocked";
    const doing = mine ? (now.kind === "remove" ? "Removing" : "Opening") : status === "working" ? `${agentName()} is working` : null;
    // Only the card you are in always shows it. On the others it comes up under the pointer, over what stands there, so that the names get the room.
    const leave = go => {
        this.over = null; // what opens now lies between the card and the pointer, so the card never hears that it left
        go(w);
      },
      close = () => closeX(`remove-${w.path}`, 17, w.main ? "Done with this branch…" : "Remove this worktree…", t, () => leave(removeWorktree));
    const ended = endOf(endedOf(w)),
      fresh = newOf(sinceOf(w)),
      ground = selected ? over(color + TINT.soft, INK.header) : t.background; // what is on the card has to be read on this, so it can't be see-through
    const about = [
      w.branch ?? `${titleOf(w)}\nOn no branch (detached HEAD)`,
      owner && `${owner}'s work, here for your review`,
      ...tickets.map(k => ticketOf(k)?.summary),
      pr && `#${pr.number} ${stateOf(pr)[0]}`,
      ended?.[1],
      fresh?.[1],
      w.path,
      has.words,
      doing,
      status === "blocked" ? `${agentName()} is asking you something` : null,
    ]
      .filter(Boolean)
      .join("\n");
    return this.place(
      x,
      width,
      has,
      alert,
      now && !mine,
      t,
      press(
        h_flex()
          .id(`wt-${w.path}`)
          .size_full()
          .pl(5)
          .pr(6)
          .gap(6)
          .items_center()
          .rounded(ROUND.card)
          .overflow_hidden()
          .bg(selected ? color + TINT.soft : t.background)
          .when(selected, el => el.border_2().border_color(color))
          .when(!selected, el => el.border_1().border_color(t.input))
          .when(Boolean(owner), el => el.border_dashed())
          .when(!now, el => el.hover(s => s.bg(selected ? color + TINT.medium : t.hover)))
          .tooltip(about)
          .on_hover((on, cx) => {
            if (on) this.over = w.path;
            else if (this.over === w.path) this.over = null;
            else return;
            cx.notify();
          }),
        () => leave(goTo),
      )
        .child(
          h_flex()
            .min_w(0)
            .flex_shrink_1()
            .h(22)
            .pl(7)
            .pr(2)
            .gap(6)
            .items_center()
            .rounded(ROUND.item)
            .overflow_hidden()
            .bg(color + (selected ? TINT.strong : TINT.soft))
            .child(
              doing
                ? icon("spinner", 11, color).spin(900)
                : owner
                  ? icon(EYE, 12, color)
                  : press(div().id(`swatch-${w.path}`).w(9).h(9).flex_none().rounded(circle(9)).bg(color).tooltip("Change color"), (_e, cx) => {
                      cx.stop_propagation();
                      recolor(w);
                    }),
            )
            .child(
              div()
                .min_w(0)
                .flex_shrink_1()
                .truncate()
                .text_size(TEXT.control)
                .font_semibold()
                .text_color(selected ? t.foreground : legible(color, t, color + TINT.soft, { ground: t.background }))
                .child(titleOf(w)),
            )
            .child(this.dots(w, x + this.left, color)),
        )
        .when(Boolean(owner) && shows("owner"), el =>
          el.child(
            div()
              .flex_none()
              .max_w(110)
              .truncate()
              .text_size(TEXT.note)
              .text_color(legible(INK.review, t, null, { ground }))
              .child(owner),
          ),
        )
        .children(
          !shows("state")
            ? []
            : ended
              ? [chip(ended[0], endedOf(w).state === "merged" ? INK.pull : t.muted, t, ground)]
              : fresh
                ? [chip(fresh[0], t.accent, t, ground)]
                : [],
        )
        .children(
          turnOf(w) && shows("turn")
            ? [
                press(
                  h_flex()
                    .id(`turn-${w.path}`)
                    .flex_none()
                    .tooltip(`${agentName()} is finished: your turn\nThis goes away when you reply, or with a click`)
                    .child(
                      width < TIGHT
                        ? icon("circle-check", ICON.normal, legible(t.positive, t, null, { ground, least: 3 }))
                        : chip("Your turn", t.positive, t, ground),
                    ),
                  (_e, cx) => {
                    cx.stop_propagation();
                    dropTurn(w.path);
                  },
                ),
              ]
            : [],
        )
        .children(notes ? [notes] : [])
        .child(div().flex_1())
        .when(w.dirty > 0 && shows("dirty") && ((selected && width >= ROOMIER) || width >= this.want(titleOf(w), null, 23 + (turnOf(w) ? TURN : 0))), el =>
          el.child(
            div()
              .flex_none()
              .text_size(TEXT.badge)
              .text_color(legible(t.warning, t, null, { ground }))
              .child(`±${w.dirty}`),
          ),
        )
        .when(selected || this.over === w.path, el =>
          el.child(selected ? close() : div().absolute().right(5).top(6).rounded(ROUND.chip).bg(t.hover).child(close())),
        ),
    );
  }

  /** One of your open pull requests that isn't checked out: a click makes its worktree. */
  ghost(pr, x, width, t) {
    const has = openOn(pr, [], t),
      quiet = legible(t.dim, t, null, { ground: INK.header });
    return this.place(
      x,
      width,
      has,
      has.count > 0,
      busy(),
      t,
      press(
        h_flex()
          .id(`ghost-${pr.repo}-${pr.number}`)
          .size_full()
          .px(8)
          .gap(6)
          .items_center()
          .rounded(ROUND.card)
          .overflow_hidden()
          .border_1()
          .border_color(t.input)
          .border_dashed()
          .hover(s => s.bg(t.hover))
          .tooltip(`${pr.branch}\n${pr.title}\nClick to check it out in its own worktree${has.words ? `\n${has.words}` : ""}`),
        () => newWorktree(pr.repo, pr.branch),
      )
        .child(icon("plus", 11, quiet))
        .child(div().flex_1().min_w(0).truncate().text_size(TEXT.body).text_color(quiet).child(pr.branch))
        .child(this.pull(pr, pr.tickets ?? [], t)),
    );
  }

  /** Does it need you, and how much is open there? Whatever puts a number on a card's corner counts. */
  called(has, w = null) {
    return { calls: has.count > 0 || Boolean(w && needsYou(w)), count: has.count, words: has.words };
  }
  /** The same worktree while its repository is folded: see fold.js. */
  asDot(w, sel) {
    const status = spaceOf(w)?.status,
      said = [
        status === "blocked" && `${agentName()} is asking you something`,
        turnOf(w) && `${agentName()} is finished: your turn`,
        newOf(sinceOf(w))?.[1],
        status === "working" && `${agentName()} is working`,
        ownerOf(w) && `${ownerOf(w)}'s work, here for your review`,
      ];
    return {
      name: titleOf(w),
      color: colorOf(w),
      here: w.path === sel?.path,
      working: status === "working",
      blocked: status === "blocked",
      tip: [titleOf(w), ...said].filter(Boolean).join("\n"), // fold.js adds what is open there
      go: () => goTo(w),
    };
  }
  asGhostDot(p, t) {
    return {
      name: p.branch,
      color: t.muted,
      loose: true,
      tip: `${p.branch}\nYours, without a worktree`,
      go: () => newWorktree(p.repo, p.branch),
    };
  }

  /** + New Worktree at the end of the second row. */
  add(r, x, t) {
    return this.place(
      x,
      ADD,
      { count: 0 },
      false,
      busy(),
      t,
      button("wt-new", "New Worktree", "soft", t, () => newWorktree(r.path), {
        size: "header",
        color: t.positive,
        ground: INK.header,
        mark: "plus",
        tip: `In ${r.name}\nBranches off ${r.from}`,
      }).size_full(),
    );
  }

  /** The way to the cards that don't fit. Red when one of them waits for you. */
  more(hidden, x, t, short = false) {
    const n = hidden.filter(c => c.calls).length,
      color = n ? t.negative : t.muted,
      fill = color + (n ? TINT.medium : TINT.soft),
      names = this.names(hidden);
    const el = press(
      h_flex()
        .id("strip-more")
        .size_full()
        .items_center()
        .justify_center()
        .rounded(ROUND.card)
        .bg(fill)
        .border_1()
        .border_color(color + TINT.line)
        .text_size(TEXT.control)
        .font_semibold()
        .text_color(legible(color, t, fill, { ground: INK.header }))
        .hover(s => s.bg(color + TINT.strong))
        .tooltip(`${many(names.length, "more card")}${n ? `, and ${n === 1 ? "one waits" : `${n} wait`} for you` : ""}`)
        .gap(4)
        .child(short ? `+${names.length}` : `${names.length} more`)
        .child(icon("chevron-down", 11, legible(color, t, fill, { ground: INK.header }))),
      () => openMore(names, x + this.left),
    );
    return this.place(x, short ? FEW : MORE, { count: n, color: t.negative }, n > 0, busy(), t, el);
  }
  /** What the list of hidden cards is given: those that need you first. */
  names(hidden) {
    return [...hidden].sort((a, b) => Boolean(b.calls) - Boolean(a.calls)).map(nameFor);
  }

  /** The worktree being made: it has no card of its own yet. The dialog tells the steps. */
  coming(now, x, width, t) {
    return h_flex()
      .absolute()
      .left(x)
      .top(this.top)
      .w(width)
      .h(CARD)
      .px(10)
      .gap(6)
      .items_center()
      .rounded(ROUND.card)
      .overflow_hidden()
      .bg(t.accent + TINT.soft)
      .border_1()
      .border_color(t.accent)
      .child(icon("spinner", 12, t.accent).spin(900))
      .child(div().flex_1().min_w(0).truncate().text_size(TEXT.control).font_semibold().text_color(t.foreground).child(now.branch));
  }

  /** Where the system leaves them to the app: minimize, maximize and close. */
  controls(t) {
    return h_flex()
      .absolute()
      .right(0)
      .top(0)
      .h(TOP + CARD + TOP)
      .children(
        [
          ["minus", "Minimize", "minimize"],
          window()?.maximized ? ["icons/ctl-restore.svg", "Restore", "maximize"] : ["square", "Maximize", "maximize"],
          ["x", "Close", "close"],
        ].map(([name, tip, command]) =>
          h_flex()
            .id(`window-${command}`)
            .flex_none()
            .w(BUTTON)
            .h_full()
            .items_center()
            .justify_center()
            .text_color(t.dim)
            .cursor_pointer()
            .tooltip(tip)
            .hover(s => (command === "close" ? s.bg(t.negative + TINT.medium).text_color(t.negative) : s.bg(t.hover)))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click(() => run(`window.${command}`))
            .child(icon(name, 12, t.dim)),
        ),
      );
  }

  render() {
    const error = this.background?.error ?? null;
    const buttons = Boolean(window()?.buttons),
      AT = onMac() && !window()?.fullscreen ? LIGHTS / (settings().zoom || 1) : 10 /* like the islands below */,
      branded = prefers("logo"),
      known = kept.local.get()?.repos ?? [],
      style = repoHeader(),
      several = Boolean(style),
      words = this.width >= (several ? ROOMY : WORDS),
      START = Math.ceil(AT) + (branded ? logoWidth(LOGO, words) + 14 : 0),
      side = buttons ? 3 * BUTTON : 0,
      end = this.width >= ISLANDS ? 2 * GEAR : GEAR;
    const t = theme(),
      every = worktrees(),
      sel = current(every),
      homes = every.filter(isHome),
      here = every.filter(w => !isHome(w) && (!asideOf(w) || w.path === sel?.path)),
      repos = [...new Set(here.map(w => w.repo))],
      all = repos.flatMap(r => {
        return inOrder(here.filter(w => w.repo === r)); // a repository's cards stay together, for the brackets
      }),
      aside = every.filter(asideOf),
      hold = aside.length,
      calling = aside.filter(w => needsYou(w)).length,
      asked = reviews().length,
      yours = reviews().filter(r => r.yours).length,
      repo = sel?.repo ?? known[0]?.path,
      from = repo && !several ? originOf(repo, homes, isHome(sel), this.width < AMPLE) : null,
      LEFT = START + (from ? from.width + GAP : 0);
    const now = busy() ? job() : null,
      coming = now?.kind === "create" && !every.some(w => w.repo === now.repo && w.branch === now.branch) ? now : null;
    const loose = loosePrs(every).filter(p => !(coming?.repo === p.repo && coming.branch === p.branch));
    const room = Math.max(0, this.width - side - LEFT - end - GAP - (asked ? ASKED + GAP : 0) - (hold ? STUCK + GAP : 0) - 10 - GAP);
    // The row, from left to right. `want`: how wide a card would like to be, `fixed`: how wide a bracket is, `draw`: at which place, and how wide.
    const candidates = [
      ...all.map(w => ({
        repo: w.repo,
        path: w.path,
        ...this.called(openOn(prOf(w), w.tickets ?? [], t), w),
        ...(several ? this.asDot(w, sel) : {}),
        want: this.want(
          titleOf(w),
          null,
          (w.path === sel?.path ? 46 : 23) +
            (turnOf(w) && shows("turn") ? TURN : 0) +
            ((endedOf(w) || sinceOf(w)) && shows("state") ? 58 : 0) +
            (shows("notes") ? noteRoom(w) : 0) +
            (w.dirty > 0 && shows("dirty") ? 28 : 0) +
            (ownerOf(w) && shows("owner") ? Math.min(110, ownerOf(w).length * 6.2) + 6 : 0),
          several ? 0 : NAMED,
        ),
        draw: (x, width) => this.card(w, x, width, w.path === sel?.path, t),
      })),
      ...loose.map(p => ({
        ...(several ? { repo: p.repo, ...this.asGhostDot(p, t) } : {}),
        url: p.url,
        ...this.called(openOn(p, p.tickets ?? [], t)),
        want: Math.min(300, this.want(p.branch, p, 0)),
        draw: (x, width) => this.ghost(p, x, width, t),
      })),
      ...(coming ? [{ repo: coming.repo, path: COMING, want: this.want(coming.branch, null, 0), draw: (x, width) => this.coming(coming, x, width, t) }] : []),
    ];
    const second = style === "rows"; // the cards are in a row of their own
    this.left = second ? EDGE : LEFT;
    this.top = second ? 6 : TOP;
    const show = coming ? COMING : sel?.path;
    // With several repositories you may have a look in one that you are not in, until you go to another worktree.
    if (this.lookedFrom !== show) this.look = null;
    const groups = several
        ? known.map(r => ({
            path: r.path,
            name: r.name,
            from: r.default ?? "its default branch",
            homes: busyHomes(every).filter(w => w.repo === r.path),
            cards: candidates.filter(c => c.repo === r.path),
          }))
        : [],
      open = groups.find(r => r.path === (coming?.repo ?? this.look ?? repo)) ?? groups[0],
      plan = !several
        ? null
        : second
          ? { room: this.width - 2 * EDGE - ADD - GAP }
          : style === "next"
            ? alone(open, room, FEW)
            : planned(groups, open, room, FEW),
      [cards, hidden] = several
        ? showing(open.cards, plan.room, FEW, (all, n) => fitting(all, n, n, show))
        : fitting(candidates, Math.floor((room - 2 * SIDE - MORE) / (NAMED + GAP)), Math.floor((room - 2 * SIDE + GAP) / (NAMED + GAP)), show);
    // The brackets are around the worktrees of the repository that the header starts with: not another one's, nor a pull request that has no worktree yet.
    const first = cards.findIndex(c => c.repo && c.repo === repo),
      inside = cards.filter(c => c.repo && c.repo === repo),
      others = cards.filter(c => !inside.includes(c)),
      bracket = which => ({ fixed: BRACE, draw: x => brace(which, x, t) }),
      rest = hidden.length ? [{ fixed: several ? FEW : MORE, draw: x => this.more(hidden, x, t, several) }] : [],
      act = {
        show: path => {
          this.look = path;
          this.lookedFrom = show;
        },
        list: (some, x) => openMore(this.names(some), x + LEFT),
        make: r => newWorktree(r.path),
        menu: (w, x) => this.menu(w, x + LEFT),
        menuOpen: this.menuOf,
      },
      row = second
        ? [...cards, ...rest, { fixed: ADD, draw: x => this.add(open, x, t) }]
        : several
          ? style === "next"
            ? oneByOne({ repos: groups, open, inside: [...cards, ...rest], cards, slim: plan.slim }, act, t)
            : folded({ repos: groups, open, mine: repo, how: plan.how, inside: [...cards, ...rest] }, act, t)
          : inside.length
            ? [...others.slice(0, first), bracket("open"), ...inside, bracket("close"), ...others.slice(first), ...rest]
            : [...others, ...rest];
    const sum = (some, size) => some.reduce((all, c) => all + size(c), 0),
      widths = shares(
        cards.map(c => c.want),
        several ? plan.room - rest.length * (FEW + GAP) - cards.length * GAP : room - sum(row, c => (c.fixed ?? 0) + GAP) + GAP,
        cards.findIndex(c => c.path && c.path === show),
        several ? w => Math.min(w, SLIM) : undefined,
      ),
      wide = c => c.fixed ?? widths[cards.indexOf(c)],
      at = n => sum(row.slice(0, n), c => wide(c) + (c.gap ?? GAP)),
      total = at(row.length);
    const view = second ? this.width - 2 * EDGE : room;
    // Brings a newly selected card into view, or the one being made, with the bracket that may be beside it.
    const i = row.findIndex(c => c.path && c.path === show);
    if (i >= 0 && this.shown !== show) {
      this.shown = show;
      this.offset = Math.max(Math.min(this.offset, at(i) - SIDE), at(i + 1) + SIDE - view);
    }
    this.offset = Math.max(0, Math.min(this.offset, total - view));
    const asks = legible(INK.review, t, INK.review + TINT.medium, { ground: INK.header }),
      empty = kept.config.get()?.repos?.length === 0,
      note =
        error ??
        (empty
          ? "Add your repositories to start"
          : all.length + loose.length || coming
            ? null
            : every.length
              ? "No worktrees yet"
              : (kept.local.get()?.repos?.length ?? 0) < (kept.config.get()?.repos?.length ?? 1)
                ? "Reading worktrees…"
                : "No worktrees found");
    return div()
      .id("canopy-strip")
      .relative()
      .size_full()
      .overflow_hidden()
      .bg(INK.header)
      .border_b(1)
      .border_color(t.input)
      .on_size_change((size, cx) => {
        this.width = zoomed(size).w;
        this.high = zoomed(size).h;
        cx.notify();
      })
      .on_scroll_wheel((e, cx) => {
        this.offset -= Math.abs(e.delta.x) > Math.abs(e.delta.y) ? e.delta.x : e.delta.y;
        cx.notify();
      })
      .when(branded, el =>
        el.child(
          div()
            .absolute()
            .left(AT)
            .top(TOP + (CARD - LOGO) / 2)
            .child(logo(LOGO, t, words)),
        ),
      )
      .children(
        from
          ? [
              origin(from, { faded: now, open: this.menuOf, menu: w => this.menu(w, START) }, t)
                .absolute()
                .left(START)
                .top(TOP),
            ]
          : [],
      )
      .when(second, el => {
        const head = tabs({ repos: groups, open, mine: repo, room }, act, t);
        return el
          .child(
            div()
              .absolute()
              .left(LEFT)
              .top(0)
              .w(room)
              .h(HEIGHT.header)
              .overflow_hidden()
              .children(head.map((c, n) => c.draw(sum(head.slice(0, n), c => c.fixed + c.gap)))),
          )
          .child(div().absolute().left(0).right(0).top(HEIGHT.header).h(1).bg(t.input));
      })
      .child(
        div()
          .absolute()
          .left(this.left)
          .top(second ? HEIGHT.header + 1 : 0)
          .w(view)
          .h(second ? HEIGHT.second : HEIGHT.header)
          .overflow_hidden()
          .children(row.map((c, n) => c.draw(at(n) - this.offset, wide(c))))
          .when(Boolean(note), el =>
            el.child(
              press(
                h_flex()
                  .id("strip-note")
                  .absolute()
                  .left(total)
                  .top(this.top)
                  .h(CARD)
                  .items_center()
                  .text_size(TEXT.body)
                  .text_color(legible(error ? t.negative : empty ? t.accent : t.dim, t, null, { ground: INK.header }))
                  .child(note),
                () => {
                  if (empty) openSetup();
                },
              ),
            ),
          ),
      )
      .when(asked > 0, el =>
        el.child(
          this.counted(
            side + 10 + end + GAP + (hold ? STUCK + GAP : 0),
            ASKED,
            now,
            openReviews,
            yours > 0 && badge(yours, t.solid, INK.header, t, t.solid_foreground).id("reviews-count"),
            press(
              h_flex()
                .id("reviews")
                .size_full()
                .gap(6)
                .items_center()
                .justify_center()
                .rounded(ROUND.card)
                .bg(INK.review + TINT.wash)
                .border_1()
                .border_dashed()
                .border_color(INK.review + TINT.line)
                .text_size(TEXT.body)
                .font_medium()
                .text_color(asks)
                .hover(s => s.bg(INK.review + TINT.medium))
                .tooltip(yours ? `${yours} of these ${yours === 1 ? "is" : "are"} assigned to you` : "Teammates' pull requests that wait for your review")
                .child(icon(EYE, 13, asks))
                .child(`Reviews ${asked}`),
              () => openReviews(),
            ),
          ),
        ),
      )
      .when(hold > 0, el =>
        el.child(
          this.counted(
            side + 10 + end + GAP,
            STUCK,
            now,
            openStuck,
            this.corner(hold, calling ? t.negative : INK.hold, t).id("stuck-count"),
            button("stuck", "On hold", "hold", t, () => openStuck(), {
              size: "header",
              tip: [`${many(hold, "worktree")} on hold`, calling && `${calling} of them ${calling === 1 ? "needs" : "need"} you`].filter(Boolean).join("\n"),
            }).size_full(),
          ),
        ),
      )
      .when(end > GEAR, el =>
        el.child(
          press(
            h_flex()
              .id("strip-islands")
              .absolute()
              .right(side + 10 + GEAR)
              .top(TOP)
              .w(GEAR)
              .h(CARD)
              .items_center()
              .justify_center()
              .rounded(ROUND.card)
              .hover(s => s.bg(t.hover))
              .tooltip("Arrange the islands: move, add and put away")
              .child(icon("mods/canopy/islands.svg", 15, legible(t.dim, t, null, { ground: INK.header, least: 3 }))),
            () => openArranger(),
          ),
        ),
      )
      .child(
        press(
          h_flex()
            .id("setup")
            .absolute()
            .right(side + 10)
            .top(TOP)
            .w(GEAR)
            .h(CARD)
            .items_center()
            .justify_center()
            .rounded(ROUND.card)
            .hover(s => s.bg(t.hover))
            .tooltip(gearTip())
            .child(icon("settings", 15, legible(t.dim, t, null, { ground: INK.header, least: 3 })))
            .children(gearDot(t)),
          () => openSetup(newer() || trying() ? "about" : undefined),
        ),
      )
      .when(buttons, el => el.child(this.controls(t)));
  }
}
