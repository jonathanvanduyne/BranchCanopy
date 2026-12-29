// The dialog behind "On hold" in the header: the worktrees you put there, and those that can't move on. Putting one on hold only takes its card
// out of the header. What counts as stuck is in stuck.js.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props, run, theme } from "herdr";
import { INK, TINT } from "./colors.js";
import { asideOf, button, calls, chip, closeX, colorOf, icon, keptOf, newSigns, openUrl, openWorktree, ownerOf, press, setAside, signsOf, spaceOf, worktrees } from "./data.js";

export class Stuck {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    if (!checking()) this.handle.focus();
  }
  close() { closeOverlay(props().overlay); }

  open(w) {
    this.close();
    const space = spaceOf(w);
    if (space) run("space.select", { id: space.id }); else openWorktree(w);
  }

  /** One reason. It opens the page that says so, if there is one. */
  sign(w, s, t) {
    const line = h_flex().id(`sign-${w.path}-${s.id}`).min_w(0).gap(6).items_center().text_size(11.5).text_color(t.muted).child(div().flex_none().w(4).h(4).rounded(2).bg(INK.hold)).child(div().min_w(0).truncate().child(s.text));
    return s.url ? press(line.hover(x => x.text_color(t.foreground)).tooltip("Open it in the browser").child(icon("mods/canopy/external.svg", 10, t.dim)), (_e, cx) => { cx.stop_propagation(); openUrl(cx, s.url); }) : line;
  }
  /** A button on a row, which doesn't open the row's worktree. */
  act(id, words, tip, t, fn) { return button(id, words, t.raised, t.foreground, t.input, (_e, cx) => { cx.stop_propagation(); fn(); }).h(26).px(10).text_size(11.5).tooltip(tip); }

  row(w, t) {
    const aside = asideOf(w), kept = keptOf(w), found = aside || kept ? signsOf(w) : newSigns(w), color = colorOf(w), owner = ownerOf(w);
    return press(h_flex().id(`stuck-${w.path}`).mx(14).px(12).py(10).gap(12).items_start().rounded(10).border_2().border_color(color).bg(color + TINT.wash).hover(s => s.bg(color + TINT.soft)).tooltip("Go to this worktree"), () => this.open(w))
      .child(h_flex().flex_none().h(18).items_center().child(div().w(9).h(9).rounded(5).bg(color)))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(h_flex().h(18).gap(8).items_center().child(div().min_w(0).truncate().text_size(13).font_semibold().child(w.branch ?? "detached HEAD"))
          .when(Boolean(owner), el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(String(owner))))
          .when(aside && calls(w), el => el.child(chip("Waits for your answer", t.blocked, t))))
        .children(found.length ? found.map(s => this.sign(w, s, t)) : [div().text_size(11.5).text_color(t.dim).child("Nothing is in the way")]))
      .children(aside ? [this.act(`back-${w.path}`, "Return to header", "Its card shows in the header again", t, () => setAside(w, false))]
        : [...(kept ? [] : [this.act(`keep-${w.path}`, "Keep", "Leave it in the header, until something else holds it up", t, () => setAside(w, false))]), this.act(`aside-${w.path}`, "Put on hold", "Takes its card out of the header. The worktree stays as it is.", t, () => setAside(w, true))]);
  }
  part(title, about, some, t) {
    return v_flex().flex_none().py(10).gap(8)
      .child(v_flex().px(18).gap(1).child(h_flex().gap(8).text_size(12).child(div().font_semibold().child(title)).child(div().text_color(t.dim).child(String(some.length)))).child(div().text_size(11.5).text_color(t.dim).child(about)))
      .children(some.map(w => this.row(w, t)));
  }

  render() {
    const t = theme(), all = worktrees(), aside = all.filter(asideOf), stuck = all.filter(w => newSigns(w).length), kept = all.filter(keptOf);
    return v_flex().id("canopy-stuck").track_focus(this.handle).size_full().p(16).justify_center().text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") this.close(); cx.stop_propagation(); })
      .child(v_flex().w_full().max_h_full().overflow_hidden().rounded(12).border_2().border_color(INK.hold).bg(t.popover).shadow_lg()
        .child(h_flex().flex_none().h(48).pl(16).pr(10).gap(10).items_center().bg(INK.hold + TINT.wash).border_b(1).border_color(INK.hold + TINT.strong)
          .child(icon("mods/canopy/hand.svg", 16, INK.hold)).child(div().flex_none().text_size(14).font_semibold().child("Worktrees on hold")).child(div().flex_1())
          .child(closeX("stuck-close", 26, "Close", t, () => this.close())))
        .child(v_flex().id("stuck-list").min_h(0).flex_shrink_1().overflow_y_scroll().py(4)
          .when(stuck.length > 0, el => el.child(this.part("Seem stuck", "Still in the header. You decide whether they stay there.", stuck, t)))
          .when(aside.length > 0, el => el.child(this.part("On hold", "Out of the header. Comments and questions still reach you.", aside, t)))
          .when(kept.length > 0, el => el.child(this.part("Kept in the header", "Something still holds these up. You can put them on hold after all.", kept, t)))
          .when(!stuck.length && !aside.length && !kept.length, el => el.child(div().px(18).py(12).text_color(t.dim).child("Nothing is stuck, and nothing is on hold")))));
  }
}
