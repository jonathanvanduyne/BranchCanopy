// The dev stack of a worktree: is it up, start it in a tab where you can watch it, stop it, open the app.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, exec, notify, props, run, setShared, shared, spaces, theme } from "herdr";
import { CONFIG, DATA, HERE, PYTHON, colorOf, icon, openUrl, openWorktree, press, spaceOf, stackOf, worktrees } from "./data.js";

export async function stackTool(mode, ...args) {
  const r = await exec(PYTHON, [`${HERE()}/stack.py`, mode, CONFIG(), DATA(), ...args], { timeout: 200000 });
  if (r.code !== 0) throw new Error(r.stderr.trim().split("\n").pop() || "That didn't work");
  return JSON.parse(r.stdout);
}

/** [words, theme color] for a stack. The tab that starts it is where its output shows. */
export function stackState(s, tab) {
  if (s.running) return ["Running", "done"];
  return tab ? ["Starting, or waiting in its terminal", "working"] : ["Stopped", "dim"];
}
/** The tab Canopy started a worktree's stack in, while it is still there. */
export const stackTab = w => { const id = shared("canopy.stackTabs")?.[w.path]; return spaces().flatMap(s => s.tabs).find(tab => tab.id === id) ?? null; };

export async function stopStack(w) {
  const tab = stackTab(w);
  if (tab) run("tab.close", { id: tab.id, confirmed: true });
  const { [w.path]: _gone, ...tabs } = shared("canopy.stackTabs") ?? {};
  setShared("canopy.stackTabs", tabs);
  if (stackOf(w)?.stop) await stackTool("stop", w.path);
  setShared("canopy.stacksAsk", Date.now());
}

export class Stack {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.error = null;
    if (checking()) return;
    this.handle.focus();
    setShared("canopy.stacksAsk", Date.now());
    cx.timer.every(1000, cx => cx.notify());
  }
  close() { closeOverlay(props().overlay); }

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

  render() {
    const t = theme(), w = worktrees().find(w => w.path === props()?.path), s = w && stackOf(w), color = w ? colorOf(w) : t.dim;
    const root = v_flex().id("canopy-stack").track_focus(this.handle).size_full().p(16).justify_center().text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") this.close(); cx.stop_propagation(); });
    if (!s) return root.child(div().p(16).rounded(12).bg(t.popover).text_color(t.dim).child("This worktree has no dev stack."));
    const tab = stackTab(w), closed = !spaceOf(w), [words, tone] = stackState(s, tab), up = s.running, first = s.setup;
    const button = (id, text, bg, fg, line, fn) => press(h_flex().id(id).flex_none().h(30).px(14).items_center().rounded(8).text_size(12.5).font_medium().bg(bg).text_color(fg).border_1().border_color(line).hover(s => s.opacity(0.85)).child(text), fn);
    return root.child(v_flex().w_full().max_h_full().overflow_hidden().rounded(12).border_2().border_color(color).bg(t.popover).shadow_lg()
      .child(h_flex().flex_none().h(48).px(16).gap(10).items_center().bg(color + "14").border_b(1).border_color(color + "40")
        .child(icon("server", 15, color)).child(div().flex_none().text_size(14).font_semibold().child("Dev stack"))
        .child(h_flex().min_w(0).flex_shrink_1().h(24).px(9).items_center().rounded(6).overflow_hidden().bg(color + "33").child(div().min_w(0).truncate().text_size(13).font_semibold().child(w.branch ?? "detached HEAD"))))
      .child(div().id("stack-body").min_h(0).flex_shrink_1().overflow_y_scroll().child(v_flex().p(16).gap(12)
        .child(h_flex().gap(8).items_center().child(this.busy ? icon("spinner", 13, t.accent).spin(900) : div().w(9).h(9).flex_none().rounded(5).bg(t[tone])).child(div().flex_1().min_w(0).truncate().child(this.busy ? `${this.busy}…` : words))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(s.url.replace(/^https?:\/\//, ""))))
        .when(first && !up, el => el.child(div().text_size(12).line_height("18px").text_color(t.dim).child("The first start also runs this repository's setup command. You see its output in a terminal tab.")))
        .when(Boolean(this.error), el => el.child(div().max_h(54).overflow_hidden().px(10).py(8).rounded(8).bg(t.blocked + "1A").text_size(12).text_color(t.blocked).child(this.error)))))
      .child(h_flex().flex_none().px(16).py(12).gap(8).justify_end().border_t(1).border_color(t.input).bg(t.chrome)
        .when(up || Boolean(tab), el => el.child(button("stack-stop", "Stop", t.chrome, t.blocked, t.blocked + "88", (_e, cx) => this.stop(w, cx)))).child(div().flex_1())
        .child(button("stack-close", "Close", t.raised, t.foreground, t.input, () => this.close()))
        .when(up, el => el.child(button("stack-open", "Open the app", t.solid, t.solid_foreground, t.solid, () => { openUrl(s.url); this.close(); })))
        .when(!up, el => el.child(button("stack-start", closed ? "Open the worktree first" : tab ? "Show its terminal" : first ? "Set up and start" : "Start", t.solid, t.solid_foreground, t.solid, (_e, cx) => { if (closed) { this.close(); openWorktree(w); } else this.start(w, cx); })))));
  }
}
