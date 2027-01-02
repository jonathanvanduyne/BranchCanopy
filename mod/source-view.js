// How the Source Control tab looks, from top to bottom: the branch with its next step, the message and Commit, then what changed. What it does is in source.js.
import { isQuiet } from "./keys.js";
import { div } from "gpui-kit";
import { Popover, Textarea, h_flex, v_flex } from "gpui-base";

import { TINT } from "./colors.js";
import {
  CHANGE,
  MARK,
  agentName,
  ago,
  current,
  endedOf,
  icon,
  lookedAt,
  nothingYet,
  openPast,
  openSetup,
  ownerOf,
  prOf,
  press,
  repoOf,
  rowOf,
} from "./data.js";
import { kept } from "./kept.js";
import { aboutFile, drawMap, viewSwitch } from "./map-view.js";
import { viewNow } from "./maps.js";
import { legible } from "./palette.js";
import { treeRows } from "./parse.js";
import { isRead, readIn, readTick } from "./review.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { many } from "./words.js";
import { openPr } from "./work.js";

export const rowHigh = () => rowOf(25);
const SHOWN = 300;

/** One file fits together with nothing. */
const hasMap = d => new Set([...(d.all ?? []), ...d.files].map(f => f.path)).size > 1;

/** What the last request to the AI tool changed, as a line to click: then only that shows. */
function lately(self, r, on, t) {
  const n = many(r.files.length + (r.more ?? 0), "file");
  return press(
    h_flex()
      .id("source-lately")
      .flex_none()
      .mx(SPACE.normal)
      .my(SPACE.tight)
      .px(SPACE.close)
      .h(HEIGHT.small)
      .gap(SPACE.close)
      .items_center()
      .rounded(ROUND.item)
      .text_size(TEXT.small)
      .text_color(t.muted)
      .bg(on ? t.selected : t.background)
      .hover(s => s.bg(t.hover))
      .tooltip(r.label ? `"${r.label.length > 300 ? `${r.label.slice(0, 300)}…` : r.label}"` : `What you asked ${agentName()} for last`),
    (_e, cx) => {
      self.alone = on ? null : viewNow();
      cx.notify();
    },
  )
    .child(r.open ? icon("spinner", ICON.small, t.accent).spin(900) : icon("clock", ICON.small, t.dim))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .child(r.open ? `${agentName()} changed ${n} so far` : `Your last request changed ${n}`),
    )
    .child(
      div()
        .flex_none()
        .text_color(t.dim)
        .child(on ? "Show all" : "Show"),
    );
}

/** A file row by path: the name first, so a long folder is what gets cut. */
export function pathRow(path, t, shown, color = t.foreground, id = `row-${path}`, folder = true) {
  const at = path.lastIndexOf("/");
  return h_flex()
    .id(id)
    .cursor_pointer()
    .w_full()
    .h(rowHigh())
    .px(12)
    .gap(7)
    .items_center()
    .text_size(TEXT.control)
    .bg(shown === path ? t.selected : t.background)
    .hover(s => s.bg(t.hover))
    .child(icon("mods/files/file.svg", 14, t.dim))
    .child(
      div()
        .flex_none()
        .max_w(230)
        .truncate()
        .text_color(color)
        .child(path.slice(at + 1)),
    )
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_size(TEXT.small)
        .text_color(t.dim)
        .child(folder ? path.slice(0, Math.max(0, at)) : ""),
    );
}

const small = (id, mark, tip, t, fn, color = t.muted) =>
  press(
    h_flex()
      .id(id)
      .flex_none()
      .w(20)
      .h(20)
      .items_center()
      .justify_center()
      .rounded(ROUND.chip)
      .hover(s => s.bg(t.raised))
      .tooltip(tip),
    (_e, cx) => {
      cx.stop_propagation();
      fn(cx);
    },
  ).child(icon(mark, 12, color));

