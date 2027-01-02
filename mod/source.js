// The Source Control tab: what goes into the next commit, and getting the branch to and from the remote. This is what it does; source-view.js draws it.
import { TextareaState } from "gpui-base";
import { exec } from "herdr";
import { agentName, current, keepUnsent, lookAgain, ownerOf, report, saveUnsaved, script, tool, unsavedIn, unsent } from "./data.js";
import { git } from "./git.js";
import { kept } from "./kept.js";
import { writes } from "./keys.js";
import { parts } from "./pulls.js";
import { drawSource } from "./source-view.js";
import { many } from "./words.js";
import { askAgent, branchTool, fixConflicts } from "./work.js";

const names = (paths, most = 3) =>
  paths
    .slice(0, most)
    .map(p => p.split("/").pop())
    .join(", ") + (paths.length > most ? ` and ${paths.length - most} more` : "");

export class Source {
  constructor(explorer) {
    this.explorer = explorer;
    this.message = TextareaState.new({ placeholder: "What changed?", rows: 1 });
    this.message.set_auto_grow(1, 8);
    this.message.on("change", (_e, cx) => cx.notify());
    this.message.on("focus", (_e, cx) => {
      writes("message", this.message, true);
      this.writing = true;
      cx.notify();
    });
    this.message.on("blur", (_e, cx) => {
      writes("message", this.message, false);
      this.writing = false;
      cx.notify();
    });
    this.message.on("submit", (e, cx) => {
      if (e.secondary) this.commit(cx);
    }); // Enter alone starts a new line
    this.branch = explorer.field("Find a branch, or name a new one", "naming", () => null);
    this.open = new Set(); // the folded sections that are open, and the folders of the tree that are closed
    this.clear();
  }
  clear() {
    this.doing = this.note = this.asking = this.menu = this.over = this.seen = this.alone = null; // `alone`: the view in which only the last request shows
    this.past = { commits: [], stashes: [], branches: [] };
    this.picking = false;
  }
  /** Another worktree is shown: its own unfinished message comes back. */
  visit(from, to) {
    this.keep(from);
    this.clear();
    this.message.set_value((to && unsent(`commit ${to}`)) || "");
  }
  /** Remembers the message being written, for when you come back to this worktree. */
  keep(folder = this.explorer.folder) {
    if (folder) keepUnsent(`commit ${folder}`, this.message.value());
  }
  /** The files with edits that git can't see yet, because they aren't saved. */
  get unsaved() {
    return this.data?.root ? unsavedIn(this.data.root) : [];
  }
  save(cx) {
    this.go("save", cx, async root => {
      await saveUnsaved(root);
      return null;
    });
  }
  get data() {
    return this.explorer.repo?.data ?? null;
  }
  /** A teammate's branch can be looked at and pulled, nothing else. */
  get mine() {
    const w = current();
    return !(w && ownerOf(w));
  }

  /** Finds out what the last request changed: once one begins or ends, and while it goes on, whenever something changes here. */
  recent(cx) {
    const w = current(),
      git = kept.git.get();
    if (!w || git?.root !== w.path || !git.repo || this.reading) return;
    const goes = Boolean(kept.asked.get()?.[w.path]),
      key = [w.path, kept.undone.get(), goes, goes ? git.stamp : ""].join("\n");
    if (key === this.asked || ((goes || this.failed) && Date.now() < this.due)) return;
    this.asked = key;
    this.reading = true;
    const began = Date.now();
    cx.spawn(async cx => {
      try {
        const now = { files: [], ...(await tool("undo.py", ["last", w.path], 60000, { data: true })), path: w.path };
        if (JSON.stringify(now) !== JSON.stringify(kept.request.get())) kept.request.set(now);
        this.failed = false;
      } catch (e) {
        console.warn(`the last request: ${e.message ?? e}`); // what was known stays, and it is asked again
        this.failed = true;
        this.asked = null;
      }
      this.reading = false;
      this.due = Date.now() + Math.max(this.failed ? 10000 : 2000, 4 * (Date.now() - began));
      cx.notify();
    });
  }
  /** What the last request in the shown worktree changed, or null if it changed nothing. */
  get request() {
    const r = kept.request.get();
    return r?.files.length && r.path === this.data?.root ? r : null;
  }

