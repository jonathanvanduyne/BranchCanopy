// What the AI tool in a chat asks about its worktree's app, with app.py: to start it, to stop it, or for the last lines of its tab. A question is a file in
// BranchCanopy's data folder, and so is the answer. app.py sees to it that there is one at a time.
import { hc, readTextFile, writeTextFile } from "herdr";
import { terminalsOf } from "./close.js";
import { DATA, ownerOf, report, spaceOf, tool, worktrees } from "./data.js";
import { kept } from "./kept.js";
import { serve } from "./serve.js";
import { readStacks, stackTab, stackTool, stopForSure, stopOf } from "./stack.js";

const LINES = 60,
  FRESH = 15000; // milliseconds: whoever asked longer ago has given up

/** Whether the chat may start or stop this app. `allowed` knows a teammate's worktree by its folder, whatever branch is in it by now. */
function check(w) {
  if (ownerOf(w) || kept.allowed.get()?.[w.path]) throw new Error("This is a teammate's branch. Ask the user to start or stop its app, on its card.");
  if (stopOf(w)?.busy) throw new Error("This app is being stopped right now. Try again in a moment.");
}
async function start(w, cx) {
  check(w);
  if (!spaceOf(w)) throw new Error("This worktree isn't open in BranchCanopy. Ask the user to click its card, then try again.");
  if (!(await readStacks()).stacks[w.path]?.alive) await serve(w, stackTab(w), cx, false);
  await readStacks();
}
async function stop(w, cx) {
  check(w);
  await stopForSure(w, ms => cx.sleep(ms));
}
async function log(w) {
  const tab = stackTab(w),
    terminal = tab && terminalsOf([tab])[0]?.terminal;
  if (!terminal) throw new Error("BranchCanopy has no tab of this app: it wasn't started, or was started somewhere else.");
  const r = await hc(["read", terminal, "--lines", String(LINES)]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Its tab couldn't be read.");
  return { text: r.stdout.trimEnd().split("\n").slice(-LINES).join("\n") };
}
/** An address that opens the app signed in. It may hold a token, so it goes to whoever asked and nowhere else. */
async function login(w, _cx, { role = "" }) {
  check(w);
  return stackTool("login", w.path, String(role));
}
const DO = { start, stop, log, login };

export class Asks {
  /** Once a second. */
  look(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async cx => {
      try {
        const ask = JSON.parse((await readTextFile(`${DATA()}/app-ask.json`)) ?? "null");
        if (!ask || ask.id === this.last || Date.now() - ask.at > FRESH) return;
        this.last = ask.id;
        await this.answer({ id: ask.id, busy: true });
        await this.answer({ id: ask.id, ...(await this.carryOut(ask, cx)) });
      } catch {
        /* app.py says that nobody answered */
      } finally {
        this.busy = false;
      }
    });
  }
  /** Tells your AI tool about app.py, once some app can be started: when the window opens, and when the settings changed, since the tool may be another one. */
  teach({ stacks }, settings) {
    if (this.taught === settings || !Object.values(stacks).some(s => s.set !== false)) return;
    this.taught = settings;
    tool("app.py", ["teach"], 60000).catch(e => report("Your AI tool wasn't told about the worktrees' apps", e));
  }
  async carryOut({ path, what, ...more }, cx) {
    try {
      const w = worktrees().find(w => w.path === path);
      if (!w || !Object.hasOwn(DO, what)) throw new Error("BranchCanopy doesn't show this worktree yet. Try again in a moment.");
      return (await DO[what](w, cx, more)) ?? {};
    } catch (e) {
      return { error: String(e.message ?? e) };
    }
  }
  async answer(what) {
    const file = `${DATA()}/app-answer.json`;
    await writeTextFile(file, JSON.stringify(what), await readTextFile(file));
  }
}