/** A menu in plain sections: [title, [{id, text, about, danger, fn}]]. Entries that make no sense right now are left out, and so are empty sections. */
function menu(self, id, trigger, sections, t) {
  if (isQuiet()) return trigger;
  const show = (open, cx) => {
    self.menu = open ? id : null;
    cx.notify();
  };
  return Popover.new(id)
    .anchor("top_right")
    .open(self.menu === id)
    .on_open_change(show)
    .trigger(trigger)
    .content(
      v_flex()
        .w(250)
        .p(5)
        .rounded(ROUND.card)
        .bg(t.popover)
        .border_1()
        .border_color(t.border)
        .shadow_lg()
        .text_size(TEXT.control)
        .children(
          sections
            .map(([title, items]) => [title, items.filter(Boolean)])
            .filter(([, items]) => items.length)
            .flatMap(([title, items], i) => [
              div()
                .px(9)
                .pt(i ? 9 : 4)
                .pb(3)
                .text_size(TEXT.badge)
                .font_semibold()
                .text_color(t.dim)
                .child(title),
              ...items.map(a =>
                press(
                  h_flex()
                    .id(`${id}-${a.id}`)
                    .h(26)
                    .px(9)
                    .gap(8)
                    .items_center()
                    .rounded(ROUND.item)
                    .text_color(a.danger ? t.negative : t.foreground)
                    .hover(s => s.bg(a.danger ? t.negative + TINT.soft : t.selected))
                    .when(Boolean(a.tip), el => el.tooltip(a.tip))
                    .child(div().flex_1().min_w(0).truncate().child(a.text))
                    .when(Boolean(a.about), el => el.child(div().flex_none().text_size(TEXT.note).text_color(t.dim).child(a.about))),
                  (_e, cx) => {
                    show(false, cx);
                    a.fn(cx);
                  },
                ),
              ),
            ]),
        ),
    );
}

function button(self, id, label, what, tip, t, fn, strong = true) {
  const busy = self.doing === what;
  return press(
    h_flex()
      .id(id)
      .flex_none()
      .h(26)
      .px(10)
      .gap(6)
      .items_center()
      .rounded(ROUND.control)
      .text_size(TEXT.small)
      .font_medium()
      .whitespace_nowrap()
      .bg(strong ? t.accent + TINT.soft : t.raised)
      .text_color(strong ? legible(t.accent, t, t.accent + TINT.medium) : t.muted)
      .hover(s => s.bg(strong ? t.accent + TINT.medium : t.selected))
      .tooltip(tip),
    (_e, cx) => {
      if (!self.doing) fn(cx);
    },
  )
    .when(busy, el => el.child(icon("spinner", 11, t.accent).spin(900)))
    .child(label);
}

// --- the branch ---

/** The one thing the branch needs next. Everything else is in the menu. */
function next(self, d, w, pr, t) {
  const home = d.branch === d.home,
    mine = self.mine,
    commits = n => many(n, "commit");
  if (!d.branch || d.merging) return null;
  if (d.theirs > 0)
    return button(
      self,
      "pull",
      `Pull ${d.theirs}`,
      "update",
      `The remote has ${commits(d.theirs)} on this branch that ${d.theirs === 1 ? "isn't" : "aren't"} here`,
      t,
      cx => self.update(d.branch, cx),
    );
  if (!mine) return null;
  if (!home && d.ahead === null) return button(self, "push", "Publish", "push", "Push this branch for the first time", t, cx => self.push(cx));
  if (!home && d.ahead > 0) return button(self, "push", `Push ${d.ahead}`, "push", `Send ${commits(d.ahead)} to the remote`, t, cx => self.push(cx));
  const ended = endedOf(w);
  if (ended && !ended.later) return null; // merged or closed: nothing is left to open
  if (!home && w && !pr && d.own !== 0 && lookedAt(w.repo))
    return button(self, "open-pr", "Open PR", "", "Write the pull request here, and open it", t, () => openPr(w));
  if (d.behind > 0) return button(self, "update", "Update", "update", `Merges the latest ${d.base} into this branch`, t, cx => self.update(d.base, cx));
  return null;
}

function standing(d) {
  if (!d.branch) return "On no branch";
  const facts = [
    d.merging && "A merge is open",
    d.theirs > 0 && `${d.theirs} to pull`,
    d.branch !== d.home && (d.ahead === null ? "Only on this computer" : d.ahead > 0 && `${d.ahead} to push`),
    d.behind > 0 && d.base !== d.branch && `${d.behind} behind ${d.base}`,
  ].filter(Boolean);
  return facts.length ? facts.join("  ·  ") : "Up to date";
}

