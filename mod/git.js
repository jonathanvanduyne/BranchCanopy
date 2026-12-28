// Reads the shown worktree's git state for the explorer and the viewer, which share it as `canopy.git`.
import { exec, focused, panes, setShared, spaces, watchFolder, window } from "herdr";
import { current, prOf } from "./data.js";

// Reads write nothing under .git: the folder watch would see it, and every refresh would start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const MAX = 1000;
export const git = (root, args) => exec("git", [...READ, ...args], { cwd: root });

/** The folder to show: the selected worktree, else where the focused terminal is. */
export function folderNow() {
  const w = current();
  if (w) return w.path;
  const space = spaces().find(s => s.active);
  return space?.machine ? null : panes().find(p => p.pane === focused()?.pane)?.cwd ?? space?.folder ?? null;
}

/** `git status --porcelain=v1 -z --no-renames` and `git diff --numstat -z` as [{path, status, fresh, conflict, staged,
 *  unstaged, add, del, binary}]. A file can be both staged and unstaged; one with a conflict is neither until it is resolved. */
export function parseStatus(status, numstat) {
  const stats = {};
  for (const entry of numstat.split("\0")) {
    const [add, del, ...path] = entry.split("\t");
    if (path.length) stats[path.join("\t")] = { add: Number(add) || 0, del: Number(del) || 0, binary: add === "-" };
  }
  return status.split("\0").filter(Boolean).map(entry => {
    const xy = entry.slice(0, 2), path = entry.slice(3), fresh = xy === "??";
    const letter = xy.includes("U") || xy === "AA" || xy === "DD" ? "U" : xy.includes("D") ? "D" : fresh || xy.includes("A") ? "A" : "M";
    const conflict = letter === "U", staged = !conflict && !" ?".includes(xy[0]), unstaged = !conflict && xy[1] !== " ";
    return { path, status: letter, fresh, conflict, staged, unstaged, ...(stats[path] ?? { add: 0, del: 0, binary: false }) };
  });
}

/** Where the checked out branch stands, from what is known here without asking the remote: {branch, base, home, ahead, theirs, behind, merging}.
 *  `ahead` is null while the branch isn't on the remote, `theirs` counts commits there that aren't here, `behind` what `base` has gained. */
async function standing(root) {
  const one = async args => { const r = await git(root, args); return r.code === 0 ? r.stdout.trim() : null; };
  const [branch, head, merge] = await Promise.all([one(["symbolic-ref", "--short", "-q", "HEAD"]), one(["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]), one(["rev-parse", "-q", "--verify", "MERGE_HEAD"])]);
  const home = head?.replace(/^origin\//, "") ?? "main", w = current(), base = (w?.path === root && prOf(w)?.base) || home;
  const [both, behind] = await Promise.all([branch && one(["rev-list", "--left-right", "--count", `refs/remotes/origin/${branch}...HEAD`]), one(["rev-list", "--count", `HEAD..refs/remotes/origin/${base}`])]);
  const [theirs, ahead] = both ? both.split(/\s+/).map(Number) : [0, null];
  return { branch, base, home, ahead, theirs, behind: Number(behind ?? 0), merging: Boolean(merge) };
}

/** Keeps `canopy.git` = {folder, root, repo, hasHead, files, limited, error, stamp} right for the shown folder. */
export class Repo {
  start(cx, onVisit, onRefresh) {
    this.onVisit = onVisit; this.onRefresh = onRefresh;
    this.tick(cx);
    cx.timer.every(300, cx => this.tick(cx));
  }

  tick(cx) {
    const folder = folderNow();
    if (folder !== this.visit?.folder) {
      this.visit?.watching?.cancel();
      this.visit = { folder, next: 0, poll: 0, dirty: true };
      this.data = null;
      this.onVisit(folder, cx);
    }
    const v = this.visit, now = Date.now();
    if (!folder || v.busy || window()?.active === false && v.root) return;
    if ((v.dirty && now >= v.next) || now >= v.poll) this.refresh(v, cx);
  }

  refresh(v, cx) {
    v.busy = true; v.dirty = false;
    const started = Date.now();
    cx.spawn(async cx => {
      let data;
      try { data = await this.read(v); }
      catch (e) { data = { root: v.root ?? v.folder, repo: Boolean(v.root), hasHead: false, files: this.data?.files ?? [], error: String(e.message ?? e) }; }
      const took = Date.now() - started;
      v.busy = false; v.next = Date.now() + Math.max(400, Math.min(60000, 5 * took)); v.poll = Date.now() + Math.max(10000, 5 * took);
      if (this.visit !== v) return;
      this.watch(v, cx);
      this.data = data;
      // Every refresh is news to the viewer: a file can change again without its +/- counts changing.
      setShared("canopy.git", { ...data, folder: v.folder, stamp: Date.now() });
      await this.onRefresh(data, cx);
      cx.notify();
    });
  }

  async read(v) {
    const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: v.folder });
    if (top.code !== 0) return { root: v.folder, repo: false, hasHead: false, files: [], error: null };
    const root = v.root = top.stdout.trim();
    const [status, head] = await Promise.all([git(root, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]), git(root, ["rev-parse", "--verify", "HEAD"])]);
    if (status.code !== 0) throw new Error(status.stderr.trim());
    const hasHead = head.code === 0, entries = status.stdout.split("\0").filter(Boolean);
    const counts = hasHead && entries.length ? await git(root, ["diff", "HEAD", "--numstat", "-z", "--no-renames"]) : null;
    return { root, repo: true, hasHead, ...(hasHead ? await standing(root) : {}), files: parseStatus(entries.slice(0, MAX).join("\0"), counts?.stdout ?? ""), limited: entries.length > MAX, error: null };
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
      } catch { /* too many folders to watch: the 10 s poll carries on */ }
    });
  }
  /** Look again now: something here changed the repo. */
  now() { if (this.visit) { this.visit.dirty = true; this.visit.next = 0; } }
}
