// Run: node --test tests/*.mjs. What a new worktree is for, in your own words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cx, state, themeFrom } from "../design/draw.mjs";
const { New } = await import("../mod/new.js"),
  { kept } = await import("../mod/kept.js");

test("your own words are kept for it, and neither a ticket nor a link that couldn't be read", () => {
  const made = (typed, found) => {
    Object.assign(state, {
      theme: themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8"))),
      props: { part: "new", repo: "/shop", overlay: "1" },
      shared: new Map([
        ["canopy.config", { repos: ["/shop"], agent: ["claude"], tickets: "github" }],
        ["canopy.local", { repos: [{ path: "/shop", name: "shop", host: "github", worktrees: [] }] }],
      ]),
    });
    const n = new New();
    n.init(null, cx);
    n.paste.set_value(typed);
    n.found = found;
    n.name.set_value("owls");
    n.reading = false;
    n.create(cx);
    return kept.job.get().words;
  };
  assert.equal(made("Teach the owls", { key: null, title: "Teach the owls", branch: "owls" }), "Teach the owls");
  assert.equal(made("#42", { branch: "42-owls", key: "42", title: "Owls" }), null);
  assert.equal(made("https://github.com/other/repo/issues/9", null), null);
  assert.equal(made("https://example.com/plan", { key: null, title: "", branch: "" }), null);
});