function header(self, d, w, pr, t) {
  const mine = self.mine,
    rest = d.files.filter(f => f.unstaged && !f.conflict),
    staged = d.files.filter(f => f.staged),
    tree = kept.tree.get() === true,
    home = d.branch === d.home,
    idle = fn => cx => {
      if (!self.doing) fn(cx);
    };
  const sections = [
    [
      "Remote",
      [
        { id: "fetch", text: "Check for new commits", about: "Fetch", fn: idle(cx => self.fetch(cx)) },
        d.branch &&
          d.ahead !== null && { id: "pull", text: "Pull this branch", about: d.theirs ? String(d.theirs) : null, fn: idle(cx => self.update(d.branch, cx)) },
        mine &&
          d.branch &&
          !home && {
            id: "push",
            text: d.ahead === null ? "Publish this branch" : "Push",
            about: d.ahead ? String(d.ahead) : null,
            fn: idle(cx => self.push(cx)),
          },
        mine &&
          d.branch &&
          d.base !== d.branch && {
            id: "update",
            text: `Update from ${d.base}`,
            about: d.behind ? String(d.behind) : null,
            fn: idle(cx => self.update(d.base, cx)),
          },
        mine && w && d.branch && !home && !pr && { id: "pr", text: "Open a pull request…", fn: () => openPr(w) },
      ],
    ],
    [
      "Changes",
      mine
        ? [
            rest.length > 0 && {
              id: "stage",
              text: "Stage all",
              about: String(rest.length),
              fn: idle(cx =>
                self.stage(
                  rest.map(f => f.path),
                  cx,
                ),
              ),
            },
            staged.length > 0 && {
              id: "unstage",
              text: "Unstage all",
              about: String(staged.length),
              fn: idle(cx =>
                self.unstage(
                  staged.map(f => f.path),
                  cx,
                ),
              ),
            },
            d.files.length > 0 &&
              !d.merging && {
                id: "stash",
                text: "Put all aside for later",
                about: "Stash",
                tip: "Your commit message, if you wrote one, becomes its name",
                fn: idle(cx => self.stash(cx)),
              },
            rest.length > 0 && { id: "discard", text: "Discard all…", danger: true, fn: idle(cx => self.discard(null, cx)) },
            d.merging && { id: "abort", text: "Give up on the merge…", danger: true, fn: idle(cx => self.abort(cx)) },
          ]
        : [],
    ],
    [
      "Branch",
      mine
        ? [
            {
              id: "branches",
              text: "Switch, create or rename…",
              fn: cx => {
                if (!self.picking) self.pick(cx);
              },
            },
          ]
        : [],
    ],
    [
      "View",
      [
        (viewNow() === "files" || !hasMap(d)) && { id: "view", text: tree ? "Show as a list" : "Show as folders", fn: () => kept.tree.set(!tree) },
        w && { id: "past", text: "Looking back…", tip: "Every request to the chat and everything you discarded, to bring back", fn: () => openPast(w) },
      ],
    ],
  ];
  const name = h_flex()
    .id("branch-name")
    .min_w(0)
    .gap(6)
    .items_center()
    .rounded(ROUND.chip)
    .child(icon("git-branch", 13, t.accent))
    .child(
      div()
        .min_w(0)
        .truncate()
        .text_size(TEXT.control)
        .font_semibold()
        .text_color(t.foreground)
        .child(d.branch ?? "No branch"),
    );
  return h_flex()
    .flex_none()
    .pl(12)
    .pr(8)
    .py(8)
    .gap(4)
    .items_center()
    .border_b(1)
    .border_color(t.input)
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .gap(2)
        .child(
          h_flex()
            .min_w(0)
            .child(
              mine
                ? press(
                    name
                      .pr(3)
                      .hover(s => s.bg(t.hover))
                      .tooltip(`${d.branch ?? ""}\nSwitch, create or rename a branch`)
                      .child(icon("chevron-down", 11, t.dim)),
                    (_e, cx) => self.pick(cx),
                  )
                : name,
            ),
        )
        .child(
          div()
            .truncate()
            .text_size(TEXT.note)
            .text_color(d.merging ? t.warning : t.dim)
            .child([w && repoOf(w), standing(d)].filter(Boolean).join("  ·  ")),
        ),
    )
    .children([next(self, d, w, pr, t)].filter(Boolean))
    .child(
      self.doing === "fetch"
        ? h_flex()
            .w(24)
            .justify_center()
            .child(icon("spinner", 12, t.accent).spin(900))
        : small("fetch", "mods/canopy/refresh.svg", "Check for new commits on the remote", t, cx => self.fetch(cx))
            .w(24)
            .h(24),
    )
    .child(
      menu(
        self,
        "source-menu",
        h_flex()
          .id("source-more")
          .flex_none()
          .w(24)
          .h(24)
          .items_center()
          .justify_center()
          .rounded(ROUND.chip)
          .cursor_pointer()
          .bg(self.menu === "source-menu" ? t.selected : t.background)
          .hover(s => s.bg(t.raised))
          .tooltip("More actions")
          .child(icon("mods/canopy/more.svg", 14, t.muted)),
        sections,
        t,
      ),
    );
}