  /** Reads the commits, stashes and branches again once the branch or the stashes have moved. */
  look(cx) {
    const d = this.data,
      seen = d?.repo && [d.root, d.head, d.branch, d.ahead, d.stash].join("\n");
    if (!seen || seen === this.seen) return;
    this.seen = seen;
    cx.spawn(async cx => {
      try {
        const past = await this.source("state", d.root);
        if (this.seen === seen) this.past = past;
      } catch (e) {
        if (this.seen === seen) this.note = { text: String(e.message ?? e), bad: true };
      }
      cx.notify();
    });
  }
  source(mode, root, ...args) {
    return tool("source.py", [mode, root, ...args], 600000, { data: true });
  }

  /** One thing at a time. `fn` returns what to say about it; what goes wrong is said in red, unless you moved on to another worktree. */
  go(what, cx, fn) {
    if (this.doing || !this.data?.root) return;
    const folder = this.explorer.folder,
      d = this.data;
    this.doing = what;
    this.note = this.asking = null;
    cx.notify();
    cx.spawn(async cx => {
      let note;
      try {
        note = await fn(d.root, d);
      } catch (e) {
        note = { text: String(e.message ?? e), full: e.full, help: e.fix, bad: true, yours: e.yours };
      }
      if (note?.bad && !note.yours) report(`Couldn't ${what}`, note.full ?? note.text, { path: d.root, branch: d.branch });
      if (this.explorer.folder === folder) {
        this.doing = this.seen = null;
        if (note?.lost) this.remove(note.lost, cx, true);
        else this.note = typeof note === "string" ? { text: note } : (note ?? null);
      }
      this.explorer.repo.now();
      cx.notify();
    });
  }
  /** Something that takes work away waits for a second click. */
  ask(text, yes, cx, fn) {
    this.asking = { text, yes, fn };
    this.note = null;
    cx.notify();
  }
  async git(root, args) {
    const r = await exec("git", ["--literal-pathspecs", ...args], { cwd: root, timeout: 300000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").slice(-4).join("\n"));
  }

  // --- the changes ---

  stage(paths, cx) {
    this.go("stage", cx, async (root, d) => {
      // Staging a file with a conflict tells git it is resolved.
      for (const some of parts(d.files.filter(f => f.conflict && paths.includes(f.path)).map(f => f.path))) {
        const marked = (await script('grep -l "^<<<<<<< " -- "$@"', some, { cwd: root })).stdout.split("\n")[0];
        if (marked) throw new Error(`${marked.split("/").pop()} still has conflict markers in it`);
      }
      for (const some of parts(paths)) await this.git(root, ["add", "-A", "--", ...some]);
    });
  }
  unstage(paths, cx) {
    this.go("unstage", cx, async (root, d) => {
      const how = d.hasHead ? ["restore", "--staged", "--"] : ["rm", "--cached", "-q", "--"];
      for (const some of parts(paths)) await this.git(root, [...how, ...some]);
    });
  }
  /** `paths` is null for every change that isn't staged. */
  discard(paths, cx) {
    const some = paths ?? this.data.files.filter(f => f.unstaged && !f.conflict).map(f => f.path),
      fresh = this.data.files.filter(f => f.fresh && some.includes(f.path)).length;
    this.ask(
      `Discard ${paths ? `the changes in ${names(some)}` : "every change that isn't staged"}?${fresh ? ` ${fresh === some.length ? (some.length === 1 ? "It is new and gets deleted" : "They are new and get deleted") : `${many(fresh, "new file")} will be deleted`}.` : ""} You can bring them back under Looking back.`,
      "Discard",
      cx,
      cx =>
        this.go("discard", cx, async root => {
          // One call for all of them, so that Looking back lists it once. A very long list doesn't fit in a command.
          const lists = paths ? parts(paths) : [[]];
          if (lists.length > 1) throw new Error("Too many files for one step. Discard all changes, or a smaller folder.");
          return `Discarded ${many((await this.source("discard", root, ...lists[0])).files, "file")}`;
        }),
    );
  }

  // --- commits ---

  /** What is staged, or everything when nothing is. An open merge brings its own message. */
  commit(cx, push = false) {
    const folder = this.explorer.folder,
      message = this.message.value().trim();
    if (!this.ready(this.data)) return;
    this.go("commit", cx, async (root, d) => {
      const now = await git(root, ["ls-files", "--unmerged"]);
      if (now.stdout.trim()) throw new Error("Some files still have conflicts. Resolve and stage them first.");
      if (!d.files.some(f => f.staged) && d.files.length) await this.git(root, ["add", "-A"]);
      await this.git(root, ["commit", ...(message ? ["-m", message] : ["--no-edit"])]);
      if (this.explorer.folder === folder) this.message.set_value("");
      else keepUnsent(`commit ${folder}`, null);
      return push ? this.send(root) : null;
    });
  }
  ready(d) {
    return Boolean(d?.repo && !this.doing && !d.files.some(f => f.conflict) && (d.merging || (d.files.length && this.message.value().trim())));
  }
  /** The last commit, while it is only here. */
  get last() {
    const c = this.past.commits[0];
    return c?.here && !this.data?.merging ? c : null;
  }
  undo(cx) {
    const { hash } = this.last;
    this.go("undo the commit", cx, async root => {
      const { message } = await this.source("undo", root, hash);
      if (!this.message.value().trim()) this.message.set_value(message);
      return "The last commit is undone. Its changes are staged.";
    });
  }
  amend(cx) {
    const { hash } = this.last,
      folder = this.explorer.folder;
    this.go("amend", cx, async root => {
      await this.source("amend", root, hash, this.message.value());
      if (this.explorer.folder === folder) this.message.set_value("");
      return "Added to the last commit";
    });
  }
  /** The chat knows why the code changed, so it can write a better message than one made from the diff alone. */
  delegate(cx) {
    const w = current(),
      staged = this.data.files.some(f => f.staged);
    if (w)
      this.go("ask", cx, async () =>
        (await askAgent(
          w,
          `Commit ${staged ? "the staged changes only" : "the uncommitted changes in this worktree"}. Look at the recent commits for how messages are written here, and write one that says what changed and why. Don't push.`,
        ))
          ? `${agentName()} is on it`
          : null,
      );
  }

  // --- the remote ---

  async send(root) {
    const r = await branchTool("push", root);
    lookAgain();
    return `Pushed ${r.branch}`;
  }
  push(cx) {
    this.go("push", cx, root => this.send(root));
  }
  fetch(cx) {
    this.go("fetch", cx, async root => {
      await this.source("fetch", root);
      lookAgain();
      return "Up to date with what is on the remote";
    });
  }
  update(from, cx) {
    this.go("update", cx, async root => {
      const r = await branchTool("update", root, from, "0");
      if (r.state === "conflicts")
        return {
          text: `${from} conflicts with this branch in ${many(r.files.length, "file")}: ${names(r.files, 6)}. Nothing was changed.`,
          bad: true,
          fix: from,
        };
      return r.state === "current" ? `Already up to date with ${from}` : `Merged ${from} in. Push it to share that.`;
    });
  }
  fix(from, cx) {
    const w = current();
    if (w) this.go("merge", cx, () => fixConflicts(w, from));
  }
  abort(cx) {
    this.ask("Give up on this merge? The files go back to how they were before it.", "Give up", cx, cx =>
      this.go("give up on the merge", cx, async root => {
        await this.source("abort", root);
        return "The merge is gone";
      }),
    );
  }

  // --- stashes and branches ---

  /** The message being written names the stash. */
  stash(cx) {
    this.go("stash", cx, async root => {
      const words = this.message.value().trim().split("\n")[0];
      await this.source("stash", root, words);
      this.open.add("stashes");
      return "Your changes are put away under Stashes";
    });
  }
  unstash(s, keep, cx) {
    this.go("bring the stash back", cx, async root => {
      const r = await this.source("unstash", root, s.hash, keep ? "1" : "0");
      return r.conflicts.length ? { text: `Some of it conflicts, in ${names(r.conflicts)}. The stash is still there too.`, bad: true } : "The changes are back";
    });
  }
  drop(s, cx) {
    this.ask(`Delete the stash "${s.text}" for good?`, "Delete", cx, cx =>
      this.go("delete the stash", cx, async root => {
        await this.source("drop", root, s.hash);
        return "The stash is deleted";
      }),
    );
  }

  pick(cx) {
    this.picking = !this.picking;
    this.branch.set_value("");
    if (this.picking) this.branch.focus();
    cx.notify();
  }
  /** mode: switch, create or rename. */
  turn(mode, name, cx) {
    this.go(`${mode} ${mode === "switch" ? "to " : ""}the branch`, cx, async root => {
      await this.source(mode, root, name);
      this.picking = false;
      lookAgain();
      return mode === "rename" ? `The branch is now called ${name}` : `You are on ${name}`;
    });
  }
  remove(b, cx, force = false) {
    this.ask(
      force ? `${b.name} has commits that are nowhere else. Delete them too, for good?` : `Delete the branch ${b.name} on this computer?`,
      "Delete",
      cx,
      cx =>
        this.go("delete the branch", cx, async root => {
          return (await this.source("delete", root, b.name, force ? "1" : "0")).lost ? { lost: b } : `${b.name} is deleted`;
        }),
    );
  }

  render(t, shown) {
    return drawSource(this, t, shown);
  }
}
