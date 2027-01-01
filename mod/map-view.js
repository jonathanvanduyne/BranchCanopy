// The map of a branch in Source Control: the switch between the ways to see its files, the tree of what uses what, the reading order, and what is to know about
// the open file. What fits where is in maps.js.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { chip } from "./chip.js";
import { TINT } from "./colors.js";
import { CHANGE, MARK, current, icon, openFile, press, rowOf } from "./data.js";
import { kept } from "./kept.js";
import { looking, wrong } from "./notice.js";
import { legible } from "./palette.js";
import { planOf } from "./plans.js";
import { isMissed, isShared, mapOf, rowsOf, showView, viewNow, workedOut } from "./maps.js";
import { HEIGHT, ROUND, SPACE, TEXT } from "./sizes.js";
import { many } from "./words.js";

const LARGE = 60 /* rows: then only the first two levels are open at first */,
  SHOWN = 300,
  DEEP = 7; /* levels that are set in: the names would have no room beyond */
const VIEWS = [
  ["files", "Files", "What changed, file by file"],
  ["fits", "Fits together", "Which file uses which, from where it starts down to the smallest piece"],
  ["order", "Reading order", "The smallest pieces first, then what is built with them"],
];
const nameOf = path => path.slice(path.lastIndexOf("/") + 1),
  folderOf = path => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** The switch above the list. */
export function viewSwitch(t) {
  const now = viewNow();
  return h_flex()
    .flex_none()
    .mx(SPACE.wide)
    .my(SPACE.close)
    .p(SPACE.hair)
    .gap(SPACE.hair)
    .rounded(ROUND.control)
    .bg(t.chrome)
    .children(
      VIEWS.map(([id, words, tip]) =>
        press(
          h_flex()
            .id(`view-${id}`)
            .flex_1()
            .h(HEIGHT.small)
            .justify_center()
            .items_center()
            .rounded(ROUND.item)
            .text_size(TEXT.small)
            .text_color(id === now ? t.foreground : t.muted)
            .when(id === now, el => el.bg(t.selected).font_medium())
            .hover(s => s.text_color(t.foreground))
            .tooltip(tip),
          () => showView(id),
        ).child(words),
      ),
    );
}

const heading = (words, n, t) =>
  h_flex().flex_none().h(HEIGHT.small).px(SPACE.wide).gap(SPACE.close).items_center().text_size(TEXT.small).text_color(t.dim).child(words).child(String(n));

/** What a file's row says at its end: that it is missed, or in how many files outside of the branch its change shows too. Only the first is a chip: half of a large
 * branch can be the second, and then nothing stands out. */
export const mark = (f, map, t) =>
  isMissed(f, map)
    ? [chip("still used", t.negative, t)]
    : isShared(f, map)
      ? [div().flex_none().text_size(TEXT.small).text_color(legible(t.warning, t)).child(`also in ${f.others}`)]
      : [];

/** Opens what a file changed, or the file itself when it didn't. */
export function openIn(root, f) {
  const committed = (kept.git.get()?.all ?? []).some(x => x.path === f.path);
  openFile(root, f.path, f.between || !f.status ? "file" : committed ? "branch" : "diff");
}
const tipOf = (f, map) => {
  const by = [...(map.used.get(f.path) ?? []), ...(f.some ?? [])],
    n = (map.used.get(f.path)?.length ?? 0) + (f.others ?? 0);
  return [
    f.path,
    f.between ? "It didn't change. It is here because it leads from one file that did to another" : CHANGE[f.status],
    n ? `Used by ${by.slice(0, 3).map(nameOf).join(", ")}${n > 3 ? ` and ${n - 3} more` : ""}` : null,
    isShared(f, map) ? `${many(f.others, "file")} outside of this branch ${f.others === 1 ? "uses" : "use"} it too` : null,
  ]
    .filter(Boolean)
    .join("\n");
};

