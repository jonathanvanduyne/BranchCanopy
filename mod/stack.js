// The dev stack of a worktree: is it up, start it in a tab where you can watch it, open the app, and which commands do that.
import { div } from "gpui-kit";
import { InputState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, notify, props, run, spaces } from "herdr";
import { button, option, otherOptions } from "./button.js";
import { dot } from "./chip.js";
import { closeTab } from "./close.js";
import { colorOf, icon, openUrl, openWorktree, press, readSettings, report, spaceOf, stackOf, tool, worktrees } from "./data.js";
import { backdrop, gone, sheet } from "./dialog.js";
import { holdKeys } from "./keys.js";
import { field, labeled } from "./field.js";
import { kept } from "./kept.js";
import { wrong } from "./notice.js";
import { item } from "./row.js";
import { serve } from "./serve.js";
import { SPACE, TEXT } from "./sizes.js";
import { theme } from "./theme.js";

/** [key, name, what stands in it while it is empty]. The first ones run the app, the last three are extras. */
const FIELDS = [
  ["start", "Start", "The command that starts the app"],
  ["setup", "Set up, once in each worktree", "Optional, like npm install"],
  ["stop", "Stop", "Optional, if Ctrl+C isn't enough"],
  ["url", "Address of the app", "http://localhost:$CANOPY_PORT"],
  ["cleanup", "Delete its data", "Like docker compose -p $CANOPY_NAME down -v"],
  ["login", "Open it signed in", "Prints an address that opens the app signed in"],
  ["roles", "Roles, one button each", "Like admin, viewer"],
];
const EXTRAS = ["cleanup", "login", "roles"];
const WHY = {
  cleanup: "Adds Start with fresh data, and runs when you remove the worktree",
  login: "Adds a button that signs you in. The command gets the role in $CANOPY_ROLE",
};

export const stackTool = (...args) => tool("stack.py", args, 200000, { config: true });

/** A command as it runs in this worktree: with its own port and name in place of $CANOPY_…. */
export const plain = (command, s) => command.replace(/\$\{?(CANOPY_[A-Z]+)\}?/g, (all, name) => s.env?.[name] ?? all);

/** [words, theme color] for a stack. The tab that starts it is where its output shows. */
export function stackState(s, tab) {
  if (!s.set) return ["Set up the app", "neutral"];
  if (s.stopping) return ["Stopping…", "warning"];
  if (s.running) return ["Running", "positive"];
  if (s.taken) return ["Its address is taken by another worktree or program", "warning"];
  if (s.alive) return ["Starting, or waiting in its terminal", "warning"];
  return tab ? ["It ended. Its terminal shows why", "warning"] : ["Stopped", "neutral"];
}
/** The tab BranchCanopy started a worktree's stack in, while it is still there. */
export const stackTab = w => {
  const id = kept.stackTabs.get()?.[w.path];
  return (
    spaces()
      .flatMap(s => s.tabs)
      .find(tab => tab.id === id) ?? null
  );
};

/** False when there was nothing it could stop: it was started elsewhere, and has no stop command. */
export async function stopStack(w) {
  const tab = stackTab(w),
    command = Boolean(stackOf(w)?.stop);
  if (tab) await closeTab(tab);
  const { [w.path]: _gone, ...tabs } = kept.stackTabs.get() ?? {};
  kept.stackTabs.set(tabs);
  if (command) await stackTool("stop", w.path);
  kept.stacksAsk.set(Date.now());
  return Boolean(tab) || command;
}
/** Runs a worktree's cleanup command. Throws what may be left behind when that fails. */
export async function cleanStack(w) {
  try {
    await stackTool("cleanup", w.path);
  } catch (e) {
    throw new Error(`${UNCLEAN}: ${e.message ?? e}. Its database, containers or volumes may still be there. Nothing was removed.`);
  }
}
/** How that error begins, for the dialog that offers to go on without it. */
export const UNCLEAN = "Its cleanup command failed";
/** Asks the header, which is always there, to stop a worktree's app: the menu or the dialog that asks may be gone before it has ended. */
export const askStop = w => kept.stopAsk.set({ path: w.path, at: Date.now() });
/** Looks which dev stacks run. */
export async function readStacks() {
  const now = await stackTool("state");
  kept.stacks.set(now);
  return now;
}
/** When BranchCanopy opens: what was being stopped then isn't anymore. */
export const forgetStops = () => kept.stops.set({});
/** How stopping it goes or went: { busy } or { error, at }, or null. */
export const stopOf = w => kept.stops.get()?.[w?.path] ?? null;
/** Stops it, and makes sure of it. `pause`: waits so many milliseconds. Throws what to do when it still runs. */
export async function stopForSure(w, pause) {
  const put = how => {
    const { [w.path]: _before, ...rest } = kept.stops.get() ?? {};
    kept.stops.set(how ? { ...rest, [w.path]: how } : rest);
  };
  put({ busy: true });
  try {
    if (!(await stopStack(w))) throw new Error("It was started outside BranchCanopy, and this project has no stop command. Stop it where you started it.");
    let s = null;
    for (const until = Date.now() + 8000; ; await pause(500)) {
      // it may take a moment to let go of its address
      s = (await readStacks()).stacks[w.path];
      if (!s?.running || Date.now() >= until) break;
    }
    if (s?.running)
      throw new Error(`Something still answers at ${s.url}. If the app runs in the background, it needs a stop command, under “Change commands”.`);
    put(null);
  } catch (e) {
    put({ error: String(e.message ?? e), at: Date.now() });
    throw e;
  }
}
/** The same, and tells how it went: its dialog may be closed by then. */
export async function stopAndTell(w, pause) {
  try {
    await stopForSure(w, pause);
    notify({ title: "The app is stopped", body: w.branch, level: "success", timeout: 5000 });
  } catch (e) {
    report("The app wasn't stopped", e, w);
    notify({ title: "The app wasn't stopped", body: String(e.message ?? e), level: "warning", timeout: 15000 });
  }
}

