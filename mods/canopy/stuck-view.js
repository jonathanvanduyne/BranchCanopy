// The dialog behind "On hold" in the header: the worktrees you put there, from the menu on their card. That only takes the card
// out of the header. What may hold them up is told with it: see stuck.js.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props, run } from "herdr";
import { button } from "./button.js";
import { chip, dot } from "./chip.js";
import { INK, TINT } from "./colors.js";
import { asideOf, calls, colorOf, icon, openUrl, openWorktree, ownerOf, press, setAside, signsOf, spaceOf, worktrees } from "./data.js";
import { backdrop, sheet } from "./dialog.js";
import { ROUND, SPACE, TEXT } from "./sizes.js";
import { theme } from "./theme.js";

export class Stuck {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    if (!checking()) this.handle.focus();
  }
  close() {
    closeOverlay(props().overlay);
  }

  open(w) {
    this.close();
    const space = spaceOf(w);
    if (space) run("space.select", { id: space.id });
    else openWorktree(w);
  }

  /** One reason. It opens the page that says so, if there is one. */
  sign(w, s, t) {
    const line = h_flex()
      .id(`sign-${w.path}-${s.id}`)
      .min_w(0)
      .gap(6)
      .items_center()
      .text_size(TEXT.small)
      .text_color(t.muted)
      .child(dot(INK.holdLine, 4))
      .child(div().min_w(0).truncate().child(s.text));
    return s.url
      ? press(
          line
            .hover(x => x.text_color(t.foreground))
            .tooltip("Open it in the browser")
            .child(icon("mods/canopy/external.svg", 10, t.dim)),
          (_e, cx) => {
            cx.stop_propagation();
            openUrl(cx, s.url);
          },
        )
      : line;
  }
  /** A button on a row, which doesn't open the row's worktree. */
  act(id, words, tip, t, fn) {
    return button(
      id,
      words,
      "quiet",
      t,
      (_e, cx) => {
        cx.stop_propagation();
        fn();
      },
      { size: "compact", tip },
    );
  }

  row(w, t) {
    const found = signsOf(w),
      color = colorOf(w),
      owner = ownerOf(w);
    return press(
      h_flex()
        .id(`stuck-${w.path}`)
        .mx(14)
        .px(12)
        .py(10)
        .gap(12)
        .items_start()
        .rounded(ROUND.card)
        .border_2()
        .border_color(color)
        .bg(color + TINT.wash)
        .hover(s => s.bg(color + TINT.soft))
        .tooltip("Go to this worktree"),
      () => this.open(w),
    )
      .child(h_flex().flex_none().h(18).items_center().child(dot(color)))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(4)
          .child(
            h_flex()
              .h(18)
              .gap(8)
              .items_center()
              .child(
                div()
                  .min_w(0)
                  .truncate()
                  .text_size(TEXT.lead)
                  .font_semibold()
                  .child(w.branch ?? "detached HEAD"),
              )
              .when(Boolean(owner), el => el.child(div().flex_none().text_size(TEXT.small).text_color(t.dim).child(String(owner))))
              .when(calls(w), el => el.child(chip("Waits for your answer", t.negative, t))),
          )
          .children(found.map(s => this.sign(w, s, t))),
      )
      .child(this.act(`back-${w.path}`, "Return to header", "Its card shows in the header again", t, () => setAside(w, false)));
  }

  render() {
    const t = theme(),
      aside = worktrees().filter(asideOf);
    return backdrop(this, "canopy-stuck", t).child(
      sheet(
        this,
        {
          id: "stuck",
          mark: "mods/canopy/hand.svg",
          title: "Worktrees on hold",
          count: aside.length,
          color: INK.hold,
          fill: INK.holdFill,
          line: INK.holdLine,
          edge: INK.holdLine,
          flush: true,
          rows: v_flex()
            .pt(SPACE.wide)
            .pb(SPACE.button)
            .gap(SPACE.normal)
            .child(
              div()
                .px(18)
                .pb(SPACE.hair)
                .text_size(TEXT.body)
                .text_color(t.dim)
                .child(
                  aside.length
                    ? "Their cards are out of the header. Comments and questions still reach you."
                    : "Nothing is on hold. The dots on a card put it here.",
                ),
            )
            .children(aside.map(w => this.row(w, t))),
        },
        t,
      ),
    );
  }
}
