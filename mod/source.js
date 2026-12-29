// The Source Control tab: what goes into the next commit, and getting the branch to and from the remote. Staging is git's own.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, notify, setShared } from "herdr";
import { TINT } from "./colors.js";
import { MARK, agentName, current, icon, nothingYet, press, prOf, script } from "./data.js";
import { git } from "./git.js";
import { parts } from "./pulls.js";
import { branchTool, fixConflicts, openPr } from "./work.js";

export const ROW = 25;
const SHOWN = 300;
const files = n => `${n} file${n === 1 ? "" : "s"}`;

/** A file row by path: the name first, so a long folder is what gets cut. */
export function pathRow(path, t, shown, color = t.foreground, id = `row-${path}`) {
  const at = path.lastIndexOf("/");
  return h_flex().id(id).cursor_pointer().w_full().h(ROW).px(12).gap(7).items_center().text_size(12.5).bg(shown === path ? t.selected : t.background).hover(s => s.bg(t.hover))
    .child(icon("mods/files/file.svg", 14, t.dim))
    .child(div().flex_none().max_w(230).truncate().text_color(color).child(path.slice(at + 1)))
    .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(path.slice(0, Math.max(0, at))));
}

export class Source {
  constructor(explorer) {
    this.explorer = explorer;
    this.message = explorer.field("Commit message", "writing", () => null);
    this.message.on("submit", (_e, cx) => this.commit(cx));
    this.messages = new Map(); // folder -> the message being written there
    this.doing = null; this.note = null;
  }
  /** Another worktree is shown: its own unfinished message comes back. */
  visit(from, to) {
    if (from) this.messages.set(from, this.message.value());
    this.note = null;
    this.message.set_value(this.messages.get(to) ?? "");
  }
  get data() { return this.explorer.repo?.data ?? null; }

