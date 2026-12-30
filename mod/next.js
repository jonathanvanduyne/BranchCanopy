// What to do next: every worktree with what it waits for, those that need you first, and one button for each. The viewer shows it while no worktree is open.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { button } from "./button.js";
import { dot } from "./chip.js";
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
  newWorktree,
  openOn,
  openReviews,
  ownerOf,
  prOf,
  press,
  removeWorktree,
  reviews,
  sinceOf,
  spaceOf,
  titleOf,
  turnOf,
  worktrees,
} from "./data.js";
import { endOf, newOf } from "./order.js";
import { legible } from "./palette.js";
import { ROUND, SPACE, TEXT } from "./sizes.js";
import { many } from "./words.js";

const WIDTH = 620,
  ROW = 46;
const GROUPS = [
  ["you", "Needs you"],
  ["going", "In progress"],
  ["done", "Done"],
];

/** What there is to do on it, in words: the thing itself when there is only one. */
function toDo(has) {
  const [first] = has.rows,
    only = has.count === 1 && first?.title;
  return { words: only || has.words, verb: first?.review ? "Review" : first?.group === "fix" ? "Fix" : first?.group === "next" ? "Open" : "Answer" };
}
/** What a worktree waits for: { group, words, tone, verb }. The first thing that is true counts. */
export function nextOf(w, t) {
  const status = spaceOf(w)?.status,
    has = openOn(prOf(w), w.tickets ?? [], t),
    ended = endedOf(w),
    dirty = w.dirty > 0 ? many(w.dirty, "uncommitted file") : null;
  if (status === "blocked") return { group: "you", words: `${agentName()} is asking you something`, tone: t.negative, verb: "Answer" };
  if (turnOf(w) && has.count === 0) return { group: "you", words: `${agentName()} is finished and waits for you`, tone: t.positive, verb: "Reply" };
  if (has.count > 0) return { group: "you", tone: has.color, ...toDo(has) };
  if (sinceOf(w)) return { group: "you", words: newOf(sinceOf(w))[1], tone: t.accent, verb: "Review" };
  if (ended && !ended.later) return { group: "done", words: [endOf(ended)[1], dirty].filter(Boolean).join(", "), tone: t.muted, verb: "Remove…" };
  if (status === "working") return { group: "going", words: `${agentName()} is working`, tone: t.muted, verb: "Watch" };
  if (ownerOf(w)) return { group: "going", words: `${ownerOf(w)}'s work, here for your review`, tone: t.muted, verb: "Review" };
  return { group: "going", words: dirty ?? "Nothing uncommitted", tone: dirty ? t.warning : t.muted, verb: "Open" };
}

function row({ w, next }, main, t) {
  const color = colorOf(w),
    go = () => (next.group === "done" ? removeWorktree(w) : goTo(w));
  return press(
    h_flex()
      .id(`next-${w.path}`)
      .flex_none()
      .h(ROW)
      .px(SPACE.wide)
      .gap(SPACE.wide)
      .items_center()
      .rounded(ROUND.control)
      .hover(s => s.bg(t.hover)),
    () => goTo(w),
  )
    .child(
      h_flex()
        .flex_none()
        .w(14)
        .justify_center()
        .child(ownerOf(w) ? icon(EYE, 13, color) : dot(color)),
    )
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(1)
        .child(div().truncate().text_size(TEXT.lead).font_semibold().text_color(legible(color, t)).child(titleOf(w)))
        .child(div().truncate().text_size(TEXT.small).text_color(legible(next.tone, t)).child(next.words)),
    )
    .child(
      button(`next-go-${w.path}`, next.verb, main ? "main" : "quiet", t, (_e, cx) => {
        cx.stop_propagation();
        go();
      }),
    );
}

/** The whole page. */
export function nextPage(t) {
  const all = worktrees(),
    mine = all.filter(w => !isHome(w) && !asideOf(w)),
    rows = [...new Set(mine.map(w => w.repo))].flatMap(r => inOrder(mine.filter(w => w.repo === r))).map(w => ({ w, next: nextOf(w, t) })),
    waiting = rows.filter(r => r.next.group === "you").length,
    unread = reviews().filter(r => !all.some(w => w.repo === r.repo && w.branch === r.branch)).length;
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
                    .child(
                      div()
                        .text_size(TEXT.heading)
                        .font_semibold()
                        .text_color(t.foreground)
                        .child(waiting ? `${many(waiting, "worktree")} ${waiting === 1 ? "needs" : "need"} you` : "All clear"),
                    )
                    .child(
                      div()
                        .text_size(TEXT.body)
                        .text_color(t.muted)
                        .child(
                          waiting ? "The first button is a good place to start" : "Nothing waits for you. Go on where you left off, or start something new",
                        ),
                    ),
                )
                .child(button("next-new", "New Worktree", rows.length ? "quiet" : "main", t, () => newWorktree((mine[0] ?? all[0]).repo), { mark: "plus" })),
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
                      .child(`${many(unread, "more pull request")} ${unread === 1 ? "waits" : "wait"} for a review`),
                  )
                  .child(button("next-reviews", "See reviews", "quiet", t, () => openReviews())),
              ),
            ),
        ),
    );
}
