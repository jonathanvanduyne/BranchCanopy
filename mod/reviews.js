// Teammates' pull requests that wait for your review. A click checks one out in its own worktree, outlined in silver.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props, run, shared, theme } from "herdr";
import { INK, TINT } from "./colors.js";
import { EYE, HOSTS, ago, chip, closeX, hostName, icon, newWorktree, openUrl, openWorktree, press, reviews, spaceOf, worktrees } from "./data.js";

const CHECKS = { SUCCESS: ["Checks pass", "done"], FAILURE: ["Checks fail", "blocked"], ERROR: ["Checks fail", "blocked"], PENDING: ["Checks running", "working"], EXPECTED: ["Checks running", "working"] };

export class Reviews {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    if (!checking()) this.handle.focus();
  }
  close() { closeOverlay(props().overlay); }

  open(r, w) {
    this.close();
    if (!w) return newWorktree(r.repo, r.branch);
    const space = spaceOf(w);
    if (space) run("space.select", { id: space.id }); else openWorktree(w);
  }

  row(r, w, t) {
    const checks = CHECKS[r.ci];
    // A fork's branch isn't in this repository, so it can only be read on the code host.
    const row = press(h_flex().id(`review-${r.repo}-${r.number}`).flex_1().min_w(0).px(10).py(8).gap(10).items_center().rounded(8).border_1().border_color(r.yours ? t.accent + TINT.line : t.popover).when(Boolean(r.yours), el => el.bg(t.accent + TINT.soft)).hover(s => s.bg(r.yours ? t.accent + TINT.medium : t.hover)).tooltip(r.fork ? `From a fork: opens on ${hostName(r.repo)}` : w ? "Go to its worktree" : "Check it out in its own worktree"), (_e, cx) => r.fork ? openUrl(cx, r.url) : this.open(r, w))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().truncate().text_size(13).text_color(t.foreground).child(r.title))
        .child(h_flex().gap(8).items_center().text_size(11.5).text_color(t.dim).overflow_hidden()
          .child(div().flex_none().text_color(INK.review).child(r.author)).child(div().flex_none().child(`#${r.number}`))
          .child(h_flex().flex_none().gap(5).child(div().text_color(t.done).child(`+${r.add}`)).child(div().text_color(t.blocked).child(`−${r.del}`)))
          .child(div().flex_none().child(`${r.files} ${r.files === 1 ? "file" : "files"}`)).child(div().flex_none().child(ago(r.at)))))
      .when(Boolean(r.yours), el => el.child(h_flex().flex_none().h(18).px(6).items_center().rounded(5).bg(t.solid).text_size(10.5).font_semibold().text_color(t.solid_foreground).whitespace_nowrap().child("Assigned to you")))
      .when(r.draft, el => el.child(chip("Draft", t.muted, t)))
      .when(Boolean(checks), el => el.child(chip(checks?.[0] ?? "", t[checks?.[1] ?? "dim"], t)))
      .when(Boolean(w), el => el.child(chip("Checked out", INK.review, t)));
    // Beside the row, not on it: the row makes a worktree, this only opens a page.
    const host = hostName(r.repo), web = press(h_flex().id(`review-web-${r.repo}-${r.number}`).flex_none().w(36).h(36).items_center().justify_center().rounded(8).border_1().border_color(t.input).bg(t.raised).hover(s => s.bg(t.selected)).tooltip(`Open on ${host}`)
      .child(host === HOSTS.github ? icon("mods/canopy/github.svg", 17, t.foreground) : icon("mods/canopy/external.svg", 15, t.foreground)), (_e, cx) => openUrl(cx, r.url));
    return h_flex().mx(8).my(r.yours ? 2 : 0).gap(6).items_center().child(row).child(web);
  }

  render() {
    const t = theme(), all = worktrees(), list = [...reviews()].sort((a, b) => Boolean(b.yours) - Boolean(a.yours) || a.draft - b.draft || (a.at < b.at ? 1 : -1)), error = shared("canopy.remote")?.error;
    return v_flex().id("canopy-reviews").track_focus(this.handle).size_full().p(16).justify_center().text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") this.close(); cx.stop_propagation(); })
      .child(v_flex().size_full().overflow_hidden().rounded(12).border_2().border_dashed().border_color(INK.review).bg(t.popover).shadow_lg()
        .child(h_flex().flex_none().h(48).pl(16).pr(10).gap(10).items_center().bg(INK.review + TINT.wash).border_b(1).border_color(INK.review + TINT.strong)
          .child(icon(EYE, 16, INK.review)).child(div().flex_none().text_size(14).font_semibold().child("Waiting for your review")).child(div().flex_none().text_color(t.dim).child(String(list.length))).child(div().flex_1())
          .child(closeX("reviews-close", 26, "Close", t, () => this.close())))
        .when(Boolean(error), el => el.child(div().flex_none().px(16).py(6).text_size(12).text_color(t.blocked).child(`Couldn't refresh: ${error}`)))
        .child(v_flex().id("reviews-list").flex_1().min_h(0).overflow_y_scrollbar().py(6)
          .children(list.map(r => this.row(r, all.find(w => w.repo === r.repo && w.branch === r.branch), t)))
          .when(!list.length, el => el.child(div().px(18).py(12).text_color(t.dim).child("Nobody waits for your review")))));
  }
}
