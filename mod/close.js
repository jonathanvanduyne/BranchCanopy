// Closing terminals: what runs in them is ended first, so nothing keeps going, or keeps its port, without a window.
import { hc, notify, panes, run, shared } from "herdr";
import { onWindows, tool } from "./data.js";

/** The terminals of these tabs. The ones on other machines are left to Herdr. */
export const terminalsOf = tabs => panes().filter(p => tabs.some(tab => tab.id === p.tab) && /^t\w+$/.test(p.terminal ?? ""));

/** The process of a terminal's shell, or null when it has ended. */
async function shellOf(terminal) {
  const r = await hc(["get", terminal, "--json"]);
  if (r.code !== 0) return null;
  const { pid, state } = JSON.parse(r.stdout);
  return state === "live" && pid ? String(pid) : null;
}

/** Ends the programs in these tabs. The tabs stay. */
export async function endPrograms(tabs) {
  const open = terminalsOf(tabs);
  if (!open.length) return;
  for (const end of [endStacks, endRest]) {
    try { await end(open); }
    catch (e) { notify({ title: "Something may still run", body: `Couldn't end all that ran in the closed terminal: ${e.message ?? e}`, level: "warning" }); }
  }
}

/** A dev stack gets Ctrl+C, and the time its stop command needs. */
async function endStacks(open) {
  const mine = Object.entries(shared("canopy.stackTabs") ?? {}).flatMap(([path, tab]) => open.filter(p => p.tab === tab).map(p => [path, p.terminal]));
  await Promise.all(mine.map(async ([path, terminal]) => {
    await hc(["keys", terminal, "ctrl+c"]); // refused when it has ended already. Whether it has is what counts:
    if (!(await tool("stack.py", ["ended", path], 200000, { config: true })).ended) throw new Error("its dev stack didn't stop");
  }));
}

/** On Windows, Herdr ends everything in a terminal when it closes. */
async function endRest(open) {
  if (onWindows()) return;
  const shells = (await Promise.all(open.map(p => shellOf(p.terminal)))).filter(Boolean);
  if (shells.length) await tool("close.py", shells, 20000);
}

export async function closeTab(tab) {
  await endPrograms([tab]);
  await run("tab.close", { id: tab.id, confirmed: true });
}
