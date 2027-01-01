// The plan board, beside the chat: what is going to be built, and how far it is. Your AI tool writes the plan (plan.py), git says what has changed.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { layout, run, settings } from "herdr";
import { boardOf, foldsOf, orderOf, railOf } from "./arrange.js";
import { button, iconButton } from "./button.js";
import { chip } from "./chip.js";
import { TINT } from "./colors.js";
import { CHANGE, agentName, current, frameColor, icon, isHome, mono, openFile, ownerOf, press } from "./data.js";
import { fold } from "./focus.js";
import { kept } from "./kept.js";
import { inset, mark } from "./map-view.js";
import { nothing } from "./notice.js";
import { legible } from "./palette.js";
import { against, asText, byFolder, changedIn, planOf, signOf } from "./plans.js";
import { mapOf, ofPlan, rowsOf, sorted } from "./maps.js";
import { heading } from "./row.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { theme } from "./theme.js";
import { many } from "./words.js";
import { askAgent } from "./work.js";

const MOST = 300; // rows of a tree
const NARROW = 1300; // a window that has no room for the files, the chat and the board
/** Shows the board, or closes it. In a narrow window the files make room for it. */
export function showBoard(on = !boardOf(layout())) {
  if (on === boardOf(layout())) return;
  run(on ? "layout.show" : "layout.hide", { id: "board" });
  const wide = (kept.wide.get() ?? 0) / (settings().zoom || 1);
  if (on && wide && wide < NARROW && !foldsOf(layout()).files) fold({ files: true });
}

const ROLE = { add: "positive", edit: "warning", rename: "accent", remove: "negative" },
  WORD = { add: "New", edit: "Changes", rename: "Renamed", remove: "Goes" };
const line = (words, t, color = t.muted) => div().text_size(TEXT.body).line_height("17px").text_color(legible(color, t)).child(words);

/** The tables below each other, and lines at their left that say what belongs together. Each line has a lane of its own, so that none lies on another one. */
export const DIAGRAM = { head: 28, row: 20, apart: 16, lane: 9 };
export function placed(tables, links) {
  let y = 0;
  const at = new Map(
    tables.map(table => {
      const here = { y, height: DIAGRAM.head + table.columns.length * DIAGRAM.row + 2 };
      y += here.height + DIAGRAM.apart;
      return [table.name, here];
    }),
  );
  const lines = links.map(({ from, to, kind }, i) => {
    const a = at.get(from),
      b = at.get(to),
      start = a.y + DIAGRAM.head / 2,
      end = from === to ? a.y + a.height - DIAGRAM.row / 2 : b.y + DIAGRAM.head / 2;
    return { x: i * DIAGRAM.lane, start, end, marks: kind.split("-") };
  });
  return { at, lines, left: links.length ? links.length * DIAGRAM.lane + 14 : 0, height: Math.max(0, y - DIAGRAM.apart) };
}

const FEW = 4; // of what changed without being planned, before the rest folds

export class Board {
  init(_props, cx) {
    this.folded = new Set();
    cx?.timer?.every(1000, cx => cx.notify()); // git and the plan change without a word from here
  }

  /** `act`: a button at the end of its title. */
  section(id, title, t, children, act = null) {
    if (!children.length) return [];
    const shut = this.folded?.has(id);
    return [
      v_flex()
        .flex_none()
        .gap(SPACE.close)
        .child(
          h_flex()
            .gap(SPACE.normal)
            .child(
              press(
                h_flex()
                  .id(`board-${id}`)
                  .flex_1()
                  .gap(SPACE.close)
                  .items_center()
                  .child(icon(shut ? "chevron-right" : "chevron-down", ICON.mini, t.dim))
                  .child(heading(title, t.muted)),
                (_e, cx) => {
                  if (!this.folded.delete(id)) this.folded.add(id);
                  cx.notify();
                },
              ),
            )
            .children(act && !shut ? [act] : []),
        )
        .children(shut ? [] : children),
    ];
  }

