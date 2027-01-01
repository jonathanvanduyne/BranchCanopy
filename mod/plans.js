// The plans on the boards, as plan.py keeps them, and what became of them: the plan next to what git says has changed.
import { agents, layout, readTextFile } from "herdr";
import { foldsOf } from "./arrange.js";
import { showBoard } from "./board.js";
import { DATA, argv, current, isClaude, prefers, report, spaceOf, statusOf, tool } from "./data.js";
import { kept } from "./kept.js";

/** The plan of a worktree, or null. */
export const planOf = w => (prefers("plan_board") && w && kept.plans.get()?.[w.path]) || null;

/** What became of the plan's files: { files: [each, with `done`], extra: [{ path, status }] }. `changed`: what the branch changed and what isn't committed yet,
 * [{ path, status }]. A renamed file is done when the new one is there and the old one gone. */
export function against(files, changed) {
  const now = new Map(changed.map(f => [f.path, f.status]));
  const done = f =>
      f.change === "remove"
        ? now.get(f.path) === "D"
        : f.change === "rename"
          ? now.has(f.path) && now.get(f.path) !== "D" && now.get(f.from) === "D"
          : now.has(f.path) && now.get(f.path) !== "D",
    planned = new Set(files.flatMap(f => [f.path, f.from].filter(Boolean)));
  return {
    files: files.map(f => ({ ...f, done: done(f) })),
    extra: [...now].filter(([path]) => !planned.has(path)).map(([path, status]) => ({ path, status })),
  };
}
/** What git says about a worktree, if it is the one that shows: files that aren't committed count over what the branch did to them. */
export function changedIn(w) {
  const git = kept.git.get();
  if (!git || git.root !== w?.path) return null;
  return [...new Map([...(git.all ?? []), ...(git.files ?? [])].map(f => [f.path, f])).values()];
}
/** The files in their folders: [{ folder, files }], in the order of their paths, those at the top first. */
export function byFolder(files) {
  const folders = new Map();
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path, "en"))) {
    const folder = f.path.slice(0, f.path.lastIndexOf("/") + 1);
    folders.set(folder, [...(folders.get(folder) ?? []), f]);
  }
  return [...folders].map(([folder, files]) => ({ folder, files })).sort((a, b) => Number(Boolean(a.folder)) - Number(Boolean(b.folder)));
}
const SIGNS = { add: "+", edit: "~", rename: "→", remove: "-" };
export const signOf = change => SIGNS[change] ?? "~";
/** The plan as Markdown, to paste somewhere. */
export function asText(plan) {
  const list = (title, rows) => (rows.length ? [`## ${title}`, "", ...rows, ""] : []);
  return [
    `# ${plan.title}`,
    "",
    ...list(
      "Steps",
      plan.steps.map(s => `- [${s.state === "done" ? "x" : " "}] ${s.text}`),
    ),
    ...list(
      "Files",
      plan.files.map(
        f => `- \`${f.path}\` ${{ add: "is new", edit: "changes", rename: `was \`${f.from}\``, remove: "goes" }[f.change]}${f.why ? `: ${f.why}` : ""}`,
      ),
    ),
    ...list(
      "Tables",
      plan.tables.map(t => `- **${t.name}**: ${t.columns.map(c => `${c.change === "add" ? "+" : c.change === "remove" ? "-" : ""}${c.name}`).join(", ")}`),
    ),
    ...list(
      "Decided",
      plan.decisions.map(d => `- ${d}`),
    ),
    ...list(
      "Still open",
      plan.questions.map(q => `- ${q}`),
    ),
    ...list(
      "What could go wrong",
      plan.risks.map(r => `- ${r}`),
    ),
  ]
    .join("\n")
    .trim();
}

/** Keeps `kept.plans` as it is on the disk. The header runs it. */
export class Plans {
  look(cx) {
    this.teach();
    if (!prefers("plan_board") || this.busy) return;
    this.busy = true;
    cx.spawn(async () => {
      try {
        await this.guess();
        const text = (await readTextFile(`${DATA()}/plans.json`)) ?? "{}";
        if (text === this.text) return;
        const before = planOf(current())?.at,
          first = this.text === undefined;
        kept.plans.set(JSON.parse(text));
        this.text = text;
        // You are planning, with nothing beside the chat: then a new plan shows by itself.
        const now = planOf(current())?.at;
        if (!first && now && !before && foldsOf(layout()).files) showBoard(true);
      } catch {
        /* it is being written: the next look has it */
      } finally {
        this.busy = false;
      }
    });
  }
  /** Tells your AI tool about the board, or takes that back when you turned it off: when the window opens, and when that setting or the tool changed. */
  teach() {
    const how = JSON.stringify([prefers("plan_board"), kept.config.get()?.agent]);
    if (!kept.config.get() || this.taught === how) return;
    this.taught = how;
    tool("plan.py", ["teach", prefers("plan_board") ? "on" : "off"], 60000).catch(e => report("Your AI tool wasn't told about the plan board", e));
  }
  /** Claude Code asks for a yes to its plan: if it wrote none on the board, that one is taken. Once each time that it stops. */
  async guess() {
    const w = current(),
      space = w && spaceOf(w),
      agent = space && agents().find(a => a.space === space.id),
      status = agent && statusOf(agent),
      now = `${w?.path} ${status}`;
    if (this.was === now) return;
    this.was = now;
    if (!status || status === "working" || !isClaude(argv()) || (planOf(w) && !planOf(w).guessed)) return;
    await tool("plan.py", ["read", w.path], 20000).catch(() => null);
  }
}
