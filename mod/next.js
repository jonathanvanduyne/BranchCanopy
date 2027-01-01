// What to do next: every worktree with what it waits for, those that need you first, and one button for each. The viewer shows it while no worktree is open.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { button } from "./button.js";
import { dot, repoNote } from "./chip.js";
import {
  EYE,
  agentName,
  asideOf,
  colorOf,
  endedOf,
  goTo,
  icon,
  inOrder,
  isHome,
  loosePrs,
  needsYou,
  newWorktree,
  openOn,
  openReviews,
  ownerOf,
  prOf,
  press,
  removeWorktree,
  repoOf,
  rowOf,
  sinceOf,
  spaceOf,
  titleOf,
  turnOf,
  unreadReviews,
  worktrees,
} from "./data.js";
import { endOf, newOf } from "./order.js";
import { legible } from "./palette.js";
import { ROUND, SPACE, TEXT } from "./sizes.js";
import { many } from "./words.js";

const WIDTH = 620;
const GROUPS = [
  ["you", "Needs you"],
  ["going", "In progress"],
  ["done", "Done"],
];

/** What there is to do on it, in words: the thing itself when there is only one. */
function toDo(has) {
  const [first] = has.rows,
    only = has.count === 1 && first?.title;
  const verb = first?.review ? "Review" : first?.group === "fix" ? "Fix" : first?.group === "next" ? "Open" : "Answer";
  return { words: only || has.words, verb, tab: verb === "Answer" ? "talk" : "todo" };
}
/** What a worktree waits for: { group, words, tone, verb, tab }. The first thing that is true counts. `tab`: where it stands under Updates, if it does. */
export function nextOf(w, t) {
  const status = spaceOf(w)?.status,
    has = openOn(prOf(w), w.tickets ?? [], t),
    ended = endedOf(w),
    dirty = w.dirty > 0 ? many(w.dirty, "uncommitted file") : null;
  if (status === "blocked") return { group: "you", words: `${agentName()} is asking you something`, tone: t.negative, verb: "Answer" };
  if (turnOf(w) && has.count === 0) return { group: "you", words: `${agentName()} is finished and waits for you`, tone: t.positive, verb: "Reply" };
  if (has.count > 0) return { group: "you", tone: has.color, ...toDo(has) };
  if (sinceOf(w)) return { group: "you", words: newOf(sinceOf(w))[1], tone: t.accent, verb: "Review", tab: "todo" };
  if (ended && !ended.later) return { group: "done", words: [endOf(ended)[1], dirty].filter(Boolean).join(", "), tone: t.muted, verb: "Remove…" };
  if (status === "working") return { group: "going", words: `${agentName()} is working`, tone: t.muted, verb: "Watch" };
  if (ownerOf(w)) return { group: "going", words: `${ownerOf(w)}'s work, here for your review`, tone: t.muted, verb: "Review" };
  return { group: "going", words: dirty ?? "Nothing uncommitted", tone: dirty ? t.warning : t.muted, verb: "Open" };
}

/** Your pull request without a worktree here. */
function nextOfPr(pr, t) {
  const has = openOn(pr, pr.tickets ?? [], t);
  return {
    group: has.count ? "you" : "going",
    tone: has.count ? has.color : t.muted,
    words: has.count ? toDo(has).words : "Yours, without a worktree",
    verb: "Check out",
  };
}

/** `w`: a worktree, or `pr`: a pull request without one. */
function row({ w, pr, next }, main, t) {
  const id = w?.path ?? pr.url,
    color = w ? colorOf(w) : t.muted,
    show = () => (w ? goTo(w, next.tab) : newWorktree(pr.repo, pr.branch)),
    go = () => (next.group === "done" ? removeWorktree(w) : show());
  return press(
    h_flex()
      .id(`next-${id}`)
      .flex_none()
      .h(rowOf(46))
      .px(SPACE.wide)
      .gap(SPACE.wide)
      .items_center()
      .rounded(ROUND.control)
      .hover(s => s.bg(t.hover)),
    show,
  )
    .child(
      h_flex()
        .flex_none()
        .w(14)
        .justify_center()
        .child(!w ? icon("plus", 12, color) : ownerOf(w) ? icon(EYE, 13, color) : dot(color)),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(
          h_flex()
            .gap(SPACE.normal)
            .items_center()
            .child(
              div()
                .min_w(0)
                .truncate()
                .text_size(TEXT.lead)
                .font_semibold()
                .text_color(legible(color, t))
                .child(w ? titleOf(w) : pr.branch),
            )
            .children(repoNote(w?.main ? null : repoOf(w ?? pr), t)),
        )
        .child(
          div()
            .truncate()
            .text_size(TEXT.small)
            .text_color(legible(next.tone, t))
            .child(w && asideOf(w) ? `${next.words}, on hold` : next.words),
        ),
    )
    .child(
      button(`next-go-${id}`, next.verb, main ? "main" : "quiet", t, (_e, cx) => {
        cx.stop_propagation();
        go();
      }),
    );
}