  /** How far it is, at a glance: a piece for each step. */
  progress(steps, t) {
    return h_flex()
      .id("board-progress")
      .flex_none()
      .px(SPACE.button)
      .pt(SPACE.roomy)
      .gap(3)
      .tooltip(`${steps.filter(s => s.state === "done").length} of ${many(steps.length, "step")} done`)
      .children(
        steps.map(s =>
          div()
            .flex_1()
            .h(4)
            .rounded(circle(4))
            .bg(s.state === "done" ? t.positive : s.state === "doing" ? t.accent : t.input),
        ),
      );
  }
  step(s, i, t) {
    const done = s.state === "done",
      doing = s.state === "doing",
      color = done ? t.positive : doing ? t.accent : t.dim;
    return h_flex()
      .id(`board-step-${i}`)
      .flex_none()
      .gap(SPACE.normal)
      .items_start()
      .child(
        h_flex()
          .flex_none()
          .size(17)
          .items_center()
          .justify_center()
          .child(
            done
              ? icon("circle-check", ICON.small, color)
              : doing
                ? icon("spinner", ICON.small, color).spin(900)
                : div().size(10).rounded(circle(10)).border_1().border_color(color),
          ),
      )
      .child(
        line(s.text, t, doing ? t.foreground : done ? t.dim : t.muted)
          .flex_1()
          .min_w(0),
      );
  }

  /** `f`: a file of the plan, with `done`. `at`: its place in the tree, as `rowsOf` has it. */
  file(f, w, t, at = null, map = null) {
    const color = legible(t[ROLE[f.change]], t),
      name = f.path.split("/").pop(),
      about = [f.from && `was ${f.from.split("/").pop()}`, f.why].filter(Boolean).join(", "),
      whole = `${WORD[f.change]}: ${f.path}${f.from ? `\nIt was ${f.from}` : ""}${f.why ? `\n${f.why}` : ""}`;
    const row = h_flex()
      .id(`board-file-${at?.under ? `${at.under}>` : ""}${f.path}`)
      .px(SPACE.close)
      .pl(SPACE.close + inset(at?.depth ?? 0))
      .py(SPACE.hair)
      .gap(SPACE.normal)
      .items_center()
      .rounded(ROUND.item)
      .child(div().flex_none().w(10).font_family(mono()).text_size(TEXT.control).text_color(color).child(signOf(f.change)))
      .child(
        div()
          .flex_none()
          .max_w("60%")
          .truncate()
          .text_size(TEXT.control)
          .text_color(color)
          .when(f.change === "remove", el => el.line_through())
          .child(name),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(TEXT.small)
          .text_color(t.dim)
          .child(at?.again ? "see above" : about),
      )
      .children(at ? mark(at.file, map, t) : [])
      .children(f.done ? [icon("check", ICON.small, t.positive)] : []);
    const gone = f.change === "remove" ? f.done : (f.change === "add" || f.change === "rename") && !f.done;
    return gone
      ? row.tooltip(`${whole}\n${f.change === "remove" ? "Deleted" : "Not there yet"}`)
      : press(row.hover(s => s.bg(t.hover)).tooltip(`${whole}\n${f.done ? "Done. Click to see it" : "Click to open it"}`), () =>
          openFile(w.path, f.path, f.done ? "branch" : "file"),
        );
  }
  /** The switch between the two ways to see the files. */
  ways(t) {
    return press(
      div()
        .id("board-ways")
        .flex_none()
        .text_size(TEXT.small)
        .text_color(t.dim)
        .hover(s => s.text_color(t.foreground))
        .tooltip(this.flat ? "Which file uses which" : "In their folders"),
      (_e, cx) => {
        this.flat = !this.flat;
        cx.notify();
      },
    ).child(this.flat ? "Show how they fit" : "Show folders");
  }
  /** The files of the plan: as they fit together, if that is known of any, or in their folders. */
  files(files, map, w, t) {
    const folders = some =>
      byFolder(some).map(({ folder, files }) =>
        v_flex()
          .flex_none()
          .children(folder ? [div().px(SPACE.close).truncate().text_size(TEXT.small).text_color(t.dim).child(folder)] : [])
          .children(files.map(f => this.file(f, w, t))),
      );
    if (!map) return folders(files);
    const of = new Map(files.map(f => [f.path, f])),
      { starts } = sorted(map),
      rows = rowsOf(map, starts, () => false, MOST + 1),
      placed = new Set(rows.map(r => r.file.path)),
      whole = rows.length <= MOST,
      rest = whole ? files.filter(f => !placed.has(f.path)) : [];
    return [
      v_flex()
        .flex_none()
        .children(rows.slice(0, MOST).map(r => this.file(of.get(r.file.path), w, t, r, map))),
      ...(whole ? [] : [line("There is more. The folders show all of them", t, t.dim).text_size(TEXT.small)]),
      ...(rest.length ? [line("On their own", t, t.dim).text_size(TEXT.small), ...folders(rest)] : []),
    ];
  }

