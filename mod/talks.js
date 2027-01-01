// The chats with Claude Code as messages: which terminals have one, what Claude Code asks in them, and your answers. talk.py does the reading. What is drawn
// is in talk.js.
import { agents, panes, spaces } from "herdr";
import { AGENTS, argv, isClaude, prefers, report, tool, worktreeOf, worktrees } from "./data.js";
import { kept } from "./kept.js";

/** The command that starts a chat, so that BranchCanopy hears what is asked in it. Another AI tool, and a command of yours that brings settings of its own,
 * stay as they are: those show in their terminal. */
export function heard(args) {
  const file = kept.talk.get()?.file;
  return file && prefers("messages") && isClaude(args) && !args.some(a => /^--settings(=|$)/.test(a)) ? [args[0], "--settings", file, ...args.slice(1)] : args;
}

/** The terminal of the tab that shows, if its chat can show as messages. Claude Code has to run there: once you quit it, that is a plain terminal again. */
export function terminalOf(space = spaces().find(s => s.active)) {
  const tab = space?.tabs.find(t => t.active),
    pane = tab && panes().find(p => p.tab === tab.id && p.terminal);
  return pane && sessionOf(pane.terminal) && agents().some(a => a.address === pane.terminal) ? pane.terminal : null;
}
/** The chat that runs there, by its own id: a terminal's name goes to another one later. */
export const sessionOf = terminal => kept.talk.get()?.chats?.[terminal] ?? null;
/** Does it show as messages? What you chose last for this chat, or else what you chose last for any. */
export function asMessages(terminal) {
  const views = kept.talkViews.get() ?? {};
  return Boolean(terminal) && prefers("messages") && (views[sessionOf(terminal)] ?? views.last ?? "messages") === "messages";
}
export function showAs(terminal, view, always = true) {
  const views = kept.talkViews.get() ?? {},
    live = Object.values(kept.talk.get()?.chats ?? {}).filter(s => views[s]);
  kept.talkViews.set({ last: always ? view : views.last, ...Object.fromEntries(live.map(s => [s, views[s]])), [sessionOf(terminal)]: view });
}
/** Commands of Claude Code that open something in its terminal. */
export const opensMenu = text =>
  /^\/(agents|config|context|cost|doctor|effort|export|help|hooks|ide|login|logout|mcp|memory|model|permissions|plugin|resume|rewind|settings|status|statusline|tasks|terminal-setup|theme|usage|vim)\b/.test(
    text,
  );

/** What Claude Code waits for in this chat: the oldest one, or null. */
export const askIn = terminal => asksIn(terminal)[0] ?? null;
export const asksIn = terminal => kept.talk.get()?.asks?.filter(a => a.terminal === terminal) ?? [];

/** Text that you are asked about, with what can't be seen made visible: nothing may look like something else. */
export const plainly = text => String(text).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, c => `<U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}>`); // prettier-ignore

const FILES = ["file_path", "notebook_path", "old_string", "new_string", "new_source", "content", "edits"];
/** What the card of a permission draws in a way of its own, by tool. */
const DRAWN = { Bash: ["command", "description"], Write: FILES, Edit: FILES, MultiEdit: FILES, NotebookEdit: FILES, WebFetch: ["url"], Read: ["file_path"], ExitPlanMode: ["plan"] }; // prettier-ignore
/** Everything else that goes with it: [[name, value]]. Your yes counts for all of it, so all of it shows. */
export const besides = ({ tool, input }) =>
  Object.entries(input ?? {})
    .filter(([name, value]) => !DRAWN[tool]?.includes(name) && value !== false && value !== null)
    .map(([name, value]) => [name, typeof value === "string" ? value : JSON.stringify(value, null, 1)]);