/** What the page lists. Of those on hold only the ones that need you: the others are out of your way on purpose. */
function listed(t) {
  const all = worktrees(),
    mine = all.filter(w => !isHome(w) && (!asideOf(w) || needsYou(w)));
  return [
    ...[...new Set(mine.map(w => w.repo))].flatMap(r => inOrder(mine.filter(w => w.repo === r))).map(w => ({ w, next: nextOf(w, t) })),
    ...loosePrs(all).map(pr => ({ pr, next: nextOfPr(pr, t) })),
  ];
}
/** Is there anything to list? */
export const anythingNext = t => listed(t).length > 0 || unreadReviews().length > 0;

/** [the words on top, the ones under them]. */
function heading(waiting, unread) {
  const n = waiting.length,
    word = waiting.every(r => r.w) ? "worktree" : waiting.some(r => r.w) ? "thing" : "pull request";
  if (n) return [`${many(n, word)} ${n === 1 ? "needs" : "need"} you`, "The first button is a good place to start"];
  if (unread) return [`${many(unread, "review")} ${unread === 1 ? "waits" : "wait"} for you`, "Nothing else does. A good moment to help a teammate"];
  return ["All clear", "Nothing waits for you. Go on where you left off, or start something new"];
}

/** The whole page. */
export function nextPage(t) {
  const rows = listed(t),
    waiting = rows.filter(r => r.next.group === "you"),
    unread = unreadReviews().length,
    [title, under] = heading(waiting, unread),
    home = rows.find(r => r.w)?.w.repo ?? worktrees()[0]?.repo;
  return div()
    .id("next")
    .flex_1()
    .min_h(0)
    .overflow_y_scroll()
    .child(
      v_flex()
        .w_full()
        .items_center()
        .p(SPACE.page)
        .child(
          v_flex()
            .w_full()
            .max_w(WIDTH)
            .gap(SPACE.page)
            .child(
              h_flex()
                .px(SPACE.wide)
                .gap(SPACE.wide)
                .items_center()
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(SPACE.hair)
                    .child(div().text_size(TEXT.heading).font_semibold().text_color(t.foreground).child(title))
                    .child(div().text_size(TEXT.body).text_color(t.muted).child(under)),
                )
                .child(button("next-new", "New Worktree", rows.length ? "quiet" : "main", t, () => newWorktree(home), { mark: "plus" })),
            )
            .children(
              GROUPS.flatMap(([id, words]) => {
                const some = rows.filter(r => r.next.group === id);
                return some.length
                  ? [
                      v_flex()
                        .gap(SPACE.hair)
                        .child(div().px(SPACE.wide).text_size(TEXT.small).font_medium().text_color(t.muted).child(words))
                        .children(some.map(r => row(r, r === some[0] && id === "you", t))),
                    ]
                  : [];
              }),
            )
            .when(unread > 0, el =>
              el.child(
                h_flex()
                  .px(SPACE.wide)
                  .gap(SPACE.wide)
                  .items_center()
                  .child(
                    h_flex()
                      .flex_none()
                      .w(14)
                      .justify_center()
                      .child(icon(EYE, 13, t.muted)),
                  )
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .text_size(TEXT.control)
                      .text_color(t.muted)
                      .child(
                        waiting.length
                          ? `${many(unread, "more pull request")} ${unread === 1 ? "waits" : "wait"} for your review`
                          : `${many(unread, "pull request")} to review`,
                      ),
                  )
                  .child(button("next-reviews", "See reviews", waiting.length ? "quiet" : "main", t, () => openReviews())),
              ),
            ),
        ),
    );
}