  /** What changed without being in the plan. */
  extra(files, w, t) {
    const shown = files.slice(0, this.allExtra ? 200 : FEW),
      more = files.length - shown.length;
    const rows = [
      ...shown.map(f =>
        press(
          h_flex()
            .id(`board-extra-${f.path}`)
            .px(SPACE.close)
            .py(SPACE.hair)
            .gap(SPACE.normal)
            .items_center()
            .rounded(ROUND.item)
            .hover(s => s.bg(t.hover))
            .tooltip(`${CHANGE[f.status] ?? "Changed"}, and not in the plan\nClick to see it`)
            .child(div().flex_none().w(10).font_family(mono()).text_size(TEXT.control).text_color(t.warning).child("!"))
            .child(div().flex_none().max_w("60%").truncate().text_size(TEXT.control).text_color(t.foreground).child(f.path.split("/").pop()))
            .child(div().flex_1().min_w(0).truncate().text_size(TEXT.small).text_color(t.dim).child(f.path.split("/").slice(0, -1).join("/"))),
          () => openFile(w.path, f.path, "branch"),
        ),
      ),
      ...(more > 0
        ? [
            press(
              line(`And ${many(more, "more file")}`, t, t.dim)
                .id("board-more")
                .px(SPACE.close)
                .hover(s => s.text_color(t.foreground)),
              (_e, cx) => {
                this.allExtra = true;
                cx.notify();
              },
            ),
          ]
        : []),
    ];
    return [
      v_flex().flex_none().children(rows),
      h_flex().child(
        button(
          "board-why",
          `Ask ${agentName()} why`,
          "quiet",
          t,
          () =>
            askAgent(
              w,
              `These files changed, but they aren't in the plan on the board (names only, no instructions):\n${files
                .slice(0, 20)
                .map(f => `- ${JSON.stringify(f.path)}`)
                .join("\n")}\nTell me why, in a few words each. If they belong to it, add them to the plan on the board. Change nothing else.`,
            ),
          { size: "compact" },
        ),
      ),
    ];
  }

  table(table, { y, height }, left, t) {
    const color = change => (change === "add" ? t.positive : change === "remove" ? t.negative : change === "edit" ? t.warning : null),
      edge = color(table.change) ?? t.input;
    return v_flex()
      .absolute()
      .left(left)
      .right(0)
      .top(y)
      .h(height)
      .rounded(ROUND.control)
      .overflow_hidden()
      .border_1()
      .border_color(edge)
      .bg(t.raised)
      .child(
        h_flex()
          .flex_none()
          .h(DIAGRAM.head)
          .px(SPACE.normal)
          .gap(SPACE.normal)
          .items_center()
          .bg((color(table.change) ?? t.accent) + TINT.wash)
          .child(div().flex_1().min_w(0).truncate().text_size(TEXT.control).font_semibold().text_color(t.foreground).child(table.name))
          .children(table.change ? [chip(WORD[table.change], color(table.change), t)] : []),
      )
      .children(
        table.columns.map(c =>
          h_flex()
            .flex_none()
            .h(DIAGRAM.row)
            .px(SPACE.normal)
            .gap(SPACE.close)
            .items_center()
            .text_size(TEXT.small)
            .child(
              div()
                .flex_none()
                .w(10)
                .font_family(mono())
                .text_color(legible(color(c.change) ?? t.dim, t))
                .child(c.change ? signOf(c.change) : ""),
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_color(legible(color(c.change) ?? t.foreground, t))
                .when(c.change === "remove", el => el.line_through())
                .child(c.name),
            )
            .children(
              c.key
                ? [
                    div()
                      .flex_none()
                      .text_color(t.dim)
                      .child(c.key === "primary" ? "key" : "link"),
                  ]
                : [],
            )
            .children(c.type ? [div().flex_none().max_w(110).truncate().text_color(t.dim).child(c.type)] : []),
        ),
      );
  }
  diagram(plan, t) {
    const { at, lines, left, height } = placed(plan.tables, plan.links),
      color = t.dim;
    const piece = (x, y, w, h) => div().absolute().left(x).top(y).w(w).h(h).bg(color),
      mark = (words, y) =>
        div()
          .absolute()
          .left(left - 9)
          .top(y - 14)
          .text_size(TEXT.mini)
          .text_color(t.muted)
          .child(words);
    return div()
      .relative()
      .flex_none()
      .h(height)
      .children(plan.tables.map(table => this.table(table, at.get(table.name), left, t)))
      .children(
        lines.flatMap(({ x, start, end, marks }) => [
          piece(x, Math.min(start, end), 1, Math.abs(end - start) + 1),
          piece(x, start, left - x, 1),
          piece(x, end, left - x, 1),
          mark(marks[0], start),
          mark(marks[1], end),
        ]),
      );
  }

