// Closing terminals: what runs in them is ended first, so nothing keeps going, or keeps its port, without a window.
import { exec, notify, panes, run } from "herdr";
import { HERE, PYTHON } from "./data.js";

/** Ends the programs in these tabs. The tabs stay. Terminals on other machines are left to Herdr. */
export async function endPrograms(tabs) {
  const ids = panes().filter(p => tabs.some(tab => tab.id === p.tab) && /^t\w+$/.test(p.terminal ?? "")).map(p => p.terminal);
  if (!ids.length) return;
  const r = await exec(PYTHON, [`${HERE()}/close.py`, ...ids], { timeout: 210000 }).catch(e => ({ code: 1, stderr: String(e.message ?? e) }));
  if (r.code !== 0) notify({ title: "Something may still run", body: `Couldn't check what ran in the closed terminal: ${r.stderr.trim().split("\n").pop()}`, level: "warning" });
}

export async function closeTab(tab) {
  await endPrograms([tab]);
  await run("tab.close", { id: tab.id, confirmed: true });
}
