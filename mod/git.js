// Reads the shown worktree's git state for the explorer and the viewer, which share it as `kept.git`.
import { exec, focused, panes, spaces, watchFolder, window } from "herdr";
import { current, prOf } from "./data.js";
import { kept } from "./kept.js";
import { parseChanges, parseStatus } from "./parse.js";

// Reads write nothing under .git: the folder watch would see it, and every refresh would start the next one.
const QUIET = { "core.fsmonitor": false, "diff.autoRefreshIndex": false };
const READ = ["--no-optional-locks", ...Object.entries(QUIET).flatMap(([key, value]) => ["-c", `${key}=${value}`])];
const MAX = 1000;
export const git = (root, args) => exec("git", [...READ, ...args], { cwd: root });

/** The folder to show: the selected worktree, else where the focused terminal is. */
export function folderNow() {
  const w = current();
  if (w) return w.path;
  const space = spaces().find(s => s.active);
  return space?.machine ? null : (panes().find(p => p.pane === focused()?.pane)?.cwd ?? space?.folder ?? null);
}

/** Where the checked out branch stands, from what is known here without asking the remote: {branch, base, home, ahead, theirs, behind, own, merging, stash}.
 *  `ahead` is null while the branch isn't on the remote, `theirs` counts commits there that aren't here, `behind` what `base` has gained, and `own` what the
 *  branch has that `base` doesn't: null if that can't be told. */
async function standing(root) {
  const one = async args => {
    const r = await git(root, args);
    return r.code === 0 ? r.stdout.trim() : null;
  };
  const [branch, head, merge, stash] = await Promise.all([
    one(["symbolic-ref", "--short", "-q", "HEAD"]),
    one(["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]),
    one(["rev-parse", "-q", "--verify", "MERGE_HEAD"]),
    one(["rev-parse", "-q", "--verify", "refs/stash"]),
  ]);
  const home = head?.replace(/^origin\//, "") ?? "main",
    w = current(),
    from = branch && (await one(["config", `branch.${branch}.canopybase`])), // what it was started from: see worktree.py
    base = (w?.path === root && prOf(w)?.base) || (from && (await one(["rev-parse", "-q", "--verify", `refs/remotes/origin/${from}`])) ? from : home);
  const [both, apart] = await Promise.all([
    branch && one(["rev-list", "--left-right", "--count", `refs/remotes/origin/${branch}...HEAD`]),
    one(["rev-list", "--left-right", "--count", `refs/remotes/origin/${base}...HEAD`]),
  ]);
  const [theirs, ahead] = both ? both.split(/\s+/).map(Number) : [0, null],
    [behind, own] = apart ? apart.split(/\s+/).map(Number) : [0, null];
  return { branch, base, home, ahead, theirs, behind, own, merging: Boolean(merge), stash };
}

/** What all commits of a branch change together, seen from where it left `base`: {fork, all: [{path, status, blob, add, del, binary}], more}. `fork` is null when
 * there is nothing to compare with. */
async function wholeBranch(root, base) {
  const fork = await git(root, ["merge-base", "HEAD", `refs/remotes/origin/${base}`]);
  if (fork.code !== 0) return { fork: null, all: [], more: false };
  const from = fork.stdout.trim(),
    diff = (...kind) => git(root, ["diff", ...kind, "-z", "--no-renames", "--no-ext-diff", from, "HEAD"]),
    [names, counts] = await Promise.all([diff("--raw", "--no-abbrev"), diff("--numstat")]);
  if (names.code !== 0) return { fork: null, all: [], more: false };
  const all = parseChanges(names.stdout, counts.stdout);
  return { fork: from, all: all.slice(0, MAX), more: all.length > MAX };
}

/** Keeps `kept.git` = {folder, root, repo, hasHead, head, files, fork, all, limited, error, stamp} right for the shown folder. */
export class Repo {
  start(cx, onVisit, onRefresh) {
    this.onVisit = onVisit;
    this.onRefresh = onRefresh;
    this.tick(cx);
    cx.timer.every(300, cx => this.tick(cx));
  }

  tick(cx) {
    const folder = folderNow();
    if (folder !== this.visit?.folder) {
      this.visit?.watching?.cancel();
      this.visit = { folder, next: 0, poll: 0, dirty: true };
      this.data = null;
      if (!folder) kept.git.set(null); // else the viewer would keep the last worktree's file
      this.onVisit(folder, cx);
    }
    const v = this.visit,
      now = Date.now();
    if (!folder || v.busy || (window()?.active === false && v.root)) return;
    if ((v.dirty && now >= v.next) || now >= v.poll) this.refresh(v, cx);
  }

  refresh(v, cx) {
    v.busy = true;
    v.dirty = false;
    const started = Date.now();
    cx.spawn(async cx => {
      let data;
      try {
        data = await this.read(v);
      } catch (e) {
        data = { root: v.root ?? v.folder, repo: Boolean(v.root), hasHead: false, files: this.data?.files ?? [], error: String(e.message ?? e) };
      }
      const took = Date.now() - started;
      v.busy = false;
      v.next = Date.now() + Math.max(400, Math.min(60000, 5 * took));
      v.poll = Date.now() + Math.max(10000, 5 * took);
      if (this.visit !== v) return;
      this.watch(v, cx);
      this.data = data;
      // Every refresh is news to the viewer: a file can change again without its +/- counts changing.
      kept.git.set({ ...data, folder: v.folder, stamp: Date.now() });
      await this.onRefresh(data, cx);
      cx.notify();
    });
  }

  async read(v) {
    const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: v.folder });
    if (top.code !== 0) return { root: v.folder, repo: false, hasHead: false, files: [], error: null };
    const root = (v.root = top.stdout.trim());
    const [status, head] = await Promise.all([
      git(root, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]),
      git(root, ["rev-parse", "--verify", "HEAD"]),
    ]);
    if (status.code !== 0) throw new Error(status.stderr.trim());
    const hasHead = head.code === 0,
      entries = status.stdout.split("\0").filter(Boolean);
    const counts = hasHead && entries.length ? await git(root, ["diff", "HEAD", "--numstat", "-z", "--no-renames"]) : null;
    const stands = hasHead ? await standing(root) : {},
      at = head.stdout.trim();
    // Only commits change this, here or on the base: `behind` moves when that one gains some.
    const seen = [at, stands.base, stands.behind].join("\n");
    if (hasHead && stands.branch !== stands.home && v.seen !== seen) {
      v.whole = await wholeBranch(root, stands.base);
      v.seen = seen;
    } else if (stands.branch === stands.home) v.whole = v.seen = null;
    return {
      root,
      repo: true,
      hasHead,
      head: at,
      ...stands,
      ...(v.whole ?? { fork: null, all: [], more: false }),
      files: parseStatus(entries.slice(0, MAX).join("\0"), counts?.stdout ?? ""),
      limited: entries.length > MAX,
      error: null,
    };
  }

  watch(v, cx) {
    if (v.watched) return;
    v.watched = true;
    cx.spawn(async () => {
      try {
        while (this.visit === v) {
          v.watching = watchFolder(v.root ?? v.folder);
          if ((await v.watching).length) v.dirty = true;
        }
      } catch {
        /* too many folders to watch: the 10 s poll carries on */
      }
    });
  }
  /** Look again now: something here changed the repo. */
  now() {
    if (this.visit) {
      this.visit.dirty = true;
      this.visit.next = 0;
    }
  }
}