/** Where a rule counts, the widest first. */
const REACH = [
  ["userSettings", "in every project"],
  ["projectSettings", "for everybody in this repository"],
  ["localSettings", "in this repository, for you"],
  ["session", "until this chat ends"],
];
/** [button, what it means exactly] for "don't ask again", from what Claude Code offers with its question, or null. */
export function alwaysOf(offers = []) {
  if (!offers?.length) return null;
  const rules = offers.flatMap(o =>
      o.type === "addRules" && o.behavior === "allow"
        ? (o.rules ?? []).map(r => (r.ruleContent ? `${r.toolName}: ${r.ruleContent}` : `${r.toolName}, whatever it does`))
        : [],
    ),
    folders = offers.flatMap(o => (o.type === "addDirectories" ? (o.directories ?? []) : [])),
    edits = offers.some(o => o.type === "setMode" && o.mode === "acceptEdits"),
    reach = REACH.find(([to]) => offers.some(o => (o.destination ?? "session") === to));
  if (
    rules.length + folders.length + Number(edits) === 0 ||
    offers.some(o => !["addRules", "addDirectories", "setMode"].includes(o.type) || (o.type === "setMode" && o.mode !== "acceptEdits"))
  )
    return null;
  if (!reach) return null;
  const all = [...rules, ...folders.map(f => `files in ${f}`), ...(edits ? ["every change to a file"] : [])];
  return [edits && !rules.length ? "Allow all edits" : "Always allow", `${plainly(all.join(", "))}, ${reach[1]}`];
}
/** What an edit takes away and adds: [["-", lines], ["+", lines], [" ", lines]], with one line around them that stays. */
export function changesOf({ edits, old_string = "", new_string, new_source, content }) {
  const one = (before, after) => {
    const a = before ? before.split("\n") : [],
      b = after ? after.split("\n") : [];
    let from = 0,
      end = 0;
    while (from < Math.min(a.length, b.length) && a[from] === b[from]) from++;
    while (end < Math.min(a.length, b.length) - from && a.at(-1 - end) === b.at(-1 - end)) end++;
    return [
      [" ", a.slice(Math.max(0, from - 1), from)],
      ["-", a.slice(from, a.length - end)],
      ["+", b.slice(from, b.length - end)],
      [" ", a.slice(a.length - end, a.length - end + 1)],
    ].filter(([, lines]) => lines.length);
  };
  return Array.isArray(edits) ? edits.flatMap(e => one(e?.old_string, e?.new_string)) : one(old_string, new_string ?? new_source ?? content ?? "");
}

/** The things that Claude Code did one after the other, in one line each kind: [{ k: "deeds", items }] between the messages. Edits stay apart, since you want
 * to see which file. */
export function grouped(items) {
  const out = [];
  for (const item of items) {
    const last = out.at(-1);
    if (item.k !== "did") out.push(item);
    else if (last?.k === "deeds") last.items.push(item);
    else out.push({ k: "deeds", id: `deeds-${item.id}`, items: [item] });
  }
  return out;
}
const SAID = {
  read: n => (n === 1 ? "Read a file" : `Read ${n} files`),
  search: n => (n === 1 ? "Searched" : `Searched ${n} times`),
  run: n => (n === 1 ? "Ran a command" : `Ran ${n} commands`),
  web: n => (n === 1 ? "Looked something up" : `Looked up ${n} things`),
  helper: n => (n === 1 ? "Asked a helper" : `Asked ${n} helpers`),
  skill: n => (n === 1 ? "Used a skill" : `Used ${n} skills`),
  edit: n => (n === 1 ? "Changed a file" : `Changed ${n} files`),
  other: n => (n === 1 ? "Used a tool" : `Used ${n} tools`),
};
/** What a group of them came to, in words: "Read 4 files, ran 2 commands". A file that was read twice counts once. */
export function summed(items) {
  const kinds = new Map();
  for (const i of items) kinds.set(i.kind, (kinds.get(i.kind) ?? new Set()).add(["read", "edit"].includes(i.kind) ? i.about : i.id));
  const words = [...kinds].map(([kind, all]) => SAID[kind](all.size));
  return words.map((w, i) => (i ? w[0].toLowerCase() + w.slice(1) : w)).join(", ");
}

/** What you may want to say next: [words on the button, what it writes]. From what is known here, so that nobody has to be asked. `last`: the last thing that
 * Claude Code said, `state`: { changed, tests, comments, ahead, pull }. */
export function suggestions({ last = "", changed = 0, tests = null, comments = 0, ahead = 0, pull = false }) {
  const out = [];
  if (/(shall|should|want me to|would you like|do you want)[^?]*\?\s*$/i.test(last)) out.push(["Yes", "Yes, please."], ["Not yet", "Not yet. "]);
  if (tests === "failed")
    out.push(
      ["Fix the tests", "The tests fail. Find out why and fix it."],
      ["Why do they fail?", "Why do the tests fail? Explain it, and change nothing yet."],
    );
  if (comments > 0) out.push(["Answer the comments", "Look at the open comments on the pull request, and propose what to do about each. Change nothing yet."]);
  if (changed > 0) {
    if (tests !== "passed" && tests !== "failed") out.push(["Run the tests", "Run the tests that cover what you changed, and fix what fails."]);
    out.push(
      ["What changed here?", "Tell me what changed on this branch and why, in a few short points."],
      ["Commit", "Commit this, with a short message. Don't push it."],
    );
  } else if (ahead > 0 && !pull) out.push(["Open a pull request", "Push the branch and open a pull request. Show me its text first."]);
  if (!out.length)
    out.push(
      ["Make a plan", "Make a plan for this branch and ask me what is unclear. Change nothing yet."],
      ["Explain this branch", "What is this branch about, and how far is it?"],
    );
  return out.slice(0, 4);
}