/** Starts a worktree's app in a tab of its own. `focus`: whether to show that. */
export async function startStack(w, cx, focus) {
  const look = async () => (await readStacks()).stacks[w.path];
  if ((await look())?.alive) throw new Error("It is already starting.");
  await serve(w, stackTab(w), cx, focus);
  await look();
}

export class Stack {
  init(_props, cx) {
    holdKeys(this, cx);
    this.error = null;
    this.options = null;
    this.menu = false;
    this.since = Date.now();
    this.inputs = Object.fromEntries(FIELDS.map(([key, , hint]) => [key, InputState.new({ placeholder: hint, value: "" })]));
    for (const [key, input] of Object.entries(this.inputs)) {
      input.on("focus", (_e, cx) => {
        this.typing = key;
        cx.notify();
      });
      input.on("blur", (_e, cx) => {
        if (this.typing === key) this.typing = null;
        cx.notify();
      });
    }
    if (checking()) return;
    kept.stacksAsk.set(Date.now());
    this.suggest(cx);
    cx.timer.every(1000, cx => cx.notify());
  }
  close() {
    closeOverlay(props().overlay);
  }

  /** The commands in use, or else the likeliest ones that the project's own files suggest. Nothing runs before you say so. */
  suggest(cx) {
    cx.spawn(async cx => {
      try {
        const { now, options } = await stackTool("suggest", props().path);
        this.options = options;
        this.fill(now ?? options[0] ?? {});
        const w = props().go && worktrees().find(w => w.path === props().path);
        if (now && w && spaceOf(w) && !stackOf(w)?.running && !stackOf(w)?.alive) this.start(w, cx);
      } catch (e) {
        this.options = [];
        this.error = String(e.message ?? e);
      }
      cx.notify();
    });
  }
  fill(spec) {
    for (const [key, input] of Object.entries(this.inputs)) input.set_value(spec[key] ?? "");
    this.extras = EXTRAS.some(key => spec[key]); // folded away while there are none
  }
  save(w, cx, start) {
    if (this.busy) return;
    this.busy = "Saving";
    this.error = null;
    cx.spawn(async cx => {
      try {
        await stackTool("set", w.path, JSON.stringify(Object.fromEntries(Object.entries(this.inputs).map(([key, input]) => [key, input.value()]))));
        await readSettings();
        await readStacks();
        this.editing = false;
        this.busy = null;
        if (start) this.start(w, cx);
      } catch (e) {
        this.error = String(e.message ?? e);
      } finally {
        if (this.busy === "Saving") this.busy = null;
        cx.notify();
      }
    });
  }

  start(w, cx) {
    if (this.busy) return;
    this.busy = "Opening its terminal";
    this.error = null;
    cx.spawn(async cx => {
      try {
        await startStack(w, cx, true);
        this.close();
      } catch (e) {
        this.error = String(e.message ?? e);
      } finally {
        this.busy = null;
        cx.notify();
      }
    });
  }