/** Shown in place of the changes: one field that finds a branch, or names a new one. */
function branches(self, d, t) {
  const typed = self.branch.value().trim(),
    all = self.past.branches,
    found = all.filter(b => b.name.toLowerCase().includes(typed.toLowerCase())),
    fresh = typed && !all.some(b => b.name === typed);
  const act = (id, mark, text, tip, fn) =>
    press(
      h_flex()
        .id(id)
        .h(rowHigh() + 3)
        .px(12)
        .gap(8)
        .items_center()
        .text_size(TEXT.control)
        .text_color(t.accent)
        .hover(s => s.bg(t.hover))
        .tooltip(tip)
        .child(icon(mark, 12, t.accent))
        .child(div().min_w(0).truncate().child(text)),
      (_e, cx) => fn(cx),
    );
  return v_flex()
    .flex_1()
    .min_h(0)
    .child(
      h_flex()
        .flex_none()
        .p(10)
        .gap(6)
        .items_center()
        .child(
          div()
            .flex_1()
            .min_w(0)
            .child(self.explorer.box(self.branch, self.explorer.naming, t)),
        )
        .child(
          small("branches-close", "x", "Back to the changes", t, cx => self.pick(cx))
            .w(24)
            .h(24),
        ),
    )
    .child(
      v_flex()
        .id("source-branches")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .pb(6)
        .when(Boolean(fresh), el =>
          el
            .child(
              act("branch-create", "plus", `Create ${typed}`, "A new branch from where you are. Your changes come along", cx => self.turn("create", typed, cx)),
            )
            .when(Boolean(d.branch) && d.branch !== d.home && d.ahead === null, el =>
              el.child(
                act("branch-rename", "git-branch", `Rename this branch to ${typed}`, "It isn't on the remote yet, so nobody else knows the old name", cx =>
                  self.turn("rename", typed, cx),
                ),
              ),
            ),
        )
        .children(
          found.slice(0, SHOWN).map(b => {
            const away = b.folder && !b.here,
              free = !b.here && !away;
            const row = h_flex()
              .id(`branch-${b.name}`)
              .h(rowHigh())
              .pl(12)
              .pr(6)
              .gap(7)
              .items_center()
              .text_size(TEXT.control)
              .text_color(free ? t.foreground : t.dim)
              .tooltip(
                away
                  ? `Open in its own worktree\n${b.folder}`
                  : b.here
                    ? "You are here"
                    : b.remote
                      ? `${b.name}\nOnly on the remote. Switching makes a copy here`
                      : b.name,
              )
              .child(icon(b.here ? "check" : "git-branch", 12, b.here ? t.positive : t.dim))
              .child(div().flex_1().min_w(0).truncate().child(b.name))
              .child(
                div()
                  .flex_none()
                  .text_size(TEXT.note)
                  .text_color(t.dim)
                  .child(b.here ? "here" : away ? "has a worktree" : b.remote ? "remote" : ago(new Date(b.at).toISOString())),
              )
              .when(free && !b.remote && b.name !== d.home, el =>
                el.child(small(`branch-drop-${b.name}`, "x", "Delete this branch…", t, cx => self.remove(b, cx))),
              );
            return free
              ? press(
                  row.hover(s => s.bg(t.hover)),
                  (_e, cx) => self.turn("switch", b.name, cx),
                )
              : row;
          }),
        )
        .when(!found.length && !fresh, el => el.child(div().px(12).py(6).text_size(TEXT.body).text_color(t.dim).child("No branches yet"))),
    );
}

// --- the message ---

