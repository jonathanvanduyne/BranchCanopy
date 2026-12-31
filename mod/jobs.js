// The slow things: making, opening and removing a worktree. One at a time, run by the strip, which is always there;
// what is going on is shared as `kept.job`, and every dialog and card only shows that.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, notify, panes, props, readTextFile, run, spaces, terminals, writeTextFile } from "herdr";
import { button, closeX } from "./button.js";
import { dot } from "./chip.js";
import { endPrograms, terminalsOf } from "./close.js";
import {
  DATA,
  agentName,
  argv,
  busy,
  cancelJob,
  chatToOpen,
  colorOf,
  forgetColor,
  holding,
  job,
  keepWords,
  keepUnsent,
  openAgain,
  report,
  resume,
  served,
  spaceOf,
  stackOf,
  startOpening,
  tool,
  unsafe,
  unsent,
  waitsForYou,
  warnUnsafe,
  worktrees,
} from "./data.js";
import { kept } from "./kept.js";
import { locked, wrong } from "./notice.js";
import { TEXT } from "./sizes.js";
import { leaveHome } from "./home.js";
import { cleanStack, stopStack } from "./stack.js";
import { steps } from "./steps.js";
import { heard } from "./talks.js";
import { theme } from "./theme.js";

export const ask = (...args) => tool("worktree.py", args, 600000, { config: true, data: false });

/** The spaces that were made in a worktree. One that only walked into it is somebody else's. */
export const madeIn = (path, all = worktrees()) => spaces().filter(s => !s.machine && holding(s.folder, all)?.path === path);

/** The × of a worktree that is being made. */
export const cancelX = (size, t) =>
  job()?.kind === "create" && !job().cancel ? closeX("job-cancel", size, "Cancel, and take back what was made so far", t, cancelJob, true) : null;

const CANCELLED = Symbol("cancelled");
/** Stops a job here if you cancelled it. */
const goesOn = () => {
  if (job()?.cancel) throw CANCELLED;
};

export class Jobs {
  constructor(reread) {
    this.reread = reread;
    this.mine = null;
    this.openAsked = kept.openAsk.get()?.at; // what was asked for before isn't done now
  }

  /** Looks for an earlier chat in the worktree that somebody asked to open, then opens it. A second click meanwhile does nothing. */
  opens(cx) {
    const asked = kept.openAsk.get();
    if (!asked || asked.at === this.openAsked) return;
    this.openAsked = asked.at;
    const w = worktrees().find(w => w.path === asked.path);
    if (!w || this.looking || busy()) return;
    this.looking = true;
    cx.spawn(async () => {
      try {
        const chat = await chatToOpen(w, chat => openAgain(w, chat));
        if (chat !== undefined) startOpening(w, chat ? resume(chat) : argv());
      } finally {
        this.looking = false;
      }
    });
  }

  tick(cx) {
    this.opens(cx);
    const j = job();
    if (!busy() || j.id === this.mine) return;
    // Not started by this copy: it was running when BranchCanopy was reloaded or Herdr quit.
    if (j.state === "running" || Date.now() - j.at > 10000) return this.fail(j, "This was interrupted. Try it again.");
    this.mine = j.id;
    kept.job.set({ ...j, state: "running" });
    cx.spawn(async cx => {
      try {
        await this[j.kind](j, cx);
        if (job()?.state !== "cancelled") kept.job.set(null); // else its dialog goes back to how it was before
      } catch (e) {
        this.fail(job() ?? j, String(e.message ?? e), e.made, e.full);
      }
    });
  }