/** One row of the tree, or of the reading order with its `n`. */
function row(self, r, map, root, shown, t, { n = null, folder = false } = {}) {
  const f = r.file,
    color = f.between ? t.dim : t[MARK[f.status]],
    id = `map/${f.path}`,
    deep = Math.min(r.depth ?? 0, DEEP),
    shut = r.kids > 0 && self.shutIn(id, r.depth);
  return press(
    h_flex()
      .id(`map-${n ?? ""}-${r.depth ?? 0}-${f.path}${r.again ? "-again" : ""}`)
      .relative()
      .flex_none()
      .w_full()
      .h(rowOf(25))
      .pl(SPACE.normal + deep * 14)
      .pr(SPACE.normal)
      .gap(5)
      .items_center()
      .text_size(TEXT.control)
      .bg(shown === f.path ? t.selected : t.background)
      .hover(s => s.bg(t.hover))
      .tooltip(r.again ? `${tipOf(f, map)}\nWhat it uses is shown further up` : tipOf(f, map)),
    () => openIn(root, f),
  )
    .children(
      Array.from({ length: deep }, (_, i) =>
        div()
          .absolute()
          .top(0)
          .left(SPACE.normal + 6 + i * 14)
          .w(1)
          .h(rowOf(25))
          .bg(t.input),
      ),
    )
    .child(
      n !== null
        ? div().flex_none().w(20).text_size(TEXT.small).text_color(t.dim).child(String(n))
        : r.kids > 0
          ? press(h_flex().id(`map-fold-${f.path}`).flex_none().w(12).h(18).items_center().justify_center(), (_e, cx) => {
              cx.stop_propagation();
              self.fold(id, r.depth);
              cx.notify();
            }).child(icon(shut ? "chevron-right" : "chevron-down", 10, t.dim))
          : div().flex_none().w(12),
    )
    .child(
      div()
        .flex_shrink_1()
        .min_w(0)
        .truncate()
        .text_color(color)
        .when(f.status === "D", el => el.line_through())
        .child(nameOf(f.path)),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(TEXT.small)
        .text_color(t.dim)
        .child(folder ? folderOf(f.path) : r.again ? "see above" : shut ? `${r.kids} inside` : ""),
    )
    .children(mark(f, map, t))
    .children(f.between ? [] : [h_flex().flex_none().w(12).justify_center().text_size(TEXT.note).font_semibold().text_color(color).child(f.status)]);
}

/** Which parts are folded: by your click, or because there is so much. */
class Folds {
  constructor(self, large) {
    this.open = self.open;
    this.large = large;
  }
  shutIn(id, depth) {
    return this.open.has(id) !== (this.large && depth >= 1);
  }
  fold(id) {
    if (!this.open.delete(id)) this.open.add(id);
  }
}

/** What to look at closely, as a line to click: then only those files show, the one that reaches most first. */
function closely(self, { missed, shared }, t) {
  const line = (id, n, words, color) =>
    n
      ? [
          press(
            h_flex()
              .id(`map-only-${id}`)
              .flex_none()
              .mx(SPACE.normal)
              .px(SPACE.close)
              .h(HEIGHT.small)
              .gap(SPACE.close)
              .items_center()
              .rounded(ROUND.item)
              .text_size(TEXT.small)
              .text_color(legible(color, t))
              .bg(self.only === id ? t.selected : t.background)
              .hover(s => s.bg(t.hover)),
            (_e, cx) => {
              self.only = self.only === id ? null : id;
              cx.notify();
            },
          )
            .child(div().flex_1().min_w(0).truncate().child(words))
            .child(
              div()
                .flex_none()
                .text_color(t.dim)
                .child(self.only === id ? "Show all" : "Show"),
            ),
        ]
      : [];
  return [
    ...line("missed", missed.length, `${many(missed.length, "deleted file")} still used`, t.negative),
    ...line("shared", shared.length, `${many(shared.length, "change")} ${shared.length === 1 ? "reaches" : "reach"} beyond this branch`, t.warning),
  ];
}

