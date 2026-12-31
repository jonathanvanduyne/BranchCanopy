// Which repository a new worktree is for, in + New Worktree: a row to choose from, or a list when there are more than fit beside each other.
import { div } from "gpui-kit";
import { Popover, h_flex, v_flex } from "gpui-base";
import { icon, press } from "./data.js";
import { labeled } from "./field.js";
import { kept } from "./kept.js";
import { HEIGHT, ROUND, SPACE, TEXT } from "./sizes.js";

const BESIDE = 4,
  WIDTH = 504;

export class Into {
  constructor() {
    this.open = false;
  }
  /** `chosen`: its folder, `pick(path, cx)`: takes another one. Null with only one repository. */
  view(chosen, pick, t) {
    const all = kept.local.get()?.repos ?? [];
    if (all.length < 2) return null;
    return labeled("In", all.length > BESIDE ? this.list(all, chosen, pick, t) : this.row(all, chosen, pick, t), t).flex_none();
  }
  row(all, chosen, pick, t) {
    return h_flex()
      .h(HEIGHT.field)
      .p(SPACE.hair)
      .gap(SPACE.hair)
      .rounded(ROUND.control)
      .bg(t.background)
      .border_1()
      .border_color(t.input)
      .children(
        all.map(r => {
          const on = r.path === chosen;
          return press(
            h_flex()
              .id(`repo-${r.path}`)
              .flex_1()
              .min_w(0)
              .h_full()
              .px(SPACE.normal)
              .items_center()
              .justify_center()
              .rounded(ROUND.item)
              .bg(on ? t.selected : t.background)
              .when(!on, el => el.hover(s => s.bg(t.hover)))
              .tooltip(r.path),
            (_e, cx) => pick(r.path, cx),
          ).child(
            div()
              .min_w(0)
              .truncate()
              .text_size(TEXT.control)
              .text_color(on ? t.foreground : t.muted)
              .child(r.name),
          );
        }),
      );
  }
  list(all, chosen, pick, t) {
    return Popover.new("new-into")
      .anchor("bottom_left")
      .open(this.open)
      .on_open_change((open, cx) => {
        this.open = open;
        cx.notify();
      })
      .trigger(
        h_flex()
          .id("new-into-open")
          .w_full()
          .h(HEIGHT.field)
          .px(SPACE.roomy)
          .gap(SPACE.normal)
          .items_center()
          .rounded(ROUND.control)
          .bg(t.background)
          .border_1()
          .border_color(this.open ? t.accent : t.outline)
          .text_size(TEXT.control)
          .cursor_pointer()
          .hover(s => s.border_color(t.dim))
          .child(icon("folder", 13, t.accent))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_color(t.foreground)
              .child(all.find(r => r.path === chosen)?.name ?? "Choose a repository"),
          )
          .child(icon("chevron-down", 12, t.dim)),
      )
      .content(
        v_flex()
          .id("new-into-list")
          .w(WIDTH)
          .max_h(240)
          .overflow_y_scroll()
          .p(SPACE.close)
          .gap(1)
          .rounded(ROUND.control)
          .bg(t.popover)
          .border_1()
          .border_color(t.border)
          .shadow_lg()
          .children(
            all.map(r =>
              press(
                h_flex()
                  .id(`repo-${r.path}`)
                  .flex_none()
                  .h(HEIGHT.compact)
                  .px(SPACE.normal)
                  .gap(SPACE.normal)
                  .items_center()
                  .rounded(ROUND.item)
                  .hover(s => s.bg(t.hover)),
                (_e, cx) => {
                  this.open = false;
                  pick(r.path, cx);
                },
              )
                .child(div().flex_1().min_w(0).truncate().text_size(TEXT.control).text_color(t.foreground).child(r.name))
                .when(r.path === chosen, el => el.child(icon("check", 13, t.accent))),
            ),
          ),
      );
  }
}