  fail({ argv: _prompt, ...j }, error, made = null, full = null) {
    kept.job.set({ ...j, state: "failed", error, made });
    if (/can't be a branch name$/.test(error)) return; // a slip of the hand: the form says it, and nothing else is wrong
    report(
      `Couldn't ${j.kind} ${j.name ?? "the worktree"}`,
      full ?? error,
      worktrees().find(w => w.path === j.path),
    );
  }

  say(step) {
    const j = job();
    if (step && j.steps.at(-1) !== step) kept.job.set({ ...j, steps: [...j.steps, step], times: [...(j.times ?? []), Date.now()] });
  }

  async create(j, cx) {
    // worktree.py writes the step it is at next to its data.
    const file = `${DATA()}/step`,
      before = await readTextFile(file).catch(() => null);
    let over = false,
      moved = false,
      told = false;
    const was = { space: spaces().find(s => s.active)?.id, words: unsent("new") };
    this.say("Getting the latest");
    const work = ask(
      "create",
      j.repo,
      j.branch,
      ...(j.existing ? ["existing"] : []),
      ...(j.local ? ["local"] : []),
      ...(j.base ? [`from:${j.base}`] : []),
      `id:${j.id}`,
    ).finally(() => {
      over = true;
    });
    work.catch(() => null);
    while (!over) {
      await cx.sleep(200);
      if (job()?.cancel) {
        if (!told && !over) await writeTextFile(`${DATA()}/cancel`, j.id); // worktree.py looks for it, and takes everything back itself
        told = true;
        this.say("Taking it back");
        continue;
      }
      const step = await readTextFile(file).catch(() => null);
      moved ||= step !== before || step === "Getting the latest"; // what the last run left there says nothing
      if (moved && !over) this.say(step);
    }
    const made = await work;
    if (made.cancelled) {
      await this.reread(cx); // it may have been on the list for a moment: then the dialog would lead there
      return this.cancelled(j, made.left);
    }
    try {
      goesOn();
      await this.made(j, made, cx);
      goesOn();
    } catch (e) {
      if (e !== CANCELLED) throw e;
      await this.unmake(j, made, was, cx);
    }
  }
  /** It is there: from here on it only has to be opened. */
  async made(j, made, cx) {
    keepWords(made.path, j.words); // null for one with a ticket: another worktree may have had this folder before
    if (!j.existing) keepUnsent("new", null); // what you wrote for it is used, also when its dialog is gone by now
    if (made.error) {
      await this.reread(cx);
      throw Object.assign(new Error(`The worktree is ready, but the branch isn't pushed yet: ${made.error}`), { made: made.path });
    }
    if (made.behind) notify({ title: `${j.branch} isn't up to date`, body: made.behind, level: "warning", timeout: 20000 });
    await this.open({ ...j, path: made.path }, cx);
  }

  /** Takes back a worktree that was made and maybe opened already, when you cancel it at the end. */
  async unmake(j, made, was, cx) {
    this.say("Taking it back");
    await this.closeSpaces(made.path, cx);
    const { left } = await ask("undo", j.repo, j.branch, JSON.stringify(made.undo));
    if (made.undo.path && !left.length) forgetColor(made.path);
    if (!made.undo.path) left.push("The worktree was there before, so it stays.");
    if (!j.existing) keepUnsent("new", was.words);
    await this.reread(cx);
    if (spaces().some(s => s.id === was.space)) run("space.select", { id: was.space });
    this.cancelled(j, left);
  }
  cancelled({ argv: _prompt, ...j }, left) {
    kept.job.set({ ...j, state: "cancelled" });
    if (left.length) notify({ title: `${j.branch} is cancelled`, body: left.join(" "), level: "warning", timeout: 20000 });
  }

  /** Over when the files are listed. The AI tool may still be starting in its terminal then, but everything else can be used, so it isn't waited for. */
  async open(j, cx) {
    this.say(j.plain ? "Opening a terminal" : `Starting ${agentName()}`);
    await this.reread(cx); // so its card and color are there first
    const w = worktrees().find(w => w.path === j.path);
    if (!w) throw new Error("Its folder is no longer a worktree of this repository");
    const waits = j.plain || waitsForYou(w); // a teammate's: the AI tool starts there when you say so, see allow.js
    kept.job.set({ ...job(), path: j.path });
    const there = spaceOf(w);
    if (there) run("space.select", { id: there.id });
    else if (unsafe(w)) {
      run("space.new", { name: j.name, folder: j.path, focus: true });
      warnUnsafe(w);
    } else run("space.new", { name: j.name, folder: j.path, ...(waits ? {} : { argv: heard(j.argv) }), focus: true });
    for (const until = Date.now() + 20000; Date.now() < until; await cx.sleep(150)) {
      goesOn();
      const space = spaceOf(w),
        tabs = new Set(space?.tabs.map(t => t.id)),
        own = panes().filter(p => tabs.has(p.tab) && p.terminal);
      if (own.length) this.say("Loading the files");
      if (own.length && !there)
        served(
          space.id,
          own.map(p => p.terminal),
        ); // else chat.js would open another one beside it
      if (own.length && kept.git.get()?.folder === j.path) {
        if (!there && !waits && !unsafe(w)) kept.starting.set({ space: space.id, tab: space.tabs[0].id, at: Date.now() });
        return;
      }
    }
    const space = spaceOf(w);
    if (!space) throw new Error("Herdr didn't open a space for it");
    const tabs = new Set(space.tabs.map(t => t.id));
    if (!there)
      served(
        space.id,
        panes()
          .filter(p => tabs.has(p.tab) && p.terminal)
          .map(p => p.terminal),
      ); // it was started, so chat.js doesn't start a second one beside it
  }

  async remove(j, cx) {
    this.say("Checking it once more");
    if ((await ask("inspect", j.repo, j.path)).seen !== j.seen) throw new Error("Something changed in this worktree since you looked. Check it again.");
    let left = false;
    const cleanup = !j.main && !j.unclean && stackOf({ path: j.path })?.cleanup;
    if (!j.main && stackOf({ path: j.path })?.running) {
      this.say("Stopping its app");
      left = (await stopStack({ path: j.path })) === false;
    }
    await this.closeSpaces(j.path, cx, "Closing its chats and terminals");
    if (cleanup) {
      this.say("Cleaning up its data");
      await cleanStack({ path: j.path });
    }
    this.say(j.main ? `Switching to ${j.to}` : "Deleting the folder");
    const done = await ask("remove", j.repo, j.path, j.seen, j.discard ? "1" : "0", j.drop ? "1" : "0");
    if (!j.main) forgetColor(j.path);
    await this.reread(cx);
    leaveHome();
    notify({
      title: j.main ? `The main checkout is on ${j.to}` : `Removed ${j.name}`,
      level: "success",
      body: [
        done.stashed && `Your changes are in the stash “${done.stashed}”.`,
        done.branch_deleted ? "The local branch is deleted too." : j.name && "The local branch is still there.",
        left && "Its app wasn't started by BranchCanopy, so it may still run.",
      ]
        .filter(Boolean)
        .join(" "),
    });
  }
  /** Ends what runs in a worktree, and closes its spaces. */
  async closeSpaces(path, cx, step = null) {
    const open = madeIn(path);
    if (open.length) {
      this.say(step);
      const tabs = open.flatMap(s => s.tabs),
        theirs = new Set(terminalsOf(tabs).map(p => p.terminal));
      await endPrograms(tabs);
      for (const s of open) run("space.close", { id: s.id, confirmed: true });
      for (const until = Date.now() + 8000; madeIn(path).length && Date.now() < until;) await cx.sleep(100);
      if (madeIn(path).length) throw new Error("Its terminals didn't close, so nothing was removed");
      // The space goes first, its programs a moment later. Windows deletes no folder that one of them is still in.
      for (const until = Date.now() + 8000; terminals().some(x => x.state === "live" && theirs.has(x.address)) && Date.now() < until;) await cx.sleep(50);
    }
  }
}

/** How far the job is, for the dialog that started it. */
export function progress(t) {
  const j = job();
  return v_flex()
    .flex_none()
    .gap(14)
    .child(
      div()
        .truncate()
        .text_size(TEXT.lead)
        .font_semibold()
        .text_color(t.foreground)
        .child(j?.name ?? ""),
    )
    .children(j ? [steps(j, t)] : [])
    .child(locked(t));
}

/** The dialog over a worktree that is being opened. Gone when it's done. */
export class Progress {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    if (!props()?.overlay) return;
    this.handle.focus();
    this.id = job()?.id;
    cx.timer.every(150, () => {
      if (job()?.id !== this.id || job().state === "cancelled") this.close();
    });
  }
  close() {
    closeOverlay(props().overlay);
  }
  render() {
    const t = theme(),
      j = job(),
      failed = j?.state === "failed",
      w = worktrees().find(w => w.path === j?.path);
    return v_flex()
      .id("canopy-progress")
      .track_focus(this.handle)
      .size_full()
      .p(18)
      .gap(12)
      .bg(t.popover)
      .text_size(TEXT.lead)
      .text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (!busy() && e.key === "escape") this.close();
        cx.stop_propagation();
      })
      .child(
        h_flex()
          .flex_none()
          .gap(8)
          .items_center()
          .child(dot(w ? colorOf(w) : t.accent))
          .child(
            div()
              .flex_1()
              .text_size(TEXT.title)
              .font_semibold()
              .child(failed ? "That didn't work" : ({ create: "Planting your branch", remove: "Removing worktree" }[j?.kind] ?? "Opening worktree")),
          )
          .children([busy() && cancelX(24, t)].filter(Boolean)),
      )
      .child(failed ? wrong(j.error ?? "", t) : progress(t))
      .when(failed, el =>
        el.child(div().flex_1()).child(
          h_flex()
            .justify_end()
            .child(button("progress-close", "Close", "quiet", t, () => this.close())),
        ),
      );
  }
}
