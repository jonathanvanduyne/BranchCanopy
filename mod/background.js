// Everything that runs while the window is open, without any drawing: it looks at the worktrees, the pull requests, the tickets, the dev stacks and the
// tests, runs the jobs and what was asked for, and puts what it
// finds into kept.js, where the parts of the window read it. The header starts it, since that is always there. Every look is one of the timers in `start`.
import { notify, readTextFile, window, writeTextFile } from "herdr";
import { Asks } from "./asks.js";
import { Maps } from "./maps.js";
import { Plans } from "./plans.js";
import { Versions } from "./updates.js";
import { Bell } from "./bell.js";
import { shownInChecks } from "./checking.js";
import {
  CONFIG,
  HERE,
  assignColors,
  current,
  keepFonts,
  keepOwners,
  keepTheme,
  openSetup,
  prefers,
  prs,
  takeSettings,
  testsOf,
  ticketOf,
  tidyAside,
  tool,
  waitsForYou,
  worktrees,
} from "./data.js";
import { leaveHome } from "./home.js";
import { Jobs } from "./jobs.js";
import { kept } from "./kept.js";
import { mergeLook } from "./look.js";
import { Requests } from "./past.js";
import { forgetStops, readStacks, stopAndTell, stopOf } from "./stack.js";
import { ticketMinutes } from "./start.js";
import { againAll, ask, askAfter, testTool } from "./tests.js";
import { testState } from "./todo.js";
import { chatsOf } from "./work.js";

export class Background {
  constructor() {
    this.error = null; // why the worktrees couldn't be read, for the header
    this.jobs = new Jobs(cx => this.reread(cx));
    this.bell = new Bell();
    this.requests = new Requests();
    this.asks = new Asks();
    this.plans = new Plans();
    this.maps = new Maps();
    this.versions = new Versions();
    this.testing = new Set(); // paths whose tests run right now
    this.fixes = new Map(); // path -> { at, worked, rests }: how far its chat is with what it was asked to fix
  }

  start(cx) {
    kept.jira.set({ asking: false, error: null }); // a lookup that was cut off by closing Herdr
    kept.looking.set(false);
    forgetStops();
    this.testAsked = kept.testAsk.get()?.at;
    this.stopAsked = kept.stopAsk.get()?.at;
    this.asked = kept.refresh.get(); // what was asked for before isn't done now
    this.loadConfig().then(() => {
      this.local(cx);
      this.remote(cx);
      if (kept.config.get()?.repos?.length === 0) openSetup();
    });
    this.testsAre();
    const every = (ms, look) => cx.timer.every(ms, look);
    every(150, cx => this.jobs.tick(cx));
    every(200, cx => this.stop(cx));
    every(300, cx => this.again(cx));
    every(500, cx => this.tests(cx));
    every(1000, () => this.recheck());
    every(1000, cx => this.stacks(cx));
    every(1000, cx => this.asks.look(cx));
    every(1000, cx => this.plans.look(cx));
    every(500, cx => this.maps.look(cx));
    every(700, cx => this.versions.look(cx));
    every(1000, cx => this.looks(cx));
    every(1000, () => {
      this.bell.chats();
      this.requests.look();
    });
    every(5000, cx => {
      if (this.awake || Date.now() >= (this.localDue ?? 0)) this.local(cx);
    });
    every(5000, cx => {
      if (Date.now() >= (this.due ?? Infinity)) this.remote(cx);
    });
    every(5000, cx => this.jira(cx));
  }
  /** Looks right now, when somebody asked for that. It waits for a look that is running: that one may have read the list already. */
  again(cx) {
    const asked = kept.refresh.get();
    if (asked !== this.asked) {
      this.asked = asked;
      this.remoteNow = this.jiraNow = true;
    }
    // A repository was added or taken off in the settings: its cards come or go right away.
    const listed = JSON.stringify(kept.config.get()?.repos ?? null);
    if (this.listed !== undefined && listed !== this.listed) this.localNow = true;
    this.listed = listed;
    if (this.localNow && !this.reading) {
      this.localNow = false;
      this.local(cx);
    }
    if (this.remoteNow) this.remote(cx);
    if (this.jiraNow) this.jira(cx, true);
  }

  /** In the background everything is looked at less often. */
  get awake() {
    return window()?.active !== false;
  }

  async loadConfig() {
    try {
      let text = await readTextFile(CONFIG());
      if (text === null) {
        text = await readTextFile(`${HERE()}/config.default.json`);
        await writeTextFile(CONFIG(), text, null);
      }
      if (text !== this.configText) {
        const settings = JSON.parse(text);
        takeSettings(settings);
        await keepTheme(settings);
        await keepFonts(settings);
      }
      this.configText = text;
      this.configError = null;
    } catch (e) {
      this.configError = `canopy.json: ${e.message ?? e}`;
    }
  }

