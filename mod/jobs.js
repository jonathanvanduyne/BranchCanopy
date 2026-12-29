// The slow things: making, opening and removing a worktree. One at a time, run by the strip, which is always there;
// what is going on is shared as `canopy.job`, and every dialog and card only shows that.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, closeOverlay, notify, panes, props, readTextFile, run, setShared, shared, spaces, terminals, theme } from "herdr";
import { TINT } from "./colors.js";
import { AGENTS, DATA, agentName, argv, busy, colorOf, holding, icon, job, press, programName, report, served, spaceOf, stackOf, tool, unsafe, warnUnsafe, worktrees } from "./data.js";
import { endPrograms, terminalsOf } from "./close.js";
import { stopStack } from "./stack.js";
import { timeline } from "./timeline.js";

export const ask = (...args) => tool("worktree.py", args, 600000, { config: true, data: false });

/** The spaces that were made in a worktree. One that only walked into it is somebody else's. */
export const madeIn = (path, all = worktrees()) => spaces().filter(s => !s.machine && holding(s.folder, all)?.path === path);

export class Jobs {
  constructor(reread) { this.reread = reread; this.mine = null; }

  tick(cx) {
    const j = job();
    if (!busy() || j.id === this.mine) return;
    // Not started by this copy: it was running when BranchCanopy was reloaded or Herdr quit.
    if (j.state === "running" || Date.now() - j.at > 10000) return this.fail(j, "This was interrupted. Try it again.");
    this.mine = j.id;
    setShared("canopy.job", { ...j, state: "running" });
    cx.spawn(async cx => {
      try { await this[j.kind](j, cx); setShared("canopy.job", null); }
      catch (e) { this.fail(job() ?? j, String(e.message ?? e), e.made); }
    });
  }

  fail({ argv: _prompt, ...j }, error, made = null) {
    setShared("canopy.job", { ...j, state: "failed", error, made });
    report(`Couldn't ${j.kind} ${j.name ?? "the worktree"}`, error, worktrees().find(w => w.path === j.path));
  }

  say(step) {
    const j = job();
    if (step && j.steps.at(-1) !== step) setShared("canopy.job", { ...j, steps: [...j.steps, step], times: [...(j.times ?? []), Date.now()] });
  }

  async create(j, cx) {
    // worktree.py writes the step it is at next to its data.
    const file = `${DATA()}/step`, before = await readTextFile(file).catch(() => null);
    let over = false, moved = false;
    this.say("Getting the latest");
    const work = ask("create", j.repo, j.branch, ...(j.existing ? ["existing"] : [])).finally(() => { over = true; });
    work.catch(() => null);
    while (!over) {
      await cx.sleep(200);
      const step = await readTextFile(file).catch(() => null);
      moved ||= step !== before || step === "Getting the latest"; // what the last run left there says nothing
      if (moved && !over) this.say(step);
    }
    const made = await work;
    if (!made.pushed) {
      await this.reread(cx);
      throw Object.assign(new Error(`The worktree is ready, but the branch isn't pushed yet: ${made.error}`), { made: made.path });
    }
    if (made.behind) notify({ title: `${j.branch} isn't up to date`, body: made.behind, level: "warning", timeout: 20000 });
    await this.open({ ...j, path: made.path }, cx);
  }

  /** Over when the window shows it: the agent is up, and the files are listed. */
  async open(j, cx) {
    this.say(`Starting ${agentName()}`);
    await this.reread(cx); // so its card and color are there first
    const w = worktrees().find(w => w.path === j.path);
    if (!w) throw new Error("Its folder is no longer a worktree of this repository");
    setShared("canopy.job", { ...job(), path: j.path });
    const there = spaceOf(w), plain = Boolean(unsafe(w)) || !AGENTS[programName(argv()[0])]; // Herdr may not know another tool as an agent: then its terminal is all to wait for
    if (there) run("space.select", { id: there.id });
    else if (unsafe(w)) { run("space.new", { name: j.name, folder: j.path, focus: true }); warnUnsafe(w); }
    else run("space.new", { name: j.name, folder: j.path, argv: j.argv, focus: true });
    for (const until = Date.now() + 20000; Date.now() < until; await cx.sleep(150)) {
      const space = spaceOf(w), tabs = new Set(space?.tabs.map(t => t.id)), own = panes().filter(p => tabs.has(p.tab) && p.terminal);
      const up = agents().some(a => a.space === space?.id) || own.some(p => plain || p.program?.agent);
      if (up) this.say("Loading the files");
      if (up && plain && !there) served(space.id, own.map(p => p.terminal)); // else chat.js would open another one beside it
      if (up && shared("canopy.git")?.folder === j.path) return;
    }
    // A slow agent isn't an error: its terminal is on screen, and it may be asking something.
    if (!spaceOf(w)) throw new Error("Herdr didn't open a space for it");
  }

