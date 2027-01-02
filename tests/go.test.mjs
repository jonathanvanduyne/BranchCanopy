// Run: node --test tests/*.mjs. The tests start from the menu at once, but only when you said before which command that is.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cx, state, themeFrom } from "../design/draw.mjs";
const { Tests } = await import("../mod/tests.js"),
  { openTests, worktrees } = await import("../mod/data.js"),
  { kept } = await import("../mod/kept.js");

const command = [{ folder: "", command: "npm test" }];
async function opened(t, { now = command, result = null, reviews = [], go = true } = {}) {
  const works = [];
  t.mock.method(cx, "spawn", fn => works.push(fn(cx)));
  Object.assign(state, {
    theme: themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8"))),
    overlays: [],
    exec: async () => ({ code: 0, stdout: JSON.stringify({ now, options: command }), stderr: "" }),
    shared: new Map([
      ["canopy.config", { repos: ["/shop"] }],
      ["canopy.local", { repos: [{ path: "/shop", name: "shop", host: "github", worktrees: [{ path: "/shop/a", branch: "a", tickets: [] }] }] }],
      ["canopy.remote", { prs: [], reviews }],
      ["canopy.tests", result ? { "/shop/a": result } : {}],
    ]),
  });
  openTests(worktrees()[0], { go });
  state.props = { ...state.overlays[0].props, overlay: "1" };
  new Tests().init(null, cx);
  await Promise.all(works);
  state.exec = null;
  return kept.testAsk.get()?.path ?? null;
}
test("with a saved command they run", async t => assert.equal(await opened(t), "/shop/a"));
test("a command that was only suggested waits for you", async t => assert.equal(await opened(t, { now: [] }), null));
test("a result is shown, and not run over", async t => assert.equal(await opened(t, { result: { state: "failed", failures: [], ran: [], alone: [] } }), null));
test("a teammate's code runs only when you press the button there", async t =>
  assert.equal(await opened(t, { reviews: [{ repo: "/shop", branch: "a", author: "pia", number: 4, title: "x", url: "u" }] }), null));
