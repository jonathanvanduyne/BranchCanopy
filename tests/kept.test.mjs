// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "../design/draw.mjs";
import { code } from "./code.mjs";

const { kept } = await import("../mod/kept.js"),
  files = code("kept.js");

test("only kept.js knows the keys of what the parts share", () => {
  for (const { name, text } of files) assert.doesNotMatch(text, /\b(setShared|shared)\([^)]*canopy|(?<!run\()["'`]canopy\.(?!json)/, name); // `run` gives a command
});
test("what is used is listed, and what is listed is used", () => {
  const used = new Set(files.flatMap(({ text }) => [...text.matchAll(/(?<![.\w])kept\.(\w+)\.(?:get|set)\(|\bremember\(kept\.(\w+)/g)].map(m => m[1] ?? m[2])));
  assert.deepEqual([...used].sort(), Object.keys(kept).sort());
});
test("only its owners set it", () => {
  for (const [key, { by }] of Object.entries(kept)) {
    const set = files.filter(({ text }) => new RegExp(`\\bkept\\.${key}\\.set\\(|remember\\(kept\\.${key}\\b`).test(text)).map(f => f.name);
    assert.deepEqual(set.map(f => (f === "edge.js" ? "seam.js" : f)).sort(), by, key); // edge.js has seam.js do it
  }
});
test("one drawing reads each thing once, however many cards there are", async () => {
  const { state, themeFrom } = await import("../design/draw.mjs"),
    { default: Canopy } = await import("../mod/main.js"),
    { drawing, kept } = await import("../mod/kept.js");
  const trees = n => Array.from({ length: n }, (_, i) => ({ path: `/w/${i}`, branch: `b${i}`, tickets: [], dirty: 0, stamp: "1" })),
    values = new Map([
      ["canopy.config", { repos: ["/a", "/b", "/c"], agent: ["claude"] }],
      ["canopy.local", { repos: ["/a", "/b", "/c"].map(path => ({ path, name: path.slice(1), default: "main", worktrees: trees(9) })) }],
      ["canopy.remote", { prs: [], reviews: [] }],
    ]),
    reads = new Map();
  Object.assign(state, {
    theme: themeFrom(JSON.parse(readFileSync(new URL("../theme.json", import.meta.url), "utf8"))),
    props: { part: "strip" },
    shared: {
      get(key) {
        reads.set(key, (reads.get(key) ?? 0) + 1);
        return values.get(key);
      },
      set: (key, value) => values.set(key, value),
    },
  });
  const view = new Canopy();
  view.init(null, { notify() {}, spawn() {}, timer: { every() {}, after() {} } });
  reads.clear();
  view.render({ notify() {} });
  assert.ok(reads.get("canopy.local"));
  assert.deepEqual([...reads.entries()].filter(([, n]) => n > 1), []); // prettier-ignore
  drawing(() => {
    kept.tab.set("files");
    assert.equal(kept.tab.get(), "files");
    kept.tab.set("search");
    assert.equal(kept.tab.get(), "search", "what is set meanwhile counts at once");
  });
  state.shared = new Map();
});
