// What came before in a worktree's chats: undo what a request changed, or go on with an earlier chat.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, closeOverlay, notify, props, run } from "herdr";
import { startIn } from "./allow.js";
import { button, tab } from "./button.js";
import { AGENTS, agentName, ago, argv, colorOf, icon, openFile, press, programName, spaceOf, tool, worktrees } from "./data.js";
import { backdrop, gone, sheet } from "./dialog.js";
import { kept } from "./kept.js";
import { looking, nothing, wrong } from "./notice.js";
import { ROUND, TEXT } from "./sizes.js";
import { theme } from "./theme.js";
import { many } from "./words.js";
import { chatsOf } from "./work.js";

const undoTool = (mode, ...args) => tool("undo.py", [mode, ...args], 400000, { data: true });
const busy = a => a.status === "working" || a.status === "blocked"; // one that waits for an answer is still in the middle of it
/** The worktrees with a request under way, by path. Shared, so that one that outlives a restart of the window is still one request. */
const asked = () => kept.asked.get() ?? {};

/** Has the files remembered whenever a chat gets to work, and when it is done. The top row looks every second: it is always there. */
export class Requests {
  constructor() {
    this.quiet = new Map();
    this.queue = new Map();
  }
  look() {
    const now = asked(),
      working = new Set(),
      all = worktrees();
    if (!all.length) return;
    const at = agents()
      .filter(busy)
      .map(a => a.space);
    if (at.length) for (const w of all) if (at.includes(spaceOf(w, all)?.id)) working.add(w.path);
    for (const path of working) {
      this.quiet.delete(path);
      if (!now[path]) this.tell("begin", path);
    }
    for (const path of Object.keys(now)) {
      if (working.has(path)) continue;
      const since = this.quiet.get(path) ?? Date.now();
      this.quiet.set(path, since); // a short pause between two steps isn't the end
      if (Date.now() - since >= 2500) {
        this.quiet.delete(path);
        this.tell("end", path);
      }
    }
  }
  /** One after the other for each worktree. A failure only means that this request can't be undone, which the list shows by not having it. */
  tell(mode, path) {
    const { [path]: _was, ...others } = asked();
    kept.asked.set(mode === "begin" ? { ...others, [path]: Date.now() } : others);
    this.queue.set(
      path,
      (this.queue.get(path) ?? Promise.resolve())
        .then(() => undoTool(mode, path))
        .catch(e => console.warn(`undo ${mode}: ${e.message ?? e}`))
        .then(() => kept.undone.set(Date.now())),
    );
  }
}

/** The command that goes on with a chat. For the AI tool in use it keeps the options you gave it. */
function resume({ agent, id }) {
  const own = programName(argv()[0]) === agent ? argv() : [agent];
  return agent === "codex" ? [...own, "resume", id] : [...own, "--resume", id];
}
const CHANGE = { A: ["Added", "positive"], M: ["Changed", "warning"], D: ["Deleted", "negative"], T: ["Changed", "warning"] };
const files = n => many(n, "file");