  /** How the system looks, once a minute and only while a setting follows it. */
  looks(cx) {
    const follows = prefers("theme") === "system" || prefers("motion") === "system";
    if (!kept.config.get() || !follows || this.asking || (Date.now() < (this.looksDue ?? 0) && this.followed === prefers("theme"))) return;
    this.asking = true;
    this.followed = prefers("theme");
    cx.spawn(async () => {
      try {
        const now = await tool("system.py", ["looks"], 20000);
        if (JSON.stringify(now) === JSON.stringify(kept.looks.get())) return;
        kept.looks.set(now);
        takeSettings(kept.config.get()); // the theme goes with it
        await keepTheme(kept.config.get());
      } catch {
        /* it stays as it was */
      } finally {
        this.asking = false;
        this.looksDue = Date.now() + 60000;
      }
    });
  }

  ask(...args) {
    return tool("status.py", args, 90000, { config: true });
  }

  local(cx) {
    if (!this.reading) cx.spawn(cx => this.read(cx));
  }
  /** Reads now, for sure from after this call. */
  async reread(cx) {
    while (this.reading) await cx.sleep(50);
    await this.read(cx);
  }

  async read(cx) {
    this.reading = true;
    try {
      await this.loadConfig();
      const data = await this.ask("local"),
        text = JSON.stringify(data);
      const branches = worktrees()
        .map(w => w.branch)
        .join("\n");
      if (text !== this.localText) {
        this.localText = text;
        kept.local.set(data);
        assignColors(worktrees());
        tidyAside();
        if (!this.placed && !data.repos.some(r => r.error)) {
          this.placed = true;
          leaveHome();
        }
        const repos = data.repos.map(r => r.path).join("\n");
        if (this.repos !== undefined && repos !== this.repos) this.remoteNow = true; // one was added: look for its pull requests now
        this.repos = repos;
        if (
          branches &&
          branches !==
            worktrees()
              .map(w => w.branch)
              .join("\n")
        )
          this.remoteNow = true; // a new branch: look for its PR now
      }
      this.error = this.configError ?? data.repos.find(r => r.error)?.error ?? null;
    } catch (e) {
      this.error = this.configError ?? String(e.message ?? e);
    } finally {
      this.reading = false;
      this.localDue = Date.now() + 30000;
      cx.notify();
    }
  }

  remote(cx) {
    if (this.fetching) return;
    this.fetching = true;
    this.remoteNow = false;
    kept.looking.set(true);
    cx.spawn(async cx => {
      try {
        const { new: fresh, tickets, ...data } = await this.ask("remote");
        this.bell.checks(prs(), data.prs);
        if (data.tracker === "ok") this.keep(tickets, data.at);
        kept.remote.set(mergeLook(kept.remote.get(), data));
        if (worktrees().length) keepOwners(worktrees());
        if (fresh.length) this.bell.comments(fresh);
      } catch (e) {
        kept.remote.set({ ...(kept.remote.get() ?? { prs: [] }), error: String(e.message ?? e) });
      } finally {
        this.fetching = false;
        kept.looking.set(false);
        this.due = Date.now() + Math.max(20, kept.config.get()?.poll_seconds ?? 60) * 1000;
        cx.notify();
      }
    });
  }

  /** Which dev stacks run: every ten seconds, less often in the background, and right after one was started or stopped here. */
  stacks(cx) {
    const asked = kept.stacksAsk.get();
    if (this.stacking || (asked === this.stackAsked && Date.now() < (this.stackDue ?? 0))) return;
    this.stackAsked = asked;
    this.stacking = true;
    cx.spawn(async cx => {
      try {
        this.asks.teach(await readStacks(), this.configText);
      } catch {
        /* the last known state stays */
      } finally {
        this.stacking = false;
        this.stackDue = Date.now() + (this.awake ? 10000 : 60000);
        cx.notify();
      }
    });
  }

