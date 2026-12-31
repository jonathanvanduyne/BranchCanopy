// The steps of a job as a timeline: what is done, what it does now, and what is still to come. Without imports, so that Node can test it.

const ABOUT = {
  "Getting the latest": "Asking the remote for the newest commits",
  "Checking out the files": "They get a folder of their own",
  "Pushing the branch": "So that it is on the remote from the start",
  "Opening a terminal": "The AI tool waits until you start it",
  "Loading the files": "Almost there",
  "Checking it once more": "Nothing may have changed since you looked",
  "Stopping its app": "And what it started",
  "Closing its chats and terminals": "Their programs end first",
  "Cleaning up its data": "With the project's own command",
  "Deleting the folder": "The last step",
  "Taking it back": "The folder, the branch, and what was pushed of it",
};
/** The steps that a job is known to take. It may skip one, and removing may have more. */
export function planned({ kind, existing, local, plain, main, to }, agent) {
  const open = [plain ? "Opening a terminal" : `Starting ${agent}`, "Loading the files"];
  if (kind === "create") return ["Getting the latest", "Checking out the files", ...(existing || local ? [] : ["Pushing the branch"]), ...open];
  return kind === "open" ? open : ["Checking it once more", main ? `Switching to ${to}` : "Deleting the folder"];
}
/** [{name, about, state: "done" | "now" | "later", took}]. `took`: how many seconds a step that is done lasted. Without a step yet, the first is the one it is
 * at once it runs. */
export function timeline(job, agent) {
  const plan = planned(job, agent),
    did = job.steps ?? [],
    times = job.times ?? [],
    at = plan.indexOf(did.filter(s => plan.includes(s)).at(-1));
  const later = job.cancel ? [] : plan.slice(at + 1),
    running = ["asked", "running"].includes(job.state);
  const all = [
    ...did.map((name, i) => ({
      name,
      state: i < did.length - 1 ? "done" : "now",
      took: times[i + 1] && times[i] ? Math.round((times[i + 1] - times[i]) / 1000) : null,
    })),
    ...later.map((name, i) => ({ name, state: running && !did.length && !i ? "now" : "later", took: null })),
  ];
  return all.map(s => ({ ...s, about: ABOUT[s.name] ?? (s.name === `Starting ${agent}` ? "In a terminal of its own" : "") }));
}