export class Past {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.tab = "undo";
    this.requests = null;
    this.chats = null;
    this.error = null;
    this.shown = null;
    if (checking()) return;
    this.handle.focus();
    this.seen = kept.undone.get();
    this.load(cx);
    cx.timer.every(500, cx => {
      if (kept.undone.get() !== this.seen) {
        this.seen = kept.undone.get();
        this.load(cx);
      }
      cx.notify();
    });
  }
  close() {
    closeOverlay(props().overlay);
  }

  call(cx, what) {
    this.error = null;
    cx.spawn(async cx => {
      try {
        await what();
      } catch (e) {
        this.error = String(e.message ?? e);
      }
      cx.notify();
    });
  }
  load(cx) {
    const path = props().path;
    this.call(cx, async () => {
      this.requests = await undoTool("list", path);
    });
    if (!this.chats)
      this.call(cx, async () => {
        this.chats = await tool("sessions.py", ["list", path], 30000);
      });
  }
  /** Opens a request to show its files, or folds it away. */
  show(e, cx) {
    if (this.shown?.id === e.id) {
      this.shown = null;
      return;
    }
    const shown = (this.shown = { id: e.id });
    this.call(cx, async () => {
      Object.assign(shown, await undoTool("changes", props().path, String(e.id)));
    });
  }
  back(cx) {
    const shown = this.shown;
    if (shown.busy) return;
    shown.busy = true;
    this.call(cx, async () => {
      try {
        const got = await undoTool("back", props().path, String(shown.id));
        this.shown = null;
        this.requests = await undoTool("list", props().path);
        notify({
          title: `${files(got.files)} put back`,
          body: got.kept.length
            ? `Left alone, since git doesn't show ${got.kept.length === 1 ? "it" : "them"}: ${got.kept.slice(0, 3).join(", ")}`
            : "Changed your mind? The newest line in the list undoes it.",
          timeout: 9000,
        });
      } finally {
        shown.busy = false;
      }
    });
  }
  resume(w, chat) {
    const space = spaceOf(w);
    if (!space) return;
    this.close();
    startIn(w, { space: space.id, folder: w.path, name: AGENTS[chat.agent].name, argv: resume(chat) });
  }

  /** The files of an opened request, and the way back with what it would do now. */
  detail(w, t) {
    const { files: changed, now, busy: going } = this.shown;
    if (!now) return div().px(10).pb(10).text_size(TEXT.body).text_color(t.dim).child("Looking at the files…");
    const working = chatsOf(w).some(busy),
      others = now.filter(n => !changed.some(c => c.path === n.path)).length;
    const say = working
      ? `${agentName()} is still working. You can go back once it is done.`
      : !now.length
        ? "The files are already as they were before this."
        : `Going back puts ${files(now.length)} back as ${now.length === 1 ? "it was" : "they were"} before it${others ? `, ${others} of them changed by something else since` : ""}. Commits stay, and you can undo this too.`;
    return v_flex()
      .px(10)
      .pb(10)
      .gap(8)
      .child(
        v_flex()
          .gap(1)
          .children(
            changed.slice(0, 12).map((f, i) => {
              const [words, tone] = CHANGE[f.change] ?? CHANGE.M;
              const row = h_flex()
                .id(`past-file-${i}`)
                .h(22)
                .px(6)
                .gap(8)
                .items_center()
                .rounded(ROUND.chip)
                .text_size(TEXT.body)
                .child(div().w(52).flex_none().text_size(TEXT.note).text_color(t[tone]).child(words))
                .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(f.path));
              return f.change === "D"
                ? row
                : press(row.hover(s => s.bg(t.hover)).tooltip("Open it"), () => {
                    openFile(w.path, f.path);
                    this.close();
                  });
            }),
          )
          .when(changed.length > 12, el =>
            el.child(
              div()
                .px(6)
                .text_size(TEXT.small)
                .text_color(t.dim)
                .child(`and ${changed.length - 12} more`),
            ),
          ),
      )
      .child(
        h_flex()
          .gap(12)
          .items_center()
          .child(div().flex_1().min_w(0).text_size(TEXT.small).line_height("17px").text_color(t.dim).child(say))
          .when(!working && now.length > 0, el =>
            el.child(button("past-back", going ? "Going back…" : "Go back to before this", "quiet", t, (_e, cx) => this.back(cx))),
          ),
      );
  }

  undo(w, t) {
    if (!this.requests) return [looking("Looking…", t)];
    const rows = this.requests.map(e => {
      const open = this.shown?.id === e.id,
        words = e.open
          ? `${agentName()} is working on this now`
          : e.kept
            ? "Remembered by you"
            : e.back
              ? `Went back to before: ${e.label || "a request"}`
              : e.label || "A request";
      const head = h_flex()
        .id(`past-${e.id}`)
        .px(10)
        .py(8)
        .gap(10)
        .items_center()
        .rounded(ROUND.control)
        .child(icon(e.open ? "spinner" : open ? "chevron-down" : "chevron-right", 12, e.open ? t.accent : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_size(TEXT.control).child(words.split("\n")[0]))
        .child(
          div()
            .flex_none()
            .text_size(TEXT.small)
            .text_color(t.dim)
            .child([e.files ? files(e.files) : null, ago(e.at)].filter(Boolean).join(" · ")),
        );
      return v_flex()
        .rounded(ROUND.control)
        .bg(t.background)
        .border_1()
        .border_color(open ? t.accent : t.input)
        .child(
          e.open
            ? head
            : press(
                head.hover(s => s.bg(t.hover)),
                (_e, cx) => this.show(e, cx),
              ),
        )
        .when(open, el => el.child(this.detail(w, t)));
    });
    return [
      ...(rows.length
        ? rows
        : [
            nothing(
              `Nothing to undo yet. From now on, every request that changes files in this worktree shows up here, and you can go back to how things were before it.`,
              t,
            ),
          ]),
      press(
        h_flex()
          .id("past-keep")
          .h(24)
          .gap(6)
          .items_center()
          .text_size(TEXT.body)
          .text_color(t.dim)
          .hover(s => s.text_color(t.foreground))
          .tooltip("For changes that aren't made in the chat, or for an AI tool whose requests can't be seen")
          .child(icon("plus", 12, t.dim))
          .child("Remember the files as they are now"),
        (_e, cx) =>
          this.call(cx, async () => {
            await undoTool("keep", w.path);
            this.requests = await undoTool("list", w.path);
          }),
      ),
    ];
  }

  resumable(w, t) {
    if (!this.chats) return [looking("Looking…", t)];
    if (!this.chats.length) return [nothing("No earlier chats in this worktree. Chats of Claude Code, Codex and Gemini CLI show up here.", t)];
    const live = chatsOf(w);
    return this.chats.map(c => {
      const tab = live.find(a => c.title.length > 3 && a.title?.includes(c.title.replace(/…$/, "")))?.tab,
        look = AGENTS[c.agent];
      return press(
        h_flex()
          .id(`chat-${c.agent}-${c.id}`)
          .h(36)
          .px(10)
          .gap(10)
          .items_center()
          .rounded(ROUND.control)
          .bg(t.background)
          .border_1()
          .border_color(t.input)
          .hover(s => s.border_color(t.accent).bg(t.hover))
          .tooltip(tab ? "It is open: go to its tab" : `Go on with this ${look.name} chat in a new tab`)
          .child(icon(look.icon, 14, look.color))
          .child(div().flex_1().min_w(0).truncate().text_size(TEXT.control).child(c.title))
          .child(
            div()
              .flex_none()
              .text_size(TEXT.small)
              .text_color(tab ? t.positive : t.dim)
              .child(tab ? "Open" : ago(c.at * 1000)),
          ),
        () => {
          if (tab) {
            run("tab.select", { id: tab });
            this.close();
          } else this.resume(w, c);
        },
      );
    });
  }

  render() {
    const t = theme(),
      w = worktrees().find(w => w.path === props()?.path),
      root = backdrop(this, "canopy-past", t);
    if (!w) return root.child(gone("This worktree is gone.", t));
    const color = colorOf(w),
      pick = (id, text) =>
        tab(`past-tab-${id}`, text, this.tab === id, color, t, () => {
          this.tab = id;
          this.error = null;
        });
    return root.child(
      sheet(
        this,
        {
          id: "past",
          mark: "clock",
          title: "Look back",
          w,
          color,
          rows: v_flex()
            .gap(8)
            .child(h_flex().pb(4).gap(6).child(pick("undo", "Undo a request")).child(pick("chats", "Past chats")))
            .children(this.tab === "undo" ? this.undo(w, t) : this.resumable(w, t))
            .when(Boolean(this.error), el => el.child(wrong(this.error, t))),
        },
        t,
      ),
    );
  }
}