  /** One thing at a time. `fn` returns what to say about it; what goes wrong is said in red, unless you moved on to another worktree. */
  go(what, cx, fn) {
    if (this.doing || !this.data?.root) return;
    const folder = this.explorer.folder, d = this.data;
    this.doing = what; this.note = null;
    cx.notify();
    cx.spawn(async cx => {
      let note;
      try { note = await fn(d.root, d); }
      catch (e) { note = { text: String(e.message ?? e), bad: true }; }
      this.doing = null;
      if (this.explorer.folder === folder) this.note = typeof note === "string" ? { text: note } : note ?? null;
      else if (note?.bad) notify({ title: `Couldn't ${what} in ${d.branch ?? "the other worktree"}`, body: note.text, level: "error", timeout: 12000 });
      this.explorer.repo.now();
      cx.notify();
    });
  }
  async git(root, args) {
    const r = await exec("git", ["--literal-pathspecs", ...args], { cwd: root, timeout: 300000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").slice(-4).join("\n"));
  }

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

  /** What is staged, or everything when nothing is. An open merge brings its own message. */
  commit(cx) {
    const d = this.data, folder = this.explorer.folder, message = this.message.value().trim();
    if (!this.ready(d)) return;
    this.go("commit", cx, async (root, d) => {
      const now = await git(root, ["ls-files", "--unmerged"]);
      if (now.stdout.trim()) throw new Error("Some files still have conflicts. Resolve and stage them first.");
      if (!d.files.some(f => f.staged) && d.files.length) await this.git(root, ["add", "-A"]);
      await this.git(root, ["commit", ...(message ? ["-m", message] : ["--no-edit"])]);
      if (this.explorer.folder === folder) this.message.set_value("");
      else this.messages.delete(folder);
    });
  }
  ready(d) { return Boolean(d?.repo && !this.doing && !d.files.some(f => f.conflict) && (d.merging || (d.files.length && this.message.value().trim()))); }

  push(cx) { this.go("push", cx, async root => { const r = await branchTool("push", root); setShared("canopy.refresh", Date.now()); return `Pushed ${r.branch}`; }); }
  update(from, cx) {
    this.go("update", cx, async root => {
      const r = await branchTool("update", root, from, "0");
      if (r.state === "conflicts") return { text: `${from} conflicts with this branch in ${files(r.files.length)}: ${r.files.map(f => f.split("/").pop()).join(", ")}. Nothing was changed.`, bad: true, fix: from };
      return r.state === "current" ? `Already up to date with ${from}` : `Merged ${from} in. Push it to share that.`;
    });
  }
  fix(from, cx) { const w = current(); if (w) this.go("merge", cx, () => fixConflicts(w, from)); }

  // --- drawing ---

  row(f, group, t, shown) {
    const staged = group === "staged", act = staged ? "Unstage" : f.conflict ? "Mark as resolved" : "Stage";
    return press(pathRow(f.path, t, shown, t[MARK[f.status]], `${group}-${f.path}`).pr(6), () => this.explorer.open(f.path, "diff"))
      .when(f.add > 0, el => el.child(div().flex_none().text_size(11).text_color(t.done).child(`+${f.add}`))).when(f.del > 0, el => el.child(div().flex_none().text_size(11).text_color(t.blocked).child(`−${f.del}`)))
      .child(div().flex_none().w(10).text_size(11).text_color(t[MARK[f.status]]).child(f.status))
      .child(this.small(`${group}-act-${f.path}`, staged ? "minus" : f.conflict ? "check" : "plus", act, t, cx => staged ? this.unstage([f.path], cx) : this.stage([f.path], cx)));
  }
  small(id, mark, tip, t, fn) {
    return press(h_flex().id(id).flex_none().w(20).h(20).items_center().justify_center().rounded(5).hover(s => s.bg(t.raised)).tooltip(tip), (_e, cx) => { cx.stop_propagation(); fn(cx); }).child(icon(mark, 12, t.muted));
  }
  group(id, words, some, color, t, shown, all) {
    if (!some.length) return [];
    return [
      h_flex().flex_none().h(26).pl(12).pr(6).gap(6).items_center().text_size(11).font_semibold().text_color(color).child(words).child(div().text_color(t.dim).child(String(some.length))).child(div().flex_1()).when(Boolean(all), el => el.child(all)),
      ...some.slice(0, SHOWN).map(f => this.row(f, id, t, shown)),
      ...(some.length > SHOWN ? [div().flex_none().px(12).py(5).text_size(11.5).text_color(t.dim).child(`And ${some.length - SHOWN} more`)] : []),
    ];
  }

  button(id, label, what, t, tip, fn, strong = false) {
    const on = this.doing === what;
    return press(h_flex().id(id).flex_none().h(26).px(9).gap(6).items_center().rounded(7).text_size(11.5).font_medium().whitespace_nowrap().bg(strong ? t.accent + TINT.soft : t.raised).text_color(strong ? t.accent : t.muted).hover(s => s.opacity(0.8)).tooltip(tip),
      (_e, cx) => { if (!this.doing) fn(cx); }).when(on, el => el.child(icon("spinner", 11, t.accent).spin(900))).child(label);
  }

  /** The branch's own row: to the remote, from it, and its pull request. */
  branch(d, w, pr, t) {
    if (!d.branch) return null;
    const home = d.branch === d.home, out = [];
    if (d.theirs > 0) out.push(this.button("pull", `Pull ${d.theirs}`, "update", t, "The remote has commits on this branch that aren't here", cx => this.update(d.branch, cx), true));
    else if (!home && (d.ahead === null || d.ahead > 0)) out.push(this.button("push", d.ahead === null ? "Publish branch" : `Push ${d.ahead}`, "push", t, d.ahead === null ? "Push the branch for the first time" : `Send ${d.ahead} ${d.ahead === 1 ? "commit" : "commits"}`, cx => this.push(cx), true));
    out.push(this.button("update", `${home ? "Pull" : "Update from"} ${d.base}${d.behind ? ` (${d.behind})` : ""}`, d.theirs ? "" : "update", t, `Merges the latest ${d.base} into this branch`, cx => this.update(d.base, cx)));
    if (!home && w && !pr) out.push(this.button("open-pr", "Open PR", "", t, "Write the pull request here, and open it", () => openPr(w)));
    return h_flex().flex_wrap().gap(6).children(out);
  }

  render(t, shown) {
    if (!this.explorer.folder) return div().p(14).text_size(12).line_height("17px").text_color(t.muted).child(nothingYet());
    const d = this.data, all = d?.files ?? [], sum = k => all.reduce((n, f) => n + f[k], 0), w = current(), pr = prOf(w), ready = this.ready(d);
    const staged = all.filter(f => f.staged), rest = all.filter(f => f.unstaged), conflicts = all.filter(f => f.conflict), theirs = pr?.mine === false;
    const note = d?.error ?? (!d ? "Loading changes…" : !d.repo ? "Not a git repository" : !all.length ? d.merging ? "The merge is resolved. Commit it to finish." : "Nothing changed since the last commit" : null);
    const label = this.doing === "commit" ? "Committing…" : d?.merging ? "Finish the merge" : staged.length ? `Commit ${staged.length} staged` : all.length ? `Commit all ${files(all.length)}` : "Commit";
    const body = v_flex().id(`source-${this.explorer.folder}`).flex_1().min_h(0).overflow_y_scrollbar().pb(6)
      .children(this.group("conflict", "Conflicts", conflicts, t.blocked, t, shown))
      .children(this.group("staged", "Staged", staged, t.done, t, shown, this.small("unstage-all", "minus", "Unstage all", t, cx => this.unstage(staged.map(f => f.path), cx))))
      .children(this.group("changed", "Changes", rest, t.muted, t, shown, this.small("stage-all", "plus", "Stage all", t, cx => this.stage(rest.map(f => f.path), cx))));
    return v_flex().flex_1().min_h(0)
      .child(h_flex().flex_none().h(32).px(12).gap(8).items_center().text_size(11.5).text_color(t.dim)
        .child(div().flex_1().min_w(0).truncate().text_color(note ? d?.error ? t.blocked : t.dim : t.muted).child(note ?? `${all.length}${d.limited ? "+" : ""} file${all.length === 1 ? "" : "s"} not committed`))
        .when(sum("add") > 0, el => el.child(div().flex_none().text_color(t.done).child(`+${sum("add")}`))).when(sum("del") > 0, el => el.child(div().flex_none().text_color(t.blocked).child(`−${sum("del")}`))))
      .child(body)
      .when(Boolean(d?.repo), el => el.child(v_flex().flex_none().p(10).gap(8).border_t(1).border_color(t.input)
        .when(Boolean(this.note), el => el.child(div().max_h(70).overflow_hidden().text_size(11.5).text_color(this.note.bad ? t.blocked : t.done).child(this.note.text))
          .when(Boolean(this.note.fix), el => el.child(h_flex().child(this.button("fix-conflicts", `Merge and have ${agentName()} fix them`, "merge", t, `Merges again, leaves the conflicts open, and asks ${agentName()} to resolve them`, cx => this.fix(this.note.fix, cx), true)))))
        .when(theirs, el => el.child(div().text_size(12).line_height("17px").text_color(t.dim).child(`This is ${pr.author ?? "a teammate"}'s branch, so there is nothing to commit or push from here.`)))
        .when(!theirs, el => el
          .child(this.explorer.box(this.message, this.explorer.writing, t))
          .child(press(h_flex().id("commit").h(28).items_center().justify_center().rounded(7).text_size(12).font_medium().bg(ready ? t.solid : t.raised).text_color(ready ? t.solid_foreground : t.dim)
            .tooltip(staged.length ? "Commits only what is staged" : "Nothing is staged, so this commits every change").child(label), (_e, cx) => this.commit(cx)))
          .children([this.branch(d, w, pr, t)].filter(Boolean)))));
  }
}
