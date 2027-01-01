// Teammates' pull requests that wait for your review. A click checks one out in its own worktree, outlined in silver.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, props, run } from "herdr";
import { chip, strongChip } from "./chip.js";
import { INK, TINT } from "./colors.js";
import { EYE, HOSTS, ago, headOf, hostName, icon, newWorktree, openUrl, openWorktree, press, repoOf, reviews, spaceOf, worktrees } from "./data.js";
import { backdrop, sheet } from "./dialog.js";
import { holdKeys } from "./keys.js";
import { kept } from "./kept.js";
import { newOf } from "./order.js";
import { nothing, wrong } from "./notice.js";
import { legible, over } from "./palette.js";
import { ROUND, SPACE, TEXT } from "./sizes.js";
import { theme } from "./theme.js";
import { many } from "./words.js";

const CHECKS = {
  SUCCESS: ["Checks pass", "positive"],
  FAILURE: ["Checks fail", "negative"],
  ERROR: ["Checks fail", "negative"],
  PENDING: ["Checks running", "warning"],
  EXPECTED: ["Checks running", "warning"],
};

export class Reviews {
  init(_props, cx) {
    holdKeys(this, cx);
  }
  close() {
    closeOverlay(props().overlay);
  }

  open(r, w) {
    this.close();
    if (!w) return newWorktree(r.repo, r.branch);
    const space = spaceOf(w);
    if (space) run("space.select", { id: space.id });
    else openWorktree(w);
  }

  row(r, w, t) {
    const checks = CHECKS[r.ci],
      under = r.yours ? over(t.accent + TINT.medium, t.popover) : t.hover,
      written = color => legible(color, t, null, { ground: under });
    // A fork's branch isn't in this repository, so it can only be read on the code host.
    const row = press(
      h_flex()
        .id(`review-${r.repo}-${r.number}`)
        .flex_1()
        .min_w(0)
        .px(10)
        .py(8)
        .gap(10)
        .items_center()
        .rounded(ROUND.control)
        .border_1()
        .border_color(r.yours ? t.accent + TINT.line : t.popover)
        .when(Boolean(r.yours), el => el.bg(t.accent + TINT.soft))
        .hover(s => s.bg(r.yours ? t.accent + TINT.medium : t.hover))
        .tooltip(r.fork ? `From a fork: opens on ${hostName(r.repo)}` : w ? "Go to its worktree" : "Check it out in its own worktree"),
      (_e, cx) => (r.fork ? openUrl(cx, r.url) : this.open(r, w)),
    )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(3)
          .child(div().truncate().text_size(TEXT.lead).text_color(t.foreground).child(r.title))
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .text_size(TEXT.small)
              .text_color(written(t.muted))
              .overflow_hidden()
              .children(repoOf(r) ? [div().flex_none().max_w(140).truncate().child(repoOf(r))] : [])
              .child(div().flex_none().text_color(written(INK.review)).child(r.author))
              .child(div().flex_none().child(`#${r.number}`))
              .child(
                h_flex()
                  .flex_none()
                  .gap(5)
                  .child(div().text_color(written(t.positive)).child(`+${r.add}`))
                  .child(div().text_color(written(t.negative)).child(`−${r.del}`)),
              )
              .child(div().flex_none().child(many(r.files, "file")))
              .child(div().flex_none().child(ago(r.at))),
          ),
      )
      .when(Boolean(r.yours), el => el.child(strongChip("Assigned to you", t)))
      .children(
        r.since
          ? [
              press(
                h_flex()
                  .id(`review-since-${r.number}`)
                  .flex_none()
                  .tooltip(`${newOf(r.since)[1]}\n${r.since.rewritten ? "Opens all of its changes" : "Opens only what changed since then"}`)
                  .child(chip(r.since.rewritten ? "Rewritten since your review" : newOf(r.since)[1], t.accent, t, under)),
                (_e, cx) => {
                  cx.stop_propagation();
                  openUrl(cx, r.since.url);
                },
              ),
            ]
          : [],
      )
      .when(r.draft, el => el.child(chip("Draft", t.muted, t, under)))
      .when(Boolean(checks), el => el.child(chip(checks?.[0] ?? "", t[checks?.[1] ?? "neutral"], t, under)))
      .when(Boolean(w), el => el.child(chip("Checked out", INK.review, t, under)));
    // Beside the row, not on it: the row makes a worktree, this only opens a page.
    const host = hostName(r.repo),
      web = press(
        h_flex()
          .id(`review-web-${r.repo}-${r.number}`)
          .flex_none()
          .w(36)
          .h(36)
          .items_center()
          .justify_center()
          .rounded(ROUND.control)
          .border_1()
          .border_color(t.input)
          .bg(t.raised)
          .hover(s => s.bg(t.selected))
          .tooltip(`Open on ${host}`)
          .child(host === HOSTS.github ? icon("mods/canopy/github.svg", 17, t.foreground) : icon("mods/canopy/external.svg", 15, t.foreground)),
        (_e, cx) => openUrl(cx, r.url),
      );
    return h_flex()
      .mx(8)
      .my(r.yours ? 2 : 0)
      .gap(6)
      .items_center()
      .child(row)
      .child(web);
  }

  render() {
    const t = theme(),
      all = worktrees(),
      list = [...reviews()].sort((a, b) => Boolean(b.yours) - Boolean(a.yours) || a.draft - b.draft || (a.at < b.at ? 1 : -1)),
      error = kept.remote.get()?.error;
    return backdrop(this, "canopy-reviews", t).child(
      sheet(
        this,
        {
          id: "reviews",
          mark: EYE,
          title: "Waiting for your review",
          count: list.length,
          color: INK.review,
          dashed: true,
          flush: true,
          rows: v_flex()
            .py(SPACE.close)
            .when(Boolean(error), el =>
              el.child(
                div()
                  .px(SPACE.page)
                  .py(SPACE.close)
                  .child(wrong(`Couldn't refresh: ${error}`, t)),
              ),
            )
            .children(
              list.map(r =>
                this.row(
                  r,
                  all.find(w => w.repo === r.repo && (w.branch ? w.branch === r.branch : headOf(w)?.number === r.number)),
                  t,
                ),
              ),
            )
            .when(!list.length, el => el.child(div().px(18).py(SPACE.wide).child(nothing("Nobody waits for your review", t)))),
        },
        t,
      ),
    );
  }
}