  async testsAre(path) {
    try {
      const now = await testTool("state", ...(path ? [path] : []));
      const all = { ...(path ? kept.tests.get() : {}), ...now };
      if (all[path]?.running && !now[path]) delete all[path]; // one that was cut off at its first run has left nothing
      kept.tests.set(all);
    } catch {
      /* the last known results stay */
    }
  }
  /** Runs the tests somebody asked for, one run per worktree, and looks again at results whose files may have changed since. */
  tests(cx) {
    const asked = kept.testAsk.get(),
      put = (path, result) => kept.tests.set({ ...(kept.tests.get() ?? {}), [path]: result });
    if (asked && asked.at !== this.testAsked) {
      this.testAsked = asked.at;
      const theirs = asked.auto && waitsForYou(worktrees().find(w => w.path === asked.path));
      if (!this.testing.has(asked.path) && !theirs) {
        this.testing.add(asked.path);
        const last = testsOf(asked),
          { failures = [], fixed = [], state, stamp } = last ?? {},
          before = [...failures, ...(state === "passed" ? [] : fixed.map(f => ({ ...f, was: "fixed" })))];
        // Nothing of the last result counts from now on: what was broken is looked at again.
        put(asked.path, { path: asked.path, running: true, auto: asked.auto, all: asked.all, state, stamp, before, failures: [], ran: [] });
        cx.spawn(async cx => {
          const branch = worktrees().find(w => w.path === asked.path)?.branch ?? asked.path;
          try {
            const r = await testTool("run", asked.path, ...(asked.all ? ["all"] : []));
            put(asked.path, r);
            if ((r.state === "failed" || r.state === "passed") && !shownInChecks(asked))
              notify({ title: testState(r)[0], body: branch, level: r.state === "failed" ? "warning" : "success", timeout: 9000 });
          } catch (e) {
            put(asked.path, last);
            await this.testsAre(asked.path);
            const now = testsOf(asked);
            if (!now?.running)
              put(asked.path, {
                ...(now?.state ? now : { failures: [], ran: [], alone: [], state: "stopped" }),
                running: false,
                error: String(e.message ?? e),
              });
          } finally {
            this.testing.delete(asked.path);
            cx.notify();
          }
        });
      }
    }
    if (this.testing.size && Date.now() - (this.testSaid ?? 0) > 1200) {
      // how far the one is that you look at
      this.testSaid = Date.now();
      const w = current()?.path;
      if (this.testing.has(w))
        testTool("state", w).then(
          now => this.testing.has(w) && now[w]?.running && put(w, { ...now[w], auto: testsOf({ path: w })?.auto }),
          () => {},
        );
    }
    if (Date.now() - (this.testLook ?? 0) > 5000) {
      // a run that began before this window was reloaded
      this.testLook = Date.now();
      const left = worktrees().find(w => testsOf(w)?.running && !this.testing.has(w.path));
      if (left) {
        this.testsAre(left.path);
        return;
      }
    }
    const due = worktrees().find(w => {
      const r = testsOf(w);
      return r && !r.running && !r.old && w.stamp && r.stamp !== w.stamp && !this.testing.has(w.path) && this.testSeen?.[w.path] !== w.stamp;
    });
    if (!due) return;
    this.testSeen = { ...(this.testSeen ?? {}), [due.path]: due.stamp };
    cx.spawn(async cx => {
      await this.testsAre(due.path);
      cx.notify();
    });
  }

  /** Checks what the AI tool changed, once it has finished what it was asked to fix. Each worktree has its own turn. */
  recheck() {
    for (const [path, due] of Object.entries(kept.recheck.get() ?? {})) {
      const w = worktrees().find(w => w.path === path),
        stop = () => askAfter({ path }, false);
      let on = this.fixes.get(path);
      if (on?.at !== due.at) this.fixes.set(path, (on = { at: due.at, worked: false, rests: null }));
      // Another branch may be there by now, or somebody else's work: that was never asked for.
      if (!w || w.branch !== due.branch || waitsForYou(w) || Date.now() - due.at > 3 * 3600 * 1000) {
        stop();
        continue;
      }
      if (chatsOf(w).some(a => a.status === "working" || a.status === "blocked")) {
        on.worked = true;
        on.rests = null;
      } else if (on.worked) {
        on.rests ??= Date.now();
        // Between two steps it may look finished. And a run that goes on already saw only a part of it.
        if (Date.now() - on.rests < 3000 || this.testing.has(path) || testsOf(w)?.running) continue;
        stop();
        ask(w, againAll(w), true);
        return; // one at a time: the next one is asked for in a second
      } else if (Date.now() - due.at > 60000) stop(); // it never began
    }
  }

  /** Stops the app that somebody asked to stop. What goes wrong shows in its dialog, and is told where that may be closed. */
  stop(cx) {
    const asked = kept.stopAsk.get(),
      w = worktrees().find(w => w.path === asked?.path);
    if (!asked || asked.at === this.stopAsked) return;
    this.stopAsked = asked.at;
    if (!w || stopOf(w)?.busy) return;
    cx.spawn(async cx => {
      await stopAndTell(w, ms => cx.sleep(ms));
      cx.notify();
    });
  }

  keep(tickets, at) {
    kept.tickets.set({ ...(kept.tickets.get() ?? {}), ...Object.fromEntries(Object.entries(tickets).map(([k, v]) => [k, { ...v, at }])) });
  }

  /** Without a saved token, tickets come through Claude's Jira connector. That takes seconds and some of Claude's usage: all keys in
   *  one go, and again only after `jira_minutes`, or when you press refresh. */
  jira(cx, now = false) {
    const keys = kept.remote.get()?.ask ?? [],
      every = ticketMinutes(kept.config.get()) * 60000;
    if (this.asking || (!now && Date.now() < (this.jiraDue ?? 0))) return;
    if (now) this.jiraNow = false;
    const age = k => Date.now() - Date.parse(ticketOf(k)?.at ?? 0),
      old = keys.filter(k => now || age(k) > every / 2);
    if (!old.length || !(now || old.some(k => age(k) > every))) return;
    this.asking = true;
    kept.jira.set({ asking: true, error: null });
    cx.spawn(async cx => {
      let error = null;
      try {
        const { at, tickets } = await this.ask("tickets", ...old);
        this.keep({ ...Object.fromEntries(old.filter(k => !ticketOf(k)).map(k => [k, { error: "Jira didn't return this ticket" }])), ...tickets }, at);
      } catch (e) {
        error = String(e.message ?? e);
      } finally {
        this.asking = false;
        this.jiraDue = Date.now() + (error ? every : 60000);
        kept.jira.set({ asking: false, error });
        cx.notify();
      }
    });
  }
}