function compose(self, d, staged, t) {
  const ready = self.ready(d),
    home = d.branch === d.home,
    last = self.last,
    busy = self.doing === "commit";
  const label = busy
    ? "Committing…"
    : d.merging
      ? "Finish the merge"
      : staged.length
        ? `Commit ${staged.length} staged`
        : d.files.length > 1
          ? `Commit all ${d.files.length}`
          : "Commit";
  const fg = ready ? t.solid_foreground : t.dim,
    bg = ready ? t.solid : t.raised;
  const more = [
      [
        "Commit",
        [
          ready && d.branch && !home && { id: "push", text: "Commit and push", fn: cx => self.commit(cx, true) },
          d.files.length > 0 &&
            !d.merging &&
            !self.doing && {
              id: "ask",
              text: `Have ${agentName()} commit`,
              tip: "The chat writes the message and commits. It doesn't push",
              fn: cx => self.delegate(cx),
            },
        ],
      ],
      [
        "Last commit",
        last && !self.doing
          ? [
              {
                id: "amend",
                text: d.files.length ? `Add ${staged.length ? "what is staged" : "all changes"} to it` : "Change its message",
                about: "Amend",
                tip: `"${last.text}"\nA message in the field replaces its message`,
                fn: cx => {
                  if (d.files.length || self.message.value().trim()) self.amend(cx);
                  else {
                    self.note = { text: "Write the new message in the field first." };
                    cx.notify();
                  }
                },
              },
              { id: "undo", text: "Undo it, keep its changes", tip: `"${last.text}"`, fn: cx => self.undo(cx) },
            ]
          : [],
      ],
    ],
    any = more.some(([, items]) => items.some(Boolean));
  return v_flex()
    .flex_none()
    .px(10)
    .pt(10)
    .pb(8)
    .gap(7)
    .child(
      div()
        .id("commit-box")
        .flex_none()
        .px(9)
        .py(6)
        .rounded(ROUND.control)
        .bg(t.canvas)
        .border_1()
        .border_color(self.writing ? t.accent : t.outline)
        .cursor_text()
        .text_size(TEXT.control)
        .line_height("18px")
        .text_color(t.foreground)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Textarea.new(self.message).w_full()),
    )
    .child(
      h_flex()
        .h(28)
        .gap(1)
        .child(
          press(
            h_flex()
              .id("commit")
              .flex_1()
              .h_full()
              .gap(6)
              .items_center()
              .justify_center()
              .rounded_l(ROUND.control)
              .when(!any, el => el.rounded_r(ROUND.control))
              .text_size(TEXT.body)
              .font_medium()
              .bg(bg)
              .text_color(fg)
              .tooltip(
                ready
                  ? `${staged.length ? "Only what is staged" : d.merging ? "Finishes the merge" : "Nothing is staged, so this takes every change"}\nCmd or Ctrl + Enter in the message`
                  : d.files.some(f => f.conflict)
                    ? "Resolve the conflicts first"
                    : d.files.length
                      ? "Write a message first"
                      : "Nothing to commit",
              )
              .when(busy, el => el.child(icon("spinner", 12, t.accent).spin(900)))
              .child(label),
            (_e, cx) => self.commit(cx),
          ),
        )
        .when(any, el =>
          el.child(
            menu(
              self,
              "commit-menu",
              h_flex()
                .id("commit-more")
                .w(28)
                .h(28)
                .flex_none()
                .items_center()
                .justify_center()
                .rounded_r(ROUND.control)
                .cursor_pointer()
                .bg(bg)
                .hover(s => s.bg(t.selected))
                .tooltip("Other ways to commit")
                .child(icon("chevron-down", 12, fg)),
              more,
              t,
            ),
          ),
        ),
    );
}

/** Edits that aren't saved: git doesn't see them, so they are in no commit and in no push. */
function unsaved(self, t) {
  const all = self.unsaved;
  if (!all.length || !self.mine) return [];
  return [
    h_flex()
      .id("source-unsaved")
      .flex_none()
      .mx(10)
      .mt(8)
      .pl(9)
      .pr(5)
      .py(5)
      .gap(8)
      .items_center()
      .rounded(ROUND.control)
      .bg(t.warning + TINT.wash)
      .border_1()
      .border_color(t.warning + TINT.strong)
      .text_size(TEXT.small)
      .tooltip(all.join("\n"))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_color(t.foreground)
          .child(all.length === 1 ? `${all[0].split("/").pop()} isn't saved yet` : `${all.length} files aren't saved yet`),
      )
      .child(button(self, "source-save", all.length === 1 ? "Save" : "Save all", "save", "So that git sees these edits", t, cx => self.save(cx))),
  ];
}

/** What just happened, or a question before something is taken away. */
function notice(self, t) {
  const q = self.asking,
    n = self.note,
    color = q ? t.warning : n?.bad ? t.negative : t.positive;
  if (!q && !n) return [];
  return [
    v_flex()
      .flex_none()
      .mx(10)
      .mt(8)
      .p(9)
      .gap(8)
      .rounded(ROUND.control)
      .bg(color + TINT.wash)
      .border_1()
      .border_color(color + TINT.strong)
      .text_size(TEXT.small)
      .line_height("16px")
      .child(
        h_flex()
          .gap(6)
          .items_start()
          .child(
            div()
              .flex_1()
              .min_w(0)
              .max_h(96)
              .overflow_hidden()
              .text_color(q ? t.foreground : legible(color, t, color + TINT.wash))
              .child(q?.text ?? n.text),
          )
          .when(!q, el =>
            el.child(
              small("note-close", "x", "Dismiss", t, cx => {
                self.note = null;
                cx.notify();
              })
                .w(16)
                .h(16),
            ),
          ),
      )
      .when(Boolean(q), el =>
        el.child(
          h_flex()
            .gap(6)
            .justify_end()
            .child(
              button(
                self,
                "ask-no",
                "Cancel",
                "",
                "Leave everything as it is",
                t,
                cx => {
                  self.asking = null;
                  cx.notify();
                },
                false,
              ),
            )
            .child(
              press(
                h_flex()
                  .id("ask-yes")
                  .h(26)
                  .px(11)
                  .items_center()
                  .rounded(ROUND.control)
                  .font_medium()
                  .bg(t.negative)
                  .text_color(t.chrome)
                  .border_1()
                  .border_color(t.negative)
                  .hover(s => s.border_color(t.foreground))
                  .child(q?.yes ?? ""),
                (_e, cx) => q.fn(cx),
              ),
            ),
        ),
      )
      .when(n?.help === "sign-in" && !q, el =>
        el.child(h_flex().child(button(self, "note-sign-in", "Sign in to GitHub", "", "Opens the settings, and the sign-in", t, () => openSetup("host")))),
      )
      .when(Boolean(n?.fix) && !q, el =>
        el.child(
          h_flex().child(
            button(
              self,
              "fix-conflicts",
              `Merge and have ${agentName()} fix them`,
              "merge",
              `Merges again, leaves the conflicts open, and asks ${agentName()} to resolve them`,
              t,
              cx => self.fix(n.fix, cx),
            ),
          ),
        ),
      ),
  ];
}