  /** Opens the app signed in, as one of the project's roles if it has any. */
  signIn(w, role, cx) {
    if (this.busy) return;
    this.busy = "Signing in";
    this.error = null;
    cx.spawn(async cx => {
      try {
        const { url } = await stackTool("login", w.path, ...(role ? [role] : []));
        openUrl(cx, url);
        this.busy = null;
        this.close();
      } catch (e) {
        this.error = `Couldn't sign in: ${e.message ?? e}`;
      } finally {
        this.busy = null;
        cx.notify();
      }
    });
  }
  /** Stops the app, deletes its data with the project's own command, and starts it again, which sets it up anew. */
  renew(w, cx) {
    if (this.busy) return;
    this.busy = "Deleting its data";
    this.error = null;
    this.fresh = false;
    cx.spawn(async cx => {
      try {
        if (stackOf(w)?.running || stackOf(w)?.alive) await stopForSure(w, ms => cx.sleep(ms));
        await stackTool("cleanup", w.path);
        await readStacks();
        this.busy = null;
        this.start(w, cx);
      } catch (e) {
        this.error = `Its data wasn't deleted: ${e.message ?? e}`;
        this.busy = null;
      }
      cx.notify();
    });
  }

  /** What starts the app: suggestions to pick from, and the commands themselves to change. */
  form(s, color, t) {
    const now = this.inputs.start.value(),
      one = key => {
        const [, name] = FIELDS.find(f => f[0] === key);
        return labeled(name, field(`stack-${key}`, this.inputs[key], this.typing === key, t), t, WHY[key]);
      },
      beside = (...keys) =>
        h_flex()
          .gap(SPACE.roomy)
          .items_start()
          .children(keys.map(key => one(key).flex_1().min_w(0)));
    return v_flex()
      .gap(12)
      .child(
        div()
          .text_size(TEXT.body)
          .line_height("18px")
          .text_color(t.dim)
          .child(
            this.options === null
              ? "Looking at how this project starts…"
              : s.set
                ? "These commands run the app in every worktree of this repository."
                : this.options.length
                  ? "Found in the project's files. Check it, and change what isn't right. It counts for every worktree of this repository."
                  : "Nothing in the project's files says how it starts. Type its command. It counts for every worktree of this repository.",
          ),
      )
      .when(this.options?.length > 1, el =>
        el.child(
          h_flex()
            .flex_wrap()
            .gap(6)
            .children(
              this.options.map((o, i) =>
                option(`option-${i}`, o.label, o.start === now, color, t, (_e, cx) => {
                  this.fill(o);
                  cx.notify();
                }),
              ),
            ),
        ),
      )
      .child(one("start"))
      .child(one("setup"))
      .child(beside("url", "stop"))
      .child(div().text_size(TEXT.small).line_height("17px").text_color(t.dim).child("$CANOPY_PORT is a port that only this worktree gets."))
      .child(div().flex_none().h(1).bg(t.input))
      .child(
        press(
          h_flex()
            .id("stack-extras")
            .gap(SPACE.close)
            .items_center()
            .text_size(TEXT.control)
            .font_medium()
            .text_color(t.muted)
            .hover(s => s.text_color(t.foreground))
            .child(icon(this.extras ? "chevron-down" : "chevron-right", 12, t.muted))
            .child("Extras: fresh data and signing in"),
          () => {
            this.extras = !this.extras;
          },
        ),
      )
      .when(Boolean(this.extras), el => el.child(one("cleanup")).child(one("login")).child(one("roles")));
  }

