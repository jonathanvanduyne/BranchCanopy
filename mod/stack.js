// The dev stack of a worktree: is it up, start it in a tab where you can watch it, open the app, and which commands do that.
import { div } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, exec, notify, props, readTextFile, run, setShared, shared, spaces, theme } from "herdr";
import { CONFIG, DATA, HERE, PYTHON, colorOf, icon, openUrl, openWorktree, press, spaceOf, stackOf, worktrees } from "./data.js";
import { closeTab } from "./close.js";

const FIELDS = [["start", "Start", "The command that starts the app"], ["setup", "Set up, once per worktree", "Optional, like npm install"], ["stop", "Stop", "Optional, if Ctrl+C isn't enough"], ["url", "Address", "http://localhost:$CANOPY_PORT"]];

export async function stackTool(mode, ...args) {
  const r = await exec(PYTHON, [`${HERE()}/stack.py`, mode, CONFIG(), DATA(), ...args], { timeout: 200000 });
  if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || "That didn't work");
  return JSON.parse(r.stdout);
}

/** [words, theme color] for a stack. The tab that starts it is where its output shows. */
export function stackState(s, tab) {
  if (!s.set) return ["Set up its dev stack", "dim"];
  if (s.running) return ["Running", "done"];
  if (s.taken) return ["Its address is taken by another worktree or program", "working"];
  return tab ? ["Starting, or waiting in its terminal", "working"] : ["Stopped", "dim"];
}
/** The tab Canopy started a worktree's stack in, while it is still there. */
export const stackTab = w => { const id = shared("canopy.stackTabs")?.[w.path]; return spaces().flatMap(s => s.tabs).find(tab => tab.id === id) ?? null; };

/** False when there was nothing it could stop: it was started elsewhere, and has no stop command. */
export async function stopStack(w) {
  const tab = stackTab(w), command = Boolean(stackOf(w)?.stop);
  if (tab) await closeTab(tab);
  const { [w.path]: _gone, ...tabs } = shared("canopy.stackTabs") ?? {};
  setShared("canopy.stackTabs", tabs);
  if (command) await stackTool("stop", w.path);
  setShared("canopy.stacksAsk", Date.now());
  return Boolean(tab) || command;
}

