// The checks of what a branch changed (types, lint, tests and commands of your own) while the island Checks is away: how they went, what is wrong and where. And the
// commands that run them, which are changed here either way.
import { div } from "gpui-kit";
import { InputState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props, run } from "herdr";
import { button, closeX, otherOptions } from "./button.js";
import { askAbout, rowsOf } from "./checks.js";
import { dot } from "./chip.js";
import {
  agentName,
  agentOf,
  colorOf,
  icon,
  isHome,
  mono,
  openFile,
  openStack,
  openWorktree,
  prOf,
  press,
  readSettings,
  spaceOf,
  stackOf,
  testsOf,
  tool,
  waitsForYou,
  whoseIs,
  worktrees,
} from "./data.js";
import { backdrop, gone, sheet } from "./dialog.js";
import { holdKeys } from "./keys.js";
import { field } from "./field.js";
import { kept } from "./kept.js";
import { wrong } from "./notice.js";
import { ROUND, TEXT } from "./sizes.js";
import { theme } from "./theme.js";
import { testState } from "./todo.js";
import { askAgent } from "./work.js";

export const testTool = (mode, ...args) => tool("testing.py", [mode, ...args], mode === "run" ? 3 * 3600 * 1000 : 60000, { config: true });
/** Asks the top row, which is always there, to run them: a run outlives this dialog. */
export const ask = (w, all = false, auto = false) => kept.testAsk.set({ path: w.path, all, auto, at: Date.now() });
/** The same while the island Checks is open. When nothing was saved for this project, or it is a teammate's code, the island shows what would run and waits. */
export const askHere = w => {
  // canopy.json may name the folder in another way, like ~/code: what the island asked testing.py is right then.
  const now = kept.checked.get()?.found?.[w.path]?.now ?? kept.config.get()?.tests?.[w.repo];
  if (now?.length && !waitsForYou(w) && !testsOf(w)?.running) ask(w, againAll(w));
};
/** What there is to check it with. In somebody else's work the commands come from your own checkout of the project: what their branch says is not for you to run. */
export async function suggest(w) {
  if (!waitsForYou(w)) return testTool("suggest", w.path);
  const home = worktrees().find(h => h.path === w.repo),
    { now, options } = await testTool("suggest", w.repo);
  return { now, options: isHome(home) && !waitsForYou(home) ? options : [] }; // while that one is on another branch, its files say what that branch wants
}
/** Saves them, for all of the repository. */
export const saveChecks = (w, list) =>
  testTool("set", waitsForYou(w) ? w.repo : w.path, JSON.stringify(list.map(({ folder, command }) => ({ folder, command }))));
/** Has the next look to be at everything? What a look at all of it found can only be fixed for another one. */
export const againAll = w => Boolean(testsOf(w)?.all && testsOf(w).state !== "passed");
/** Checks a worktree once by itself, when its chat is done with what it was asked to fix. Or not anymore. */
export function askAfter(w, on = true) {
  const { [w.path]: _was, ...others } = kept.recheck.get() ?? {};
  kept.recheck.set(on ? { ...others, [w.path]: { at: Date.now(), branch: w.branch } } : others);
}

export class Tests {
  init(_props, cx) {
    holdKeys(this, cx);
    this.rows = [];
    this.options = null;
    this.now = [];
    this.error = null;
    this.menu = false;
    this.output = null;
    this.show = props()?.show ?? null; // from the island, for only this: "commands" or "output"
    this.editing = this.show === "commands";
    if (checking()) return;
    if (this.show === "output") this.call(cx, () => this.read());
    else this.look(cx);
    cx.timer.every(500, cx => cx.notify());
  }
  close() {
    closeOverlay(props().overlay);
  }