/** Asks talk.py, and tells the rest of the window: often while something goes on, seldom while nothing does. The header runs it. */
export class Talks {
  look(cx) {
    if (!kept.config.get()) return;
    if (!prefers("messages") || !isClaude(argv())) {
      if (kept.talk.get()) (kept.talk.set(null), kept.messages.set(null));
      return;
    }
    const space = spaces().find(s => s.active),
      open = terminalOf(space),
      show = asMessages(open) ? open : null;
    if (show !== this.show) {
      this.show = show;
      this.due = 0;
      kept.messages.set(show && { terminal: show });
    }
    const talk = kept.talk.get();
    if (talk && !talk.asks.length && !show && !agents().length) return; // no chat anywhere
    if (this.busy || (Date.now() < (this.due ?? 0) && !(kept.messages.get()?.sent > (this.sent ?? 0)))) return;
    this.sent = kept.messages.get()?.sent ?? 0;
    this.busy = true;
    cx.spawn(async () => {
      try {
        await this.ask(show);
        this.failed = 0;
      } catch (e) {
        this.failed = (this.failed ?? 0) + 1;
        if (this.failed === 5) report("Couldn't read the chat", e); // once could be chance
      } finally {
        this.busy = false;
        const soon = kept.talk.get()?.asks.length || Date.now() - this.sent < 20000,
          works = agents().some(a => a.space === space?.id && a.status === "working");
        this.due = Date.now() + (soon ? 500 : works ? 1000 : show ? 1500 : 3000);
      }
    });
  }
  async ask(show) {
    const before = kept.talk.get(),
      file = this.file ?? (this.file = (await tool("talk.py", ["prepare"], 20000)).file),
      live = new Set(panes().flatMap(p => (p.terminal ? [p.terminal] : [])));
    const listen = Object.keys(before?.chats ?? {}).filter(x => live.has(x) && asMessages(x)),
      got = await tool("talk.py", ["look", JSON.stringify({ listen, show })], 20000);
    await this.clean(Object.keys(got.chats));
    if (got.stamp && show === this.show && (got.stamp !== kept.messages.get()?.stamp || !kept.messages.get()?.terminal))
      kept.messages.set({ ...kept.messages.get(), terminal: show, stamp: got.stamp });
    const done = kept.talk.get()?.done ?? [],
      now = {
        file,
        chats: Object.fromEntries(Object.entries(got.chats).filter(([x]) => live.has(x))),
        asks: got.asks.filter(a => live.has(a.terminal) && !done.includes(a.id)).map(a => ({ ...a, ...placeOf(a.terminal) })),
        done,
      };
    if (JSON.stringify(now) !== JSON.stringify(kept.talk.get())) kept.talk.set(now);
  }
  /** Forgets chats whose Claude Code is gone for a while: it was killed, or Herdr started anew and gives the terminal's name to another one. */
  async clean(chats) {
    const live = new Set(agents().map(a => a.address));
    this.lost = Object.fromEntries(chats.filter(x => !live.has(x)).map(x => [x, this.lost?.[x] ?? Date.now()]));
    const gone = Object.keys(this.lost).filter(x => Date.now() - this.lost[x] > 20000);
    if (gone.length) await tool("talk.py", ["forget", ...gone], 20000);
  }
}
/** You sent something: it may show at any moment. */
export const listenSoon = () => kept.messages.set({ ...kept.messages.get(), sent: Date.now() });
/** The tab and the worktree that a terminal is in. */
function placeOf(terminal) {
  const tab = panes().find(p => p.terminal === terminal)?.tab,
    space = tab && spaces().find(s => s.tabs.some(t => t.id === tab));
  return { tab, path: space ? (worktreeOf(space, worktrees())?.path ?? null) : null };
}
/** Gives a question its answer. It leaves the window at once. */
export async function answer(ask, what) {
  const now = kept.talk.get();
  kept.talk.set({ ...now, asks: now.asks.filter(a => a.id !== ask.id), done: [...(now.done ?? []), ask.id].slice(-30) }); // a look that is under way may still bring it
  try {
    await tool("talk.py", ["answer", ask.id, JSON.stringify(what)], 20000);
  } catch (e) {
    report(`Couldn't answer ${AGENTS.claude.name}`, e);
  }
}