export class Stack {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.error = null; this.options = null;
    this.inputs = Object.fromEntries(FIELDS.map(([key, , hint]) => [key, InputState.new({ placeholder: hint, value: "" })]));
    for (const [key, input] of Object.entries(this.inputs)) {
      input.on("focus", (_e, cx) => { this.typing = key; cx.notify(); });
      input.on("blur", (_e, cx) => { if (this.typing === key) this.typing = null; cx.notify(); });
    }
    if (checking()) return;
    this.handle.focus();
    setShared("canopy.stacksAsk", Date.now());
    this.suggest(cx);
    cx.timer.every(1000, cx => cx.notify());
  }
  close() { closeOverlay(props().overlay); }

  /** The commands in use, or else the likeliest ones that the project's own files suggest. Nothing runs before you say so. */
  suggest(cx) {
    cx.spawn(async cx => {
      try {
        const { now, options } = await stackTool("suggest", props().path);
        this.options = options;
        this.fill(now ?? options[0] ?? {});
      } catch (e) { this.options = []; this.error = String(e.message ?? e); }
      cx.notify();
    });
  }
  fill(spec) { for (const [key, input] of Object.entries(this.inputs)) input.set_value(spec[key] ?? ""); }
  save(w, cx, start) {
    if (this.busy) return;
    this.busy = "Saving"; this.error = null;
    cx.spawn(async cx => {
      try {
        await stackTool("set", w.path, JSON.stringify(Object.fromEntries(Object.entries(this.inputs).map(([key, input]) => [key, input.value()]))));
        setShared("canopy.config", JSON.parse(await readTextFile(CONFIG())));
        setShared("canopy.stacks", await stackTool("state"));
        this.editing = false; this.busy = null;
        if (start) this.start(w, cx);
      } catch (e) { this.error = String(e.message ?? e); }
      finally { if (this.busy === "Saving") this.busy = null; cx.notify(); }
    });
  }

  start(w, cx) {
    if (this.busy) return;
    this.busy = "Opening its terminal"; this.error = null;
    cx.spawn(async cx => {
      try {
        const space = spaceOf(w), had = stackTab(w), known = new Set(spaces().flatMap(s => s.tabs).map(tab => tab.id));
        if (had) { run("tab.select", { id: had.id }); return this.close(); }
        // Its own shell: when a step fails, what it said stays on screen.
        const argv = [PYTHON, `${HERE()}/stack.py`, "run", CONFIG(), DATA(), w.path];
        await run("tab.new", { space: space.id, name: "Dev stack", folder: w.path, argv, focus: true });
        for (const until = Date.now() + 5000; Date.now() < until; await cx.sleep(100)) {
          const tab = spaces().flatMap(s => s.tabs).find(tab => !known.has(tab.id) && tab.name === "Dev stack");
          if (tab) { setShared("canopy.stackTabs", { ...(shared("canopy.stackTabs") ?? {}), [w.path]: tab.id }); break; }
        }
        this.close();
      } catch (e) { this.error = String(e.message ?? e); }
      finally { this.busy = null; cx.notify(); }
    });
  }

  stop(w, cx) {
    if (this.busy) return;
    this.busy = "Stopping"; this.error = null;
    cx.spawn(async cx => {
      try { await stopStack(w); notify({ title: "Dev stack stopped", body: w.branch, level: "success" }); }
      catch (e) { this.error = String(e.message ?? e); }
      finally { this.busy = null; cx.notify(); }
    });
  }

  /** What starts the app: suggestions to pick from, and the commands themselves to change. */
  form(s, color, t) {
    const now = this.inputs.start.value();
    return v_flex().gap(12)
      .child(div().text_size(12).line_height("18px").text_color(t.dim).child(this.options === null ? "Looking at how this project starts…" : this.options.length ? "Found in the project's files. Check it, and change what isn't right. It counts for every worktree of this repository." : "Nothing in the project's files says how it starts. Type its command. It counts for every worktree of this repository."))
      .when(this.options?.length > 1, el => el.child(h_flex().flex_wrap().gap(6).children(this.options.map((o, i) => press(h_flex().id(`option-${i}`).h(24).px(9).items_center().rounded(6).text_size(12).border_1()
        .border_color(o.start === now ? color : t.input).bg(o.start === now ? color + "26" : t.background).text_color(o.start === now ? t.foreground : t.muted).child(o.label), (_e, cx) => { this.fill(o); cx.notify(); })))))
      .children(FIELDS.map(([key, name]) => v_flex().gap(5).child(div().text_size(11.5).font_medium().text_color(t.muted).child(name))
        .child(div().id(`stack-${key}`).flex_none().h(32).px(10).rounded(8).bg(t.background).border_1().border_color(this.typing === key ? t.accent : t.input).text_size(12.5).text_color(t.foreground).cursor_text().child(Input.new(this.inputs[key]).h_full()))))
      .child(div().text_size(11.5).line_height("17px").text_color(t.dim).child("$CANOPY_PORT is a port that only this worktree gets. The address is where the app answers once it runs."));
  }

  render() {
    const t = theme(), w = worktrees().find(w => w.path === props()?.path), s = w && stackOf(w), color = w ? colorOf(w) : t.dim;
    const root = v_flex().id("canopy-stack").track_focus(this.handle).size_full().p(16).justify_center().text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") this.close(); cx.stop_propagation(); });
    if (!s) return root.child(div().p(16).rounded(12).bg(t.popover).text_color(t.dim).child(w ? "Looking at its dev stack…" : "This worktree is gone."));
    const tab = stackTab(w), closed = !spaceOf(w), [words, tone] = stackState(s, tab), up = s.running, form = !up && (!s.set || this.editing);
    const button = (id, text, bg, fg, line, fn) => press(h_flex().id(id).flex_none().h(30).px(14).items_center().rounded(8).text_size(12.5).font_medium().bg(bg).text_color(fg).border_1().border_color(line).hover(s => s.opacity(0.85)).child(text), fn);
    const quiet = (id, text, fn) => button(id, text, t.raised, t.foreground, t.input, fn), main = (id, text, fn) => button(id, text, t.solid, t.solid_foreground, t.solid, fn);
    const start = closed ? "Open the worktree first" : tab ? "Show its terminal" : s.setup ? "Set up and start" : "Start";
    return root.child(v_flex().w_full().max_h_full().overflow_hidden().rounded(12).border_2().border_color(color).bg(t.popover).shadow_lg()
      .child(h_flex().flex_none().h(48).pl(16).pr(10).gap(10).items_center().bg(color + "14").border_b(1).border_color(color + "40")
        .child(icon("server", 15, color)).child(div().flex_none().text_size(14).font_semibold().child("Dev stack"))
        .child(h_flex().min_w(0).flex_shrink_1().h(24).px(9).items_center().rounded(6).overflow_hidden().bg(color + "33").child(div().min_w(0).truncate().text_size(13).font_semibold().child(w.branch ?? "detached HEAD")))
        .child(div().flex_1())
        .child(press(h_flex().id("stack-close").flex_none().w(28).h(28).items_center().justify_center().rounded(7).hover(s => s.bg(t.hover)).tooltip(up ? "Close. The dev stack keeps running." : "Close").child(icon("x", 15, t.muted)), () => this.close())))
      .child(div().id("stack-body").min_h(0).flex_shrink_1().overflow_y_scroll().child(v_flex().p(16).gap(12)
        .when(!form || Boolean(this.busy), el => el.child(h_flex().gap(8).items_center().child(this.busy ? icon("spinner", 13, t.accent).spin(900) : div().w(9).h(9).flex_none().rounded(5).bg(t[tone])).child(div().flex_1().min_w(0).truncate().child(this.busy ? `${this.busy}…` : words))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(s.url.replace(/^https?:\/\//, "")))))
        .when(form, el => el.child(this.form(s, color, t)))
        .when(!form && s.setup && !up, el => el.child(div().text_size(12).line_height("18px").text_color(t.dim).child("The first start also runs this repository's setup command. You see its output in a terminal tab.")))
        .when(up && Boolean(tab), el => el.child(div().text_size(12).line_height("18px").text_color(t.dim).child("To stop it, press Ctrl+C in its “Dev stack” tab.")))
        .when(Boolean(this.error), el => el.child(div().max_h(54).overflow_hidden().px(10).py(8).rounded(8).bg(t.blocked + "1A").text_size(12).text_color(t.blocked).child(this.error)))))
      .child(h_flex().flex_none().px(16).py(12).gap(8).justify_end().border_t(1).border_color(t.input).bg(t.chrome)
        .when(!form && !up && (Boolean(tab) || s.taken && s.stop), el => el.child(button("stack-stop", "Stop", t.chrome, t.blocked, t.blocked + "88", (_e, cx) => this.stop(w, cx))))
        .when(!form && !up && !tab, el => el.child(quiet("stack-edit", "Change commands", (_e, cx) => { this.editing = true; cx.notify(); })))
        .child(div().flex_1())
        .when(form && s.set, el => el.child(quiet("stack-back", "Cancel", (_e, cx) => { this.editing = false; this.error = null; this.suggest(cx); })))
        .when(form, el => el.child(main("stack-save", s.set || closed ? "Save" : "Save and start", (_e, cx) => this.save(w, cx, !s.set && !closed))))
        .when(!form && up, el => el.child(main("stack-open", "Open the app", () => { openUrl(s.url); this.close(); })))
        .when(!form && !up, el => el.child(main("stack-start", start, (_e, cx) => { if (closed) { this.close(); openWorktree(w); } else this.start(w, cx); })))));
  }
}
