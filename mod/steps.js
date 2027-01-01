// The timeline: what a job has done, what it does now, and what is still to come. Which steps those are is in timeline.js.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { TINT } from "./colors.js";
import { agentName, icon, moves } from "./data.js";
import { ICON, SPACE, TEXT, circle } from "./sizes.js";
import { timeline } from "./timeline.js";

const ROW = 42,
  DOT = 22,
  LINE = ROW - DOT;
/** A job's steps from top to bottom. The line between them grows down as they are done. */
export function steps(job, t) {
  const all = timeline(job, agentName());
  return v_flex()
    .flex_none()
    .children(
      all.map(({ name, about, state, took }, n) => {
        const done = state === "done",
          now = state === "now",
          color = done ? t.positive : now ? t.accent : t.input;
        return h_flex()
          .h(n < all.length - 1 ? ROW : DOT + 10)
          .gap(SPACE.wide)
          .items_start()
          .child(
            v_flex()
              .flex_none()
              .w(DOT)
              .items_center()
              .child(
                h_flex()
                  .w(DOT)
                  .h(DOT)
                  .items_center()
                  .justify_center()
                  .rounded(circle(DOT))
                  .border_1()
                  .border_color(color)
                  .bg(done ? t.positive : now ? t.accent + TINT.soft : t.background)
                  .text_size(TEXT.note)
                  .text_color(t.dim)
                  .child(done ? icon("check", ICON.small, t.chrome) : now ? icon("spinner", ICON.small, t.accent).spin(900) : String(n + 1)),
              )
              .when(n < all.length - 1, el =>
                el.child(
                  div()
                    .relative()
                    .w(2)
                    .h(LINE)
                    .bg(t.input)
                    .child(
                      div()
                        .id(`step-line-${n}`)
                        .absolute()
                        .top(0)
                        .left(0)
                        .w(2)
                        .h(done ? LINE : now ? LINE / 2 : 0)
                        .bg(color)
                        .when(moves(), el => el.transition("height", { duration: 400, easing: "ease-out" })),
                    ),
                ),
              ),
          )
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .child(
                h_flex()
                  .h(DOT)
                  .gap(SPACE.normal)
                  .items_center()
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .truncate()
                      .text_size(now ? TEXT.title : TEXT.control)
                      .when(now, el => el.font_semibold())
                      .text_color(now ? t.foreground : done ? t.muted : t.dim)
                      .child(now ? `${name}…` : name),
                  )
                  .when(took > 0, el => el.child(div().flex_none().text_size(TEXT.note).text_color(t.dim).child(`${took} s`))),
              )
              .when(now && Boolean(about), el => el.child(div().truncate().text_size(TEXT.small).line_height("15px").text_color(t.dim).child(about))),
          );
      }),
    );
}