// --- the lists ---

/** A heading that folds what is under it. `closed` sections start folded. */
function section(self, id, words, count, color, t, rows, { closed = false, acts = [] } = {}) {
  const open = self.open.has(id) !== !closed;
  return [
    press(
      h_flex()
        .id(`section-${id}`)
        .flex_none()
        .h(28)
        .pl(8)
        .pr(6)
        .gap(5)
        .items_center()
        .text_size(TEXT.small)
        .font_semibold()
        .text_color(color)
        .hover(s => s.bg(t.hover)),
      (_e, cx) => {
        if (!self.open.delete(id)) self.open.add(id);
        cx.notify();
      },
    )
      .child(icon(open ? "chevron-down" : "chevron-right", 11, t.dim))
      .child(words)
      .child(div().font_medium().text_color(t.dim).child(String(count)))
      .child(div().flex_1())
      .children(acts),
    ...(open ? rows() : []),
  ];
}

function fileRow(self, f, group, t, shown, depth) {
  const staged = group === "staged",
    id = `${group}-${f.path}`,
    over = self.over === id,
    color = t[MARK[f.status]],
    tree = depth !== null,
    whole = group === "branch",
    asked = group === "request",
    mine = self.mine && !whole && !asked,
    done = whole && isRead(self.data.root, f);
  const act = staged
    ? ["minus", "Unstage", cx => self.unstage([f.path], cx)]
    : [f.conflict ? "check" : "plus", f.conflict ? "Mark as resolved" : "Stage", cx => self.stage([f.path], cx)];
  return press(
    pathRow(f.path, t, shown, done ? t.dim : color, id, !tree)
      .pl(tree ? 14 + depth * 14 : 22)
      .pr(6)
      .gap(5)
      .tooltip(
        `${f.path}\n${CHANGE[f.status]}. Click to see what ${whole ? "the branch " : asked ? "the request " : ""}changed${whole || asked ? " in it" : ""}`,
      )
      .on_hover((on, cx) => {
        if (on) self.over = id;
        else if (self.over === id) self.over = null;
        else return;
        cx.notify();
      }),
    () => self.explorer.open(f.path, whole ? "branch" : asked ? "request" : "diff"),
  )
    .when(!over, el =>
      el
        .when(f.add > 0, el => el.child(div().flex_none().text_size(TEXT.note).text_color(t.positive).child(`+${f.add}`)))
        .when(f.del > 0, el => el.child(div().flex_none().text_size(TEXT.note).text_color(t.negative).child(`−${f.del}`))),
    )
    .when(over && f.status !== "D", el => el.child(small(`open-${id}`, "file-text", "Open the file", t, () => self.explorer.open(f.path))))
    .when(over && mine && !staged && !f.conflict, el =>
      el.child(small(`discard-${id}`, "mods/canopy/back.svg", "Discard…", t, cx => self.discard([f.path], cx))),
    )
    .child(
      h_flex()
        .flex_none()
        .w(12)
        .justify_center()
        .text_size(TEXT.note)
        .font_semibold()
        .text_color(done ? t.dim : color)
        .child(f.conflict ? "!" : f.status),
    )
    .when(whole, el => el.child(readTick(id, self.data.root, f, over, t)))
    .when(mine, el => el.child(small(`act-${id}`, act[0], act[1], t, act[2])));
}

function dirRow(self, r, group, t) {
  const id = `${group}/${r.dir}`,
    open = !self.open.has(id),
    paths = r.files.map(f => f.path),
    staged = group === "staged";
  return press(
    h_flex()
      .id(`dir-${id}`)
      .w_full()
      .h(rowHigh())
      .pl(12 + r.depth * 14)
      .pr(6)
      .gap(5)
      .items_center()
      .text_size(TEXT.control)
      .text_color(t.muted)
      .hover(s => s.bg(t.hover)),
    (_e, cx) => {
      if (!self.open.delete(id)) self.open.add(id);
      cx.notify();
    },
  )
    .child(icon(open ? "chevron-down" : "chevron-right", 10, t.dim))
    .child(icon("folder", 13, t.dim))
    .child(div().min_w(0).truncate().child(r.name))
    .when(!open, el => el.child(div().flex_none().text_size(TEXT.note).text_color(t.dim).child(String(paths.length))))
    .child(div().flex_1())
    .when(self.mine && !["conflict", "branch", "request"].includes(group), el =>
      el.child(
        small(`act-${id}`, staged ? "minus" : "plus", `${staged ? "Unstage" : "Stage"} this folder`, t, cx =>
          staged ? self.unstage(paths, cx) : self.stage(paths, cx),
        ),
      ),
    );
}