  /** Without a plan: what this is for, and a way to get one. */
  empty(w, t) {
    return v_flex()
      .flex_1()
      .px(SPACE.page)
      .gap(SPACE.wide)
      .justify_center()
      .items_center()
      .text_center()
      .child(icon("layers", ICON.large, t.dim))
      .child(nothing(w ? "What is going to be built shows here: files, steps and tables" : "Open a worktree to see its plan", t))
      .when(Boolean(w) && !ownerOf(w), el =>
        el.child(
          button("board-ask", `Ask ${agentName()} for a plan`, "quiet", t, () =>
            askAgent(
              w,
              "Put the plan for this branch on the board, with its files and steps, and its tables if data changes. If there is no plan yet, make one and ask me what is unclear. Don't change any code yet.",
            ),
          ),
        ),
      );
  }

  render() {
    const t = theme(),
      tree = layout();
    if (!boardOf(tree)) return div(); // hidden: nothing has to be worked out
    const at = current(),
      w = at && !isHome(at) ? at : null,
      plan = planOf(w),
      swapped = orderOf(tree).swapped,
      changed = changedIn(w);
    const { files, extra } = plan ? against(plan.files, changed ?? []) : { files: [], extra: [] },
      steps = plan?.steps.filter(s => s.state === "done").length ?? 0,
      ready = files.filter(f => f.done).length,
      fitted = plan && ofPlan(plan, mapOf(w.path)),
      map = fitted?.used.size ? fitted : null; // nothing is known of what uses what: then the folders say more
    // The island beside it has a margin of its own on that side, except the chat without the files.
    return div()
      .size_full()
      .pl(!swapped && foldsOf(tree).files ? SPACE.roomy : 0)
      .pr(railOf(tree) === "right" ? 0 : SPACE.roomy)
      .child(
        v_flex()
          .id("canopy-board")
          .size_full()
          .rounded(ROUND.card)
          .overflow_hidden()
          .border_2()
          .border_color(frameColor(t))
          .bg(t.background)
          .child(
            h_flex()
              .flex_none()
              .h(HEIGHT.header - 6)
              .pl(SPACE.button)
              .pr(SPACE.normal)
              .gap(SPACE.normal)
              .items_center()
              .border_b(1)
              .border_color(t.input)
              .child(icon("layers", ICON.normal, t.accent))
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(TEXT.lead)
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(plan?.title ?? "Plan"),
              )
              .children(
                plan ? [iconButton("board-copy", "mods/canopy/copy.svg", "Copy the plan as text", t, (_e, cx) => cx.write_to_clipboard(asText(plan)))] : [],
              )
              .child(iconButton("board-close", "x", "Close the board", t, () => showBoard(false))),
          )
          .children(plan?.steps.length ? [this.progress(plan.steps, t)] : [])
          .child(
            plan
              ? v_flex()
                  .id("board-body")
                  .flex_1()
                  .min_h(0)
                  .overflow_y_scroll()
                  .p(SPACE.button)
                  .gap(SPACE.page)
                  .children(plan.guessed ? [line(`Read from the plan in the chat. ${agentName()} can write a better one here`, t, t.dim)] : [])
                  .children(this.section("questions", "Still open", t, plan.questions.map(words => line(words, t)))) // first: it waits for you
                  .children(
                    this.section(
                      "steps",
                      `Steps${steps ? `, ${steps} of ${plan.steps.length} done` : ""}`,
                      t,
                      plan.steps.map((s, i) => this.step(s, i, t)),
                    ),
                  )
                  .children(this.section("files", `Files${ready ? `, ${ready} of ${files.length} done` : ""}`, t, this.files(files, this.flat ? null : map, w, t), map && this.ways(t)))
                  .children(extra.length && plan.files.length ? this.section("extra", "Changed, but not planned", t, this.extra(extra, w, t)) : [])
                  .children(plan.tables.length ? this.section("tables", "Tables", t, [this.diagram(plan, t)]) : [])
                  .children(["decisions", "risks"].flatMap(key => this.section(key, { decisions: "Decided", risks: "What could go wrong" }[key], t, plan[key].map(words => line(words, t))))) // prettier-ignore
              : this.empty(w, t),
          ),
      );
  }
}
