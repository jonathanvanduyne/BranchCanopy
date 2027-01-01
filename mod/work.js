// What the buttons set going in a worktree: a message to its chat, a merge for the AI tool to finish, a pull request.
import { agents, hc, notify, openOverlay, run, spaces } from "herdr";
import { startIn } from "./allow.js";
import { agentName, argvWith, current, hostName, report, spaceOf, statusOf, tool, unsafe, worktreeOf, worktrees } from "./data.js";
import { many } from "./words.js";

export const branchTool = (...args) => tool("branch.py", args, 600000, { config: true, data: false });

const RANK = { idle: 0, done: 0, working: 1, blocked: 2 };
/** The worktree's chats, the one to write to first. */
export function chatsOf(w) {
  const all = worktrees(),
    at = new Map(spaces().map(s => [s.id, worktreeOf(s, all)?.path]));
  return agents()
    .filter(a => at.get(a.space) === w.path)
    .sort((a, b) => (RANK[a.status] ?? 1) - (RANK[b.status] ?? 1) || Number(Boolean(b.focused)) - Number(Boolean(a.focused)));
}

/** Sends `text` to the worktree's chat and shows it, or starts one with it. A chat that waits for an answer is left alone:
 *  what is typed there would be the answer. In a teammate's worktree it asks before it starts one. Returns whether it was sent. */
export async function askAgent(w, text) {
  const chat = chatsOf(w)[0],
    space = spaceOf(w);
  try {
    if (!chat) {
      if (unsafe(w)) throw new Error(unsafe(w));
      return await startIn(w, { space: space?.id, folder: w.path, name: agentName(), argv: argvWith(text) });
    }
    run("tab.select", { id: chat.tab });
    return await deliver(chat, text);
  } catch (e) {
    report(`Couldn't send it to ${agentName()}`, e, w);
    return false;
  }
}

async function deliver(chat, text) {
  if (statusOf(chat) === "blocked") {
    notify({
      title: `${agentName()} is waiting for your answer`,
      body: "Answer it in the chat first, then send this again.",
      level: "warning",
      timeout: 9000,
    });
    return false;
  }
  const r = await hc(["send", "--", chat.address, text]);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || "The chat didn't take it");
  return true;
}
/** The same for exactly this chat, by its terminal. It never starts another one. */
export async function sendTo(terminal, text) {
  try {
    const chat = agents().find(a => a.address === terminal);
    if (!chat) throw new Error("It doesn't run anymore. What you wrote is still here"); // a plain terminal would take it for a command
    return await deliver(chat, text);
  } catch (e) {
    report(`Couldn't send it to ${agentName()}`, e, current());
    return false;
  }
}

/** Merges the base in, leaves the conflicts open, and has the AI tool work through them. Returns what happened, in words. */
export async function fixConflicts(w, base) {
  const r = await branchTool("update", w.path, base ?? "", "1"),
    from = base || "the main branch";
  if (r.state !== "conflicts")
    return r.state === "current" ? `Already up to date with ${from}` : `Merged ${from} without conflicts. Push it to update ${hostName(w.repo)}.`;
  const sent = await askAgent(
    w,
    [
      `I merged ${from} into this branch and left the merge open. These files have conflicts:`,
      r.files.map(f => `- ${f}`).join("\n"),
      "Resolve them. Look at what each side was trying to do before you choose, and keep both where they fit together. Run the tests that cover these files. If the right result isn't clear, ask me instead of guessing.",
      "Then commit the merge, but don't push it. Tell me what you decided for each file.",
    ].join("\n\n"),
  );
  return sent ? `${agentName()} is working on ${many(r.files.length, "conflict")}` : "The merge is open, and its conflicts still need resolving";
}

export const openPr = w =>
  openOverlay({ mod: "canopy", kind: "dialog", modal: true, width: 600, height: 560, props: { part: "pr", repo: w.repo, path: w.path } });