function files(self, id, words, some, color, t, shown, acts = [], closed = false) {
  if (!some.length) return [];
  const done = id === "branch" ? readIn(self.data.root, some) : 0;
  return section(
    self,
    id,
    words,
    done ? `${done} of ${some.length} read` : some.length,
    color,
    t,
    () => {
      const rows = kept.tree.get() === true ? treeRows(some, dir => self.open.has(`${id}/${dir}`)) : some.map(file => ({ file, depth: null }));
      return [
        ...rows.slice(0, SHOWN).map(r => (r.dir ? dirRow(self, r, id, t) : fileRow(self, r.file, id, t, shown, r.depth))),
        ...(rows.length > SHOWN
          ? [
              div()
                .flex_none()
                .px(22)
                .py(5)
                .text_size(TEXT.small)
                .text_color(t.dim)
                .child(`And ${rows.length - SHOWN} more`),
            ]
          : []),
      ];
    },
    { acts, closed },
  );
}

/** A stash or a commit: its words, and beneath them where and when. */
const entry = (id, text, about, tip, mark, t) =>
  h_flex()
    .id(id)
    .flex_none()
    .pl(22)
    .pr(6)
    .py(4)
    .gap(7)
    .items_center()
    .hover(s => s.bg(t.hover))
    .tooltip(tip)
    .child(mark)
    .child(
      v_flex()
        .flex_1()
        .min_w(0)
        .child(div().truncate().text_size(TEXT.control).text_color(t.foreground).child(text))
        .child(div().truncate().text_size(TEXT.note).text_color(t.dim).child(about)),
    );

function stashes(self, t) {
  const all = self.past.stashes;
  if (!all.length || !self.mine) return [];
  return section(
    self,
    "stashes",
    "Stashes",
    all.length,
    t.muted,
    t,
    () =>
      all.slice(0, SHOWN).map(s => {
        const when = ago(new Date(s.at).toISOString());
        return entry(`stash-${s.hash}`, s.text, `${s.branch}, ${when}`, `${s.text}\nPut aside on ${s.branch}`, icon("folder", 12, t.dim), t)
          .child(small(`stash-pop-${s.hash}`, "mods/canopy/back.svg", "Bring back, and remove it from this list", t, cx => self.unstash(s, false, cx)))
          .child(small(`stash-apply-${s.hash}`, "plus", "Bring back a copy", t, cx => self.unstash(s, true, cx)))
          .child(small(`stash-drop-${s.hash}`, "x", "Delete…", t, cx => self.drop(s, cx)));
      }),
    { closed: true },
  );
}

function commits(self, d, t) {
  const all = self.past.commits,
    here = all.filter(c => c.here).length;
  if (!all.length) return [];
  return section(
    self,
    "commits",
    "Recent commits",
    here ? `${here} to push` : "",
    t.muted,
    t,
    () =>
      all.flatMap((c, i) => [
        ...(d.fork && c.hash === d.fork
          ? [
              h_flex()
                .id("commits-base")
                .flex_none()
                .pl(22)
                .pr(10)
                .py(3)
                .gap(8)
                .items_center()
                .text_size(TEXT.note)
                .text_color(t.dim)
                .tooltip(`The commits below are ${d.base}'s, from before this branch began`)
                .child(`From ${d.base}`)
                .child(div().flex_1().h(1).bg(t.input)),
            ]
          : []),
        entry(
          `commit-${c.hash}`,
          c.text,
          `${c.author}, ${ago(new Date(c.at).toISOString())}`,
          `${c.text}\n${c.hash.slice(0, 10)}${c.here ? "\nNot on the remote yet" : ""}`,
          div()
            .flex_none()
            .w(7)
            .h(7)
            .rounded(circle(7))
            .border_1()
            .border_color(c.here ? t.accent : t.dim)
            .bg(c.here ? t.accent : t.background),
          t,
        )
          .when(i === 0 && Boolean(self.last) && self.mine, el =>
            el.child(
              small("commit-undo", "mods/canopy/back.svg", "Undo this commit, keep its changes", t, cx => {
                if (!self.doing) self.undo(cx);
              }),
            ),
          )
          .child(
            small(`commit-copy-${c.hash}`, "mods/canopy/copy.svg", "Copy its id", t, cx => {
              cx.write_to_clipboard(c.hash);
              self.note = { text: `Copied ${c.hash.slice(0, 10)}` };
              cx.notify();
            }),
          ),
      ]),
    { closed: true },
  );
}