  render() {
    const t = theme(),
      w = worktrees().find(w => w.path === props()?.path),
      s = w && stackOf(w),
      color = w ? colorOf(w) : t.dim;
    const root = backdrop(this, "canopy-stack", t);
    if (!s) return root.child(gone(w ? "Looking at its app…" : "This worktree is gone.", t));
    const tab = stackTab(w),
      closed = !spaceOf(w),
      [words, tone] = stackState(s, tab),
      up = s.running,
      asking = Boolean(this.fresh && s.cleanup && !this.busy && !s.stopping),
      form = !s.stopping && ((!up && !s.set) || this.editing);
    const terminal = () => {
      run("tab.select", { id: tab.id });
      this.close();
    };
    const open = () =>
      button(
        "stack-open",
        "Open app",
        "main",
        t,
        (_e, cx) => {
          openUrl(cx, s.url);
          this.close();
        },
        { on: up && !s.stopping, tip: s.stopping ? "It is stopping" : up ? null : "It opens once the app is up" },
      );
    const quiet = (id, text, fn) => button(id, text, "quiet", t, fn),
      main = (id, text, fn) => button(id, text, "main", t, fn);
    const start = closed ? "Open the worktree first" : s.setup ? "Set up and start" : tab ? "Start again" : "Start";
    const stop = stopOf(w),
      busy = s.stopping ? "Stopping" : this.busy,
      error = this.error ?? (stop?.at > this.since ? stop.error : null);
    const lesser = s.stopping
      ? []
      : [
          tab && { id: "stack-terminal", text: "Show its terminal", fn: terminal },
          !s.alive &&
            (!up || error) && {
              id: "stack-edit",
              text: "Change commands",
              fn: (_e, cx) => {
                this.editing = true;
                cx.notify();
              },
            },
          s.cleanup &&
            !closed && {
              id: "stack-fresh",
              text: "Start with fresh data…",
              danger: true,
              fn: (_e, cx) => {
                this.fresh = true;
                cx.notify();
              },
            },
          (up || (tab && (s.alive || s.stop)) || (s.taken && s.stop)) && {
            id: "stack-stop",
            text: "Stop",
            danger: true,
            fn: () => {
              this.error = null;
              askStop(w);
            },
          },
        ].filter(Boolean);
    return root.child(
      sheet(
        this,
        {
          id: "stack",
          mark: "server",
          title: "App",
          w,
          color,
          tip: up ? "Close. The app keeps running." : "Close",
          rows: v_flex()
            .gap(12)
            .when(!form || Boolean(busy), el =>
              el.child(
                h_flex()
                  .gap(8)
                  .items_center()
                  .child(busy ? icon("spinner", 13, t.accent).spin(900) : dot(t[tone]))
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .truncate()
                      .child(busy ? `${busy}…` : words),
                  )
                  .child(
                    div()
                      .flex_none()
                      .text_size(TEXT.body)
                      .text_color(t.dim)
                      .child(s.url.replace(/^https?:\/\//, "")),
                  ),
              ),
            )
            .when(form, el => el.child(this.form(s, color, t)))
            .when(!form && s.setup && !up, el =>
              el.child(
                div()
                  .text_size(TEXT.body)
                  .line_height("18px")
                  .text_color(t.dim)
                  .child("The first start also runs this repository's setup command. You see its output in a terminal tab."),
              ),
            )
            .when(!form && up && !busy && s.login && !asking, el =>
              el.child(
                h_flex()
                  .flex_wrap()
                  .gap(6)
                  .items_center()
                  .child(
                    div()
                      .text_size(TEXT.control)
                      .text_color(t.muted)
                      .child(s.roles.length ? "Open signed in as" : "Without typing a password"),
                  )
                  .children(
                    (s.roles.length ? s.roles : [null]).map(role =>
                      button(`stack-login-${role ?? "you"}`, role ?? "Open signed in", "quiet", t, (_e, cx) => this.signIn(w, role, cx)),
                    ),
                  ),
              ),
            )
            .when(asking, el =>
              el.child(
                item(
                  "server",
                  t.negative,
                  "Delete the data of this worktree's app?",
                  `It runs ${plain(s.cleanup, s)}. Then the app is set up and started again.`,
                  t,
                ),
              ),
            )
            .when(Boolean(error), el => el.child(wrong(error ?? "", t))),
          foot: asking
            ? h_flex()
                .child(div().flex_1())
                .child(quiet("stack-fresh-no", "Keep its data", () => (this.fresh = false)))
                .child(button("stack-fresh-go", "Delete it and start", "destroy", t, (_e, cx) => this.renew(w, cx)))
            : h_flex()
                .when(!form, el =>
                  el.child(
                    otherOptions(
                      "stack-options",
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
                .when(form && s.set, el =>
                  el.child(
                    quiet("stack-back", "Cancel", (_e, cx) => {
                      this.editing = false;
                      this.error = null;
                      this.suggest(cx);
                    }),
                  ),
                )
                .when(form, el => el.child(main("stack-save", s.set || closed ? "Save" : "Save and start", (_e, cx) => this.save(w, cx, !s.set && !closed))))
                .when(!form && (up || s.alive || s.stopping), el => el.child(open()))
                .when(!form && !up && !s.alive && !s.stopping, el =>
                  el.child(
                    main("stack-start", start, (_e, cx) => {
                      if (closed) {
                        this.close();
                        openWorktree(w);
                      } else this.start(w, cx);
                    }),
                  ),
                ),
        },
        t,
      ),
    );
  }
}
