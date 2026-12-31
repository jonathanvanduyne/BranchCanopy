// Run: node --test tests/*.mjs. While the window is locked, the dialog that says why can't be lost.
import assert from "node:assert/strict";
import test from "node:test";
import { state } from "../design/draw.mjs";
const { default: Canopy } = await import("../mod/main.js"),
  { tool } = await import("../mod/data.js");

const closed = async (part, job) => {
  Object.assign(state, { props: { part, overlay: "1" }, overlays: [], shared: new Map([["canopy.job", job]]) });
  await new Canopy().close();
  return state.overlays.map(o => o.props.part);
};
test("Escape on it brings it back, until the job is over", async () => {
  const going = { id: "1", kind: "create", state: "running", steps: [] };
  for (const part of ["new", "remove", "progress"]) assert.deepEqual(await closed(part, going), ["progress"], part);
  assert.deepEqual(await closed("progress", null), []);
  assert.deepEqual(await closed("progress", { ...going, state: "failed" }), []);
  assert.deepEqual(await closed("setup", going), [], "another dialog has nothing to do with it");
});
test("only what talks to the code host has its errors put in other words", async () => {
  const said = "Error\nssh: connect to host db port 22: refused";
  state.exec = async () => ({ code: 1, stdout: "", stderr: said });
  const error = file => tool(file, ["x"], 1).then(assert.fail, e => e);
  assert.equal((await error("branch.py")).fix, "again");
  assert.equal((await error("stack.py")).message, "ssh: connect to host db port 22: refused");
  state.exec = null;
});