export function drawSource(self, t, shown) {
  const says = words => div().p(14).text_size(TEXT.body).line_height("17px").text_color(t.muted).child(words);
  if (!self.explorer.folder) return says(nothingYet());
  const d = self.data;
  if (!d) return says("Loading changes…");
  if (!d.repo) return says("Not a git repository");
  const w = current(),
    pr = prOf(w),
    mine = self.mine,
    paths = some => some.map(f => f.path),
    several = hasMap(d),
    mapped = several && viewNow() !== "files",
    listed = mapped ? [] : d.files, // the map shows them itself
    staged = listed.filter(f => f.staged),
    rest = listed.filter(f => f.unstaged && !f.conflict),
    conflicts = d.files.filter(f => f.conflict);
  /** Everything that its commits change. In a review it comes first and is open: that is what you are here for. */
  const whole = () =>
    files(self, "branch", pr ? "Changed in this pull request" : "Changed on this branch", mapped ? [] : (d.all ?? []), t.foreground, t, shown, [], mine);
  const top = v_flex()
    .flex_1()
    .min_h(0)
    .child(header(self, d, w, pr, t))
    .children(notice(self, t))
    .children(unsaved(self, t));
  if (self.picking) return top.child(branches(self, d, t));
  // To commit is one thing and to read is another: what is for the first isn't there in the map, and the switch stays where it is.
  top.children(several ? [viewSwitch(t)] : []);
  const r = self.request,
    alone = Boolean(r) && self.alone === viewNow(); // another view shows everything again
  if (r) top.child(lately(self, r, alone, t));
  if (alone)
    return top.child(
      v_flex()
        .id("source-request")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .pb(6)
        .children(r.files.slice(0, SHOWN).map(f => fileRow(self, { ...f, status: { A: "A", D: "D" }[f.change] ?? "M" }, "request", t, shown, null)))
        .when(r.files.length + r.more > SHOWN, el =>
          el.child(
            div()
              .px(22)
              .py(5)
              .text_size(TEXT.small)
              .text_color(t.dim)
              .child(`And ${r.files.length + r.more - SHOWN} more`),
          ),
        ),
    );
  return top
    .children(
      mapped
        ? []
        : [
            mine
              ? compose(self, d, staged, t)
              : div()
                  .flex_none()
                  .px(12)
                  .pt(10)
                  .pb(4)
                  .text_size(TEXT.body)
                  .line_height("17px")
                  .text_color(t.dim)
                  .child(`This is ${ownerOf(w)}'s branch. You can look and pull, but not commit or push from here.`),
          ],
    )
    .child(
      v_flex()
        .id(`source-${self.explorer.folder}`)
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .pb(6)
        .when(Boolean(d.error), el => el.child(div().px(12).py(6).text_size(TEXT.body).text_color(t.negative).child(d.error)))
        .when(!mapped && !d.files.length && !d.error && !self.unsaved.length && (mine || d.merging), el =>
          el.child(
            h_flex()
              .px(12)
              .py(8)
              .gap(7)
              .items_center()
              .text_size(TEXT.body)
              .text_color(t.dim)
              .child(icon("circle-check", 13, t.positive))
              .child(d.merging ? "Everything is resolved. Finish the merge." : "Everything is committed"),
          ),
        )
        .children(mine ? [] : whole())
        .children(files(self, "conflict", "Conflicts", conflicts, t.negative, t, shown))
        .children(mapped ? drawMap(self, d.root, shown, t) : [])
        .children(
          files(
            self,
            "staged",
            "Staged",
            staged,
            t.positive,
            t,
            shown,
            mine ? [small("unstage-all", "minus", "Unstage all", t, cx => self.unstage(paths(staged), cx))] : [],
          ),
        )
        .children(
          files(
            self,
            "changed",
            "Changes",
            rest,
            t.foreground,
            t,
            shown,
            mine
              ? [
                  small("discard-all", "mods/canopy/back.svg", "Discard all…", t, cx => self.discard(null, cx)),
                  small("stage-all", "plus", "Stage all", t, cx => self.stage(paths(rest), cx)),
                ]
              : [],
          ),
        )
        .when(d.limited, el => el.child(div().px(12).py(5).text_size(TEXT.small).text_color(t.dim).child(`Only the first ${d.files.length} files are listed`)))
        .children(mine ? whole() : [])
        .children(stashes(self, t))
        .children(commits(self, d, t)),
    )
    .children(mapped ? aboutFile(d.root, shown, t) : []);
}