  async remove(j, cx) {
    this.say("Checking it once more");
    if ((await ask("inspect", j.repo, j.path)).seen !== j.seen) throw new Error("Something changed in this worktree since you looked. Check it again.");
    let left = false;
    if (!j.main && stackOf({ path: j.path })?.running) {
      this.say("Stopping its dev stack");
      left = await stopStack({ path: j.path }) === false;
    }
    const open = madeIn(j.path);
    if (open.length) {
      this.say("Closing its chats and terminals");
      const tabs = open.flatMap(s => s.tabs), theirs = new Set(terminalsOf(tabs).map(p => p.terminal));
      await endPrograms(tabs);
      for (const s of open) run("space.close", { id: s.id, confirmed: true });
      for (const until = Date.now() + 8000; madeIn(j.path).length && Date.now() < until;) await cx.sleep(100);
      if (madeIn(j.path).length) throw new Error("Its terminals didn't close, so nothing was removed");
      // The space goes first, its programs a moment later. Windows deletes no folder that one of them is still in.
      for (const until = Date.now() + 8000; terminals().some(x => x.state === "live" && theirs.has(x.address)) && Date.now() < until;) await cx.sleep(50);
    }
    this.say(j.main ? `Switching to ${j.to}` : "Deleting the folder");
    const done = await ask("remove", j.repo, j.path, j.seen, j.discard ? "1" : "0", j.drop ? "1" : "0");
    if (!j.main) {
      const { [j.path]: _free, ...colors } = shared("canopy.colors") ?? {};
      setShared("canopy.colors", colors);
    }
    await this.reread(cx);
    notify({
      title: j.main ? `The main checkout is on ${j.to}` : `Removed ${j.name}`, level: "success",
      body: [done.stashed && `Your changes are in the stash “${done.stashed}”.`, done.branch_deleted ? "The local branch is deleted too." : j.name && "The local branch is still there.", left && "Its dev stack wasn't started by BranchCanopy, so it may still run."].filter(Boolean).join(" "),
    });
  }
}

const ROW = 42, DOT = 22, LINE = ROW - DOT;
/** A job's steps from top to bottom. The line between them grows down as they are done. */
export function steps(job, t) {
  const all = timeline(job, agentName());
  return v_flex().flex_none().children(all.map(({ name, about, state, took }, n) => {
    const done = state === "done", now = state === "now", color = done ? t.done : now ? t.accent : t.input;
    return h_flex().h(n < all.length - 1 ? ROW : DOT + 10).gap(12).items_start()
      .child(v_flex().flex_none().w(DOT).items_center()
        .child(h_flex().w(DOT).h(DOT).items_center().justify_center().rounded(DOT / 2).border_1().border_color(color).bg(done ? t.done : now ? t.accent + TINT.soft : t.background).text_size(11).text_color(t.dim)
          .child(done ? icon("check", 13, t.chrome) : now ? icon("spinner", 14, t.accent).spin(900) : String(n + 1)))
        .when(n < all.length - 1, el => el.child(div().relative().w(2).h(LINE).bg(t.input)
          .child(div().id(`step-line-${n}`).absolute().top(0).left(0).w(2).h(done ? LINE : now ? LINE / 2 : 0).bg(color).transition("height", { duration: 400, easing: "ease-out" })))))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().h(DOT).gap(8).items_center().child(div().flex_1().min_w(0).truncate().text_size(now ? 13.5 : 12.5).when(now, el => el.font_semibold()).text_color(now ? t.foreground : done ? t.muted : t.dim).child(now ? `${name}…` : name))
          .when(took > 0, el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`${took} s`))))
        .when(now && Boolean(about), el => el.child(div().truncate().text_size(11.5).line_height("15px").text_color(t.dim).child(about))));
  }));
}

/** Says that nothing else can be clicked for now. It has to be seen: the rest of the window looks as always. */
const locked = t => h_flex().flex_none().px(12).py(10).gap(12).items_center().rounded(10).border_1().border_color(t.working + TINT.line).bg(t.working + TINT.soft)
  .child(h_flex().flex_none().w(32).h(32).items_center().justify_center().rounded(8).bg(t.working).child(icon("mods/canopy/lock.svg", 17, t.chrome)))
  .child(v_flex().flex_1().min_w(0).gap(1).child(div().text_size(13.5).font_bold().text_color(t.working).child("The window is locked"))
    .child(div().text_size(12).text_color(t.foreground).child("It unlocks by itself as soon as this is done")));

/** How far the job is, for the dialog that started it. */
export function progress(t) {
  const j = job();
  return v_flex().flex_none().gap(14).child(div().truncate().text_size(13).font_semibold().text_color(t.foreground).child(j?.name ?? "")).children(j ? [steps(j, t)] : []).child(locked(t));
}

/** The dialog over a worktree that is being opened. Gone when it's done. */
export class Progress {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    if (!props()?.overlay) return;
    this.handle.focus();
    this.id = job()?.id;
    cx.timer.every(150, () => { if (job()?.id !== this.id) this.close(); });
  }
  close() { closeOverlay(props().overlay); }
  render() {
    const t = theme(), j = job(), failed = j?.state === "failed", w = worktrees().find(w => w.path === j?.path);
    return v_flex().id("canopy-progress").track_focus(this.handle).size_full().p(18).gap(12).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (!busy() && e.key === "escape") this.close(); cx.stop_propagation(); })
      .child(h_flex().flex_none().gap(8).items_center().child(div().w(9).h(9).rounded(5).bg(w ? colorOf(w) : t.accent)).child(div().text_size(14).font_semibold().child(failed ? "Couldn't open it" : "Opening worktree")))
      .child(failed ? div().text_size(12).text_color(t.blocked).child(j.error ?? "") : progress(t))
      .when(failed, el => el.child(div().flex_1()).child(h_flex().justify_end().child(press(h_flex().id("progress-close").h(30).px(14).items_center().rounded(8).bg(t.raised).hover(s => s.bg(t.blocked + TINT.medium).text_color(t.blocked)).text_size(12.5).child("Close"), () => this.close()))));
  }
}