  /** The commands in use, and what the project's own files suggest. Nothing runs before you say so. */
  look(cx) {
    cx.spawn(async cx => {
      try {
        const here = () => worktrees().find(w => w.path === props().path),
          { now, options } = await suggest(here() ?? { path: props().path }),
          w = here(); // whose work it is may have become known meanwhile
        this.now = now;
        this.options = options;
        if (props().go && now.length && w && !testsOf(w) && !waitsForYou(w)) ask(w);
        this.rows = (now.length ? now : options.length ? options : [{ folder: "", command: "" }]).map(s => this.row(s));
      } catch (e) {
        this.lost = true; // nothing can be saved then: it would take away what was saved before
        this.error = String(e.message ?? e);
      }
      cx.notify();
    });
  }
  row({ folder, command }) {
    const row = {
      id: (this.made = (this.made ?? 0) + 1),
      folder: InputState.new({ placeholder: "folder", value: folder }),
      command: InputState.new({ placeholder: "A command that checks something", value: command }),
    };
    for (const input of [row.folder, row.command]) {
      input.on("focus", (_e, cx) => {
        this.typing = input;
        cx.notify();
      });
      input.on("blur", (_e, cx) => {
        if (this.typing === input) this.typing = null;
        cx.notify();
      });
    }
    return row;
  }
  save(w, cx, run) {
    if (this.busy) return;
    this.busy = true;
    this.error = null;
    cx.spawn(async cx => {
      try {
        const given = this.rows.map(r => ({ folder: r.folder.value(), command: r.command.value() })).filter(s => s.command.trim());
        await saveChecks(w, given);
        await readSettings();
        this.now = given;
        this.editing = false;
        if (run && given.length) ask(w);
        if (this.show) this.close(); // the island goes on with it
      } catch (e) {
        this.error = String(e.message ?? e);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }
  async read() {
    this.output = (await testTool("output", props().path)).text || "Nothing was printed.";
  }
  /** Runs one of the tool's modes, and shows here what went wrong. */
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

  /** What a run starts, so that nobody has to press the button to find out. */
  plan(all, t) {
    return v_flex()
      .gap(4)
      .pl(17)
      .child(
        div()
          .text_size(TEXT.body)
          .text_color(t.dim)
          .child(all ? "All of it, with:" : "What belongs to your changes, with:"),
      )
      .children(
        this.now.map(s =>
          div()
            .max_h(32)
            .overflow_hidden()
            .font_family(mono())
            .text_size(TEXT.small)
            .line_height("16px")
            .text_color(t.muted)
            .child(s.folder ? `${s.folder}: ${s.command}` : s.command),
        ),
      );
  }

  form(t) {
    return v_flex()
      .gap(10)
      .child(
        div()
          .text_size(TEXT.body)
          .line_height("18px")
          .text_color(t.dim)
          .child(
            this.options === null
              ? "Looking at how this project is checked…"
              : this.options.length
                ? "Types, lint, tests, or any command of yours that ends with an error when something is wrong. It counts for every worktree of this repository."
                : "Nothing in the project's files says how it is checked. Which command does it?",
          ),
      )
      .children(
        this.rows.map(r =>
          h_flex()
            .gap(6)
            .items_center()
            .child(field(`tests-folder-${r.id}`, r.folder, this.typing === r.folder, t).w(120))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .child(field(`tests-command-${r.id}`, r.command, this.typing === r.command, t)),
            )
            .child(
              closeX(`tests-drop-${r.id}`, 22, "Leave this one out", t, () => {
                this.rows = this.rows.filter(o => o !== r);
              }),
            ),
        ),
      )
      .child(
        press(
          h_flex()
            .id("tests-more")
            .h(24)
            .gap(6)
            .items_center()
            .text_size(TEXT.body)
            .text_color(t.muted)
            .hover(s => s.text_color(t.foreground))
            .child(icon("plus", 12, t.dim))
            .child("Add another command"),
          () => {
            this.rows.push(this.row({ folder: "", command: "" }));
          },
        ),
      )
      .child(
        div()
          .text_size(TEXT.small)
          .line_height("17px")
          .text_color(t.dim)
          .child(
            "$FILES stands for the test files that belong to your changes, $CHANGED for the changed files. Without either, everything runs. The folder is where the command starts; empty is the project's own.",
          ),
      );
  }

  failure(w, f, i, t) {
    const open = () => {
      openFile(w.path, f.file, "file", f.line);
      if (spaceOf(w)) run("space.select", { id: spaceOf(w).id });
      this.close();
    };
    const row = v_flex()
      .id(`failure-${i}`)
      .px(10)
      .py(8)
      .gap(4)
      .rounded(ROUND.control)
      .bg(t.background)
      .border_1()
      .border_color(t.input)
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(icon("x", 11, t.negative))
          .child(div().flex_1().min_w(0).truncate().text_size(TEXT.control).font_medium().child(f.name))
          .when(Boolean(f.file), el =>
            el.child(
              div()
                .flex_none()
                .text_size(TEXT.note)
                .text_color(t.dim)
                .child(`${f.file.split("/").pop()}${f.line ? `:${f.line}` : ""}`),
            ),
          ),
      )
      .when(Boolean(f.message), el =>
        el.child(
          div()
            .max_h(66)
            .overflow_hidden()
            .font_family(mono())
            .text_size(TEXT.note)
            .line_height("16px")
            .text_color(t.muted)
            .child(f.message.split("\n").slice(0, 4).join("\n")),
        ),
      );
    return f.file ? press(row.hover(s => s.border_color(t.accent)).tooltip(`Open ${f.file}`), open) : row;
  }

  /** What the last run came to: what failed, and what to know about it. */
  result(w, r, t) {
    const last = r.ran.filter(s => s.last),
      hints = new Set(r.ran.map(s => s.hint)),
      say = (text, ...more) =>
        h_flex()
          .flex_wrap()
          .gap(8)
          .items_center()
          .text_size(TEXT.body)
          .line_height("18px")
          .text_color(t.dim)
          .child(div().min_w(0).flex_shrink_1().child(text))
          .children(more);
    return v_flex()
      .gap(8)
      .when(r.state === "none", el => el.child(say("No check belongs to what this branch changed. You can still run all of them.")))
      .when(hints.has("stack"), el =>
        el.child(
          say(
            "Something that is needed for it isn't running, like a database.",
            ...(stackOf(w)
              ? [
                  press(div().id("tests-stack").text_color(t.accent).child("Open its app"), () => {
                    this.close();
                    openStack(w);
                  }),
                ]
              : []),
          ),
        ),
      )
      .when(hints.has("missing"), el =>
        el.child(say("Something isn't installed in this worktree. Install the project's dependencies here, then run them again.")),
      )
      .children(r.failures.map((f, i) => this.failure(w, f, i, t)))
      .children(
        last.map(s =>
          div()
            .p(10)
            .rounded(ROUND.control)
            .bg(t.background)
            .overflow_hidden()
            .font_family(mono())
            .text_size(TEXT.note)
            .line_height("16px")
            .text_color(t.muted)
            .child(s.last),
        ),
      )
      .when(r.alone.length > 0, el =>
        el.child(
          say(
            `No test is named after ${r.alone.length === 1 ? r.alone[0] : `${r.alone.length} of the changed files`}, so ${r.alone.length === 1 ? "it was" : "they were"} left out.`,
          )
            .id("tests-alone")
            .tooltip(r.alone.join("\n")),
        ),
      );
  }

  render() {
    const t = theme(),
      w = worktrees().find(w => w.path === props()?.path),
      color = w ? colorOf(w) : t.dim;
    const root = backdrop(this, "canopy-tests", t);
    if (!w) return root.child(gone("This worktree is gone.", t));
    const r = testsOf(w),
      [words, tone] = testState(r, w.stamp),
      closed = !spaceOf(w),
      only = this.show === "output",
      form = !only && !this.lost && this.options !== null && (!this.now.length || this.editing) && !r?.running,
      loading = !only && !this.lost && this.options === null,
      done = r && !r.running;
    const failed = done && r.state === "failed",
      error = this.error ?? r?.error;
    const main = (id, text, fn) => button(id, text, "main", t, fn),
      quiet = (id, text, fn) => button(id, text, "quiet", t, fn);
    const none = done && r.state === "none"; // to run the same again would find nothing again
    const lesser = [
      !r?.running && !none && { id: "tests-all", text: "Check everything", fn: () => ask(w, true) },
      none && { id: "tests-again", text: "Look again", fn: () => ask(w) },
      done && {
        id: "tests-output",
        text: this.output === null ? "Show the full output" : "Hide the output",
        fn: (_e, cx) => (this.output === null ? this.call(cx, () => this.read()) : (this.output = null)),
      },
      !r?.running && {
        id: "tests-edit",
        text: "Change commands",
        fn: () => {
          this.editing = true;
        },
      },
    ].filter(Boolean);
    return root.child(
      sheet(
        this,
        {
          id: "tests",
          mark: "mods/canopy/flask.svg",
          title: "Checks",
          w,
          color,
          tip: r?.running ? "Close. It goes on in the meantime." : "Close",
          rows: v_flex()
            .gap(12)
            .when(form || loading, el => el.child(this.form(t)))
            .when(!form && !loading && !only, el =>
              el.child(
                h_flex()
                  .gap(8)
                  .items_center()
                  .child(r?.running ? icon("spinner", 13, t.accent).spin(900) : dot(t[tone]))
                  .child(div().flex_1().min_w(0).truncate().child(words))
                  .when(Boolean(done && r.seconds), el => el.child(div().flex_none().text_size(TEXT.body).text_color(t.dim).child(`${r.seconds} s`))),
              ),
            )
            .when(!form && !loading && !done && !this.show, el => el.child(this.plan(r?.running && r.all, t)))
            .when(!form && !loading && Boolean(done) && this.output === null && !this.show, el => el.child(this.result(w, r, t)))
            .when(!form && this.output !== null, el =>
              el.child(
                div()
                  .p(10)
                  .rounded(ROUND.control)
                  .bg(t.background)
                  .font_family(mono())
                  .text_size(TEXT.note)
                  .line_height("16px")
                  .text_color(t.muted)
                  .child(this.output),
              ),
            )
            .when(!only && !r?.running && waitsForYou(w), el =>
              el.child(
                div()
                  .text_size(TEXT.small)
                  .text_color(t.muted)
                  .child(`This runs ${whoseIs(w)}'s code on your computer.`),
              ),
            )
            .when(Boolean(error), el => el.child(wrong(error, t))),
          foot: only
            ? null
            : h_flex()
                .when(!form && !loading && !r?.running, el =>
                  el.child(
                    otherOptions(
                      "tests-options",
                      lesser,
                      this.menu,
                      (open, cx) => {
                        this.menu = open;
                        cx.notify();
                      },
                      t,
                    ),
                  ),
                )
                .child(div().flex_1())
                .when(form && this.now.length > 0, el =>
                  el.child(
                    quiet("tests-back", "Cancel", (_e, cx) => {
                      if (this.show) return this.close();
                      this.editing = false;
                      this.error = null;
                      this.look(cx);
                    }),
                  ),
                )
                .when(form, el => el.child(main("tests-save", this.now.length ? "Save" : "Save and run", (_e, cx) => this.save(w, cx, !this.now.length))))
                .when(Boolean(failed) && !form, el =>
                  el.child(
                    button(
                      "tests-ask",
                      `Ask ${agentName()} to fix`,
                      "soft",
                      t,
                      () => {
                        if (closed) openWorktree(w);
                        else
                          askAgent(
                            w,
                            askAbout(
                              rowsOf({ r }).filter(x => x.now === "broken"),
                              prOf(w),
                              r.ran.filter(s => !s.ok),
                              { theirs: waitsForYou(w) },
                            ),
                          );
                        this.close();
                      },
                      { color: agentOf().color },
                    ),
                  ),
                )
                .when(!form && !loading && !r?.running, el =>
                  el.child(
                    main("tests-run", none ? "Check everything" : r ? "Check again" : "Check now", () => {
                      this.output = null;
                      ask(w, none || againAll(w));
                    }),
                  ),
                )
                .when(Boolean(r?.running), el =>
                  el.child(button("tests-stop", "Stop", "danger", t, (_e, cx) => this.call(cx, () => testTool("stop", w.path)))),
                ),
        },
        t,
      ),
    );
  }
}