/** The list in one of its two new ways. `self`: Source Control, `shown`: the open file. */
export function drawMap(self, root, shown, t) {
  const read = mapOf(root),
    pad = el => div().px(SPACE.wide).py(SPACE.roomy).child(el);
  if (!read) return [pad(looking("Looking how the files fit together…", t))];
  if (read.error) return [pad(wrong(read.error, t))];
  const { map, starts, tests, alone, order, rest, close, all } = workedOut(read),
    top = closely(self, close, t),
    end = read.limited
      ? [pad(div().text_size(TEXT.small).text_color(t.dim).child("This project is too large to read all of it, so something may be missing"))]
      : [];
  if (close[self.only]?.length)
    return [...top, ...close[self.only].slice(0, SHOWN).map(file => row(self, { file }, map, root, shown, t, { folder: true })), ...end];
  const some = (words, files) =>
    files.length ? [heading(words, files.length, t), ...files.slice(0, SHOWN).map(file => row(self, { file }, map, root, shown, t, { folder: true }))] : [];
  if (viewNow() === "order") {
    return [
      ...top,
      ...order.slice(0, SHOWN).map((file, i) => row(self, { file }, map, root, shown, t, { n: i + 1, folder: true })),
      ...some("Quick looks", rest),
      ...end,
    ];
  }
  const folds = new Folds(self, all > LARGE),
    rows = rowsOf(map, starts, (path, depth) => folds.shutIn(`map/${path}`, depth));
  return [
    ...top,
    ...rows.slice(0, SHOWN).map(r => row(folds, r, map, root, shown, t)),
    ...(rows.length > SHOWN
      ? [
          pad(
            div()
              .text_size(TEXT.small)
              .text_color(t.dim)
              .child(`And ${rows.length - SHOWN} more: fold what you have seen`),
          ),
        ]
      : []),
    ...some("Tests", tests),
    ...some(starts.length ? "On their own" : "None of these uses another one", alone),
    ...end,
  ];
}

/** What is to know about the open file, below the list: why it is there, who uses it, what it uses and what tests it. A click on a name goes there. */
export function aboutFile(root, shown, t) {
  const read = viewNow() !== "files" && mapOf(root);
  if (!read || !shown) return [];
  const { map } = workedOut(read),
    f = map.at.get(shown);
  if (!f) return [];
  const w = current(),
    why = w?.path === root ? planOf(w)?.files.find(x => x.path === shown)?.why : null,
    link = path => {
      const other = map.at.get(path);
      return press(
        div()
          .id(`map-to-${path}`)
          .text_color(other && !other.between ? legible(t[MARK[other.status]], t) : t.muted)
          .hover(s => s.underline())
          .tooltip(other ? tipOf(other, map) : `${path}\nIt didn't change`),
        () => openIn(root, other ?? { path }),
      ).child(nameOf(path));
    };
  const line = (words, paths, more = 0, none = null) =>
    paths.length || none
      ? [
          h_flex()
            .gap(SPACE.normal)
            .items_start()
            .child(div().flex_none().w(58).text_color(t.dim).child(words))
            .child(
              h_flex()
                .flex_1()
                .min_w(0)
                .flex_wrap()
                .gap_x(SPACE.normal)
                .children(paths.length ? paths.map(link) : [div().text_color(t.dim).child(none)])
                .children(more > 0 ? [div().text_color(t.dim).child(`and ${more} more`)] : []),
            ),
        ]
      : [];
  const users = map.used.get(shown) ?? [],
    others = (f.some ?? []).slice(0, Math.max(0, 5 - users.length)),
    uses = [...(f.uses ?? []).filter(u => map.at.has(u)), ...(f.also ?? [])],
    tests = f.tests ?? [];
  return [
    v_flex()
      .id("map-about")
      .flex_none()
      .mx(SPACE.normal)
      .mb(SPACE.normal)
      .px(SPACE.roomy)
      .py(SPACE.normal)
      .gap(SPACE.tight)
      .rounded(ROUND.control)
      .bg(t.raised)
      .text_size(TEXT.small)
      .line_height("16px")
      .child(div().truncate().text_size(TEXT.control).font_semibold().text_color(t.foreground).child(nameOf(shown)))
      .children(why ? [div().text_color(t.muted).child(why)] : [])
      .children(
        isMissed(f, map)
          ? [
              div()
                .text_color(legible(t.negative, t, t.negative + TINT.soft))
                .child(`It is deleted, but ${many(f.others + users.length, "file")} still ${f.others + users.length === 1 ? "uses" : "use"} it`),
            ]
          : isShared(f, map)
            ? [
                div()
                  .text_color(legible(t.warning, t))
                  .child(`${many(f.others, "file")} that didn't change ${f.others === 1 ? "uses" : "use"} it too`),
              ]
            : [],
      )
      .children(
        line(
          "Used by",
          [...users, ...others],
          (map.used.get(shown)?.length ?? 0) + (f.others ?? 0) - users.length - others.length,
          f.test ? null : "nothing that was found",
        ),
      )
      .children(line("Uses", uses.slice(0, 6), uses.length - 6))
      .children(line("Tested by", tests, 0, null)),
  ];
}
