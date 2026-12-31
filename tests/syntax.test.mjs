// Run: node --test tests/*.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { CODE, THEMES } from "../mods/canopy/colors.js";
import { FILES, LANGUAGES, NAMES, PROGRAMS } from "../mods/canopy/languages.js";
import { colors, editorSyntax, firstLineOf, highlightJob, highlightStep, langOf, lineSpans, renderLine } from "../mods/canopy/syntax.js";

/** What has a kind in a text, as "kind:text", without the signs. */
const read = (text, lang) => {
  let state = [];
  return text.split("\n").flatMap(line => {
    const r = lineSpans(line, lang, state);
    state = r.state;
    return r.spans.filter(s => s.kind !== "operator" && s.kind !== "punctuation").map(s => `${s.kind}:${line.slice(s.start, s.end)}`);
  });
};
const has = (text, lang, ...wanted) => {
  const got = read(text, lang);
  for (const w of wanted) assert.ok(got.includes(w), `${lang}: ${w} is not in ${got.join(" | ")}`);
};
const run = (rows, lang) => {
  const job = highlightJob(rows, lang);
  let done;
  while (!(done = highlightStep(job, 5)));
  return done;
};

test("a file's language, by its name or its first line", () => {
  const cases = {
    "a/b.ts": "js",
    "App.vue": "html",
    "x.PY": "python",
    "Dockerfile.dev": "docker",
    Makefile: "make",
    "a.constructor": null,
    ".env.local": "toml",
    ".zshrc": "shell",
    "schema.graphql": "graphql",
    "notes.txt": null,
    LICENSE: null,
  };
  for (const [path, lang] of Object.entries(cases)) assert.equal(langOf(path), lang, path);
  for (const [first, lang] of [
    ["#!/bin/sh", "shell"],
    ["#!/usr/bin/env python3", "python"],
    ["#!/usr/bin/env -S node --no-warnings", "js"],
    ["#!/usr/bin/python3.12", "python"],
    ["hello", null],
  ])
    assert.equal(langOf("bin/run", first), lang, first);
  for (const lang of [...Object.values(FILES), ...NAMES.map(n => n[1]), ...Object.values(PROGRAMS)]) assert.ok(LANGUAGES[lang], lang);
});
test("the first line that a diff tells", () => {
  assert.equal(firstLineOf(["@@ -1,2 +1,2 @@", "-#!/bin/sh", "+#!/bin/bash", " x"]), "#!/bin/bash");
  assert.equal(firstLineOf(["@@ -0,0 +1 @@", "+#!/bin/sh"]), "#!/bin/sh");
  assert.equal(firstLineOf(["@@ -9,2 +9,2 @@", " x"]), "");
  assert.equal(firstLineOf([]), "");
});

test("TypeScript, with templates, regular expressions and tags", () => {
  has("const n: number = f(1_000, 0xff) // why", "js", "keyword:const", "type:number", "function:f", "number:1_000", "number:0xff", "comment:// why");
  has("class Card extends View {}", "js", "type:Card", "type:View");
  assert.deepEqual(read("`a ${b ? `c ${1}` : { d: 2 }} e`", "js"), ["string:`a ", "string:`c ", "number:1", "string:`", "number:2", "string: e`"]);
  has("x = a / b / c; y = s.replace(/[/\"]+/g, '')", "js", 'string:/[/"]+/g', "function:replace");
  assert.ok(!read("x = a / b / c", "js").some(s => s.startsWith("string")));
  has('return <div className="a">{x}</div>', "js", "variable:<div", 'string:"a"', "variable:</div");
  has("a.class.default = 'it\\'s'", "js", "variable:class", "variable:default", "string.escape:\\'");
});
test("comments and strings over several lines end where they end", () => {
  assert.deepEqual(read("/* a\nif\n*/ if", "js"), ["comment:/* a", "comment:if", "comment:*/", "keyword:if"]);
  assert.deepEqual(read('x = """a\nif "b"\n""" if', "python"), ['string:"""a', 'string:if "b"', 'string:"""', "keyword:if"]);
  assert.deepEqual(read("/* a /* b */ c */ fn", "rust"), ["comment:/* a /* b */ c */", "keyword:fn"]);
  assert.deepEqual(read("cat <<'EOF' | sh\nif $x\nEOF\nfi", "shell"), ["function:cat", "keyword:<<'EOF'", "string:if $x", "keyword:EOF", "keyword:fi"]);
  assert.deepEqual(read("a '1\n2' b", "sql"), ["string:'1", "string:2'"]);
  assert.deepEqual(read('"open\nif', "js"), ["keyword:if"]); // a quote that is never closed colors nothing below
});
test("the other languages", () => {
  has(
    "@app.get('/x')\nasync def show(self, n: int = None) -> bool:\n  return True # ok",
    "python",
    "function:@app.get",
    "function:show",
    "constant:self",
    "type:int",
    "constant:None",
    "boolean:True",
    "comment:# ok",
  );
  has("func (s *Server) Run(ctx context.Context) error { return nil }", "go", "keyword:func", "function:Run", "type:error", "constant:nil");
  has(
    "impl<'a> Foo<'a> { fn go(&self) -> Option<u8> { println!(\"{}\\n\", 'x') } }",
    "rust",
    "constant:'a",
    "function:go",
    "type:u8",
    "function:println!",
    "string:'x'",
    "string.escape:\\n",
  );
  has('echo "hi $name" ${x#a} # no\nX=1', "shell", "function:echo", "variable:$name", "variable:${x#a}", "comment:# no", "variable:X");
  has("SELECT id FROM users WHERE name = 'a''b' -- all", "sql", "keyword:SELECT", "keyword:FROM", "comment:-- all", "string.escape:''");
  has(
    "query Me($id: ID!) { user(id: $id) { ...Card } }\ntype User { id: ID! }",
    "graphql",
    "keyword:query",
    "function:Me",
    "variable:$id",
    "type:ID",
    "type:User",
  );
  has('{ "a": "b", "n": [1, true, null] }', "json", 'variable:"a"', 'string:"b"', "number:1", "boolean:true", "constant:null");
  has(
    "on:\n  push: # why\n  - name: Run it\n    ok: true\n    url: http://x/y#z",
    "yaml",
    "variable:on",
    "variable:push",
    "comment:# why",
    "variable:name",
    "boolean:true",
  );
  assert.ok(!read("url: http://x/y#z", "yaml").some(s => s.startsWith("comment")));
  has("[tool.x]\nname = 'a' # b\non = true", "toml", "type:[tool.x]", "variable:name", "string:'a'", "comment:# b", "boolean:true");
  has(
    ".card:hover, #id { color: #fff; margin: 0 1.5rem; --gap: var(--x) }",
    "css",
    "type:.card",
    "constant::hover",
    "variable:color",
    "number:#fff",
    "number:1.5rem",
    "variable:--gap",
    "function:var",
  );
  has("# Title\n- a `b` [c](https://d)\n```js\nif\n```\ntext", "markdown", "keyword:# Title", "string:`b`", "function:[c]", "keyword:```js", "string:if");
  has('def go\n  puts "a #{@b}" if x == :sym\nend', "ruby", "function:go", "variable:@b", "constant::sym", "keyword:end");
  has("FROM node:22 AS build\nRUN npm ci", "docker", "keyword:FROM", "keyword:AS", "keyword:RUN");
});
test("a page goes on with its script's and its style's own language, and comes back", () => {
  has(
    '<script setup lang="ts">\nconst a = `b\n</div>`\n</script>\n<template><a :href="x">hi</a></template>\n<style>\n.a { color: red }\n</style>\n<!-- c\nd -->',
    "html",
    "variable:<script",
    "constant:setup",
    'string:"ts"',
    "keyword:const",
    "string:</div>`",
    "variable:</script>",
    "constant::href",
    "type:.a",
    "variable:color",
    "variable:</style>",
    "comment:<!-- c",
    "comment:d -->",
  );
});

test("a diff keeps what is open in the old file and in the new one apart", () => {
  const rows = [
    ["@", ""],
    [" ", "a"],
    ["-", "/* old"],
    ["+", "if"],
    ["-", "if */"],
    [" ", "if"],
    ["@", "x"],
    [" ", "if"],
  ].map(([kind, text]) => ({ kind, text }));
  assert.deepEqual(
    run(rows, "js").map(s => s.map(x => x.kind)),
    [[], [], ["comment"], ["keyword"], ["comment"], ["keyword"], [], ["keyword"]],
  );
});
test("spans are in order, inside their line, and of a kind that has a color, for every language and any text", () => {
  const texts = readdirSync(new URL("../mods/canopy/", import.meta.url))
    .filter(f => /^(status|system)\.py$|^(strip|languages|palette)\.js$|css|json$/.test(f))
    .map(f => readFileSync(new URL(`../mods/canopy/${f}`, import.meta.url), "utf8"));
  const odd = "\"'`/*<<A${#{<script><style>\\\n</script</style>-->\\\"'''\"\"\" ]] `\n{{}}}}}\n\\\n\u00e9\u{1f600}'\t\n";
  for (const lang of Object.keys(LANGUAGES))
    for (const text of [...texts, odd.repeat(3)]) {
      let state = [];
      for (const line of text.split("\n").slice(0, 400)) {
        const r = lineSpans(line, lang, state);
        state = r.state;
        let at = 0;
        for (const s of r.spans) {
          assert.ok(s.start >= at && s.end > s.start && s.end <= line.length && CODE.dark[s.kind], `${lang}: ${JSON.stringify(s)} in ${line}`);
          at = s.end;
        }
      }
    }
});
test("long files and endless lines stay quick, and the work can be paused", () => {
  const text = readFileSync(new URL("../mods/canopy/strip.js", import.meta.url), "utf8").split("\n"),
    rows = Array.from({ length: 6000 }, (_, i) => ({ kind: "+", text: text[i % text.length] }));
  const job = highlightJob(rows, "js");
  assert.equal(highlightStep(job, 0), null);
  let done,
    steps = 1;
  while (!(done = highlightStep(job, 5))) assert.ok(++steps < 6000);
  assert.equal(done.length, rows.length);
  assert.deepEqual(done.slice(0, 50), run(rows.slice(0, 50), "js"));
  const began = Date.now();
  for (const lang of Object.keys(LANGUAGES)) for (const part of ["a", "(", '"', "\\", "<a ", "/", " ", "'", "*", "["]) lineSpans(part.repeat(20000), lang);
  assert.ok(Date.now() - began < 20000, "some rule takes ages on a long line");
});
test("without a language nothing has a color, at once", () => assert.deepEqual(run([{ kind: "+", text: "if" }], null), [[]]));

const contrast = (a, b) => {
  const l = c =>
      [1, 3, 5]
        .map(i => parseInt(c.slice(i, i + 2), 16) / 255)
        .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0),
    [x, y] = [l(a), l(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
test("every color can be read on every theme", () => {
  for (const { ground, name } of Object.values(THEMES))
    for (const [kind, color] of Object.entries(colors({ background: ground })))
      assert.ok(contrast(color, ground) >= 4.5, `${kind} in ${name}: ${contrast(color, ground).toFixed(1)}`);
  assert.equal(colors({ background: "#FFFFFF", foreground: "#123456" }).plain, "#123456");
  assert.ok(!("plain" in editorSyntax({ background: "#000000" })));
});
test("a line is drawn whole, each part in its color", () => {
  const drawn = [],
    div = () => {
      const e = {
        flex_none: () => e,
        whitespace_nowrap: () => e,
        text_color: c => {
          e.color = c;
          return e;
        },
        child: t => {
          drawn.push([t, e.color]);
          return e;
        },
      };
      return e;
    };
  renderLine(
    div,
    "  if x",
    [
      { start: 2, end: 4, kind: "keyword" },
      { start: 4, end: 99, kind: "nothing we know" },
    ],
    { plain: "p", keyword: "k" },
  );
  assert.deepEqual(drawn, [
    ["  ", "p"],
    ["if", "k"],
    [" x", "p"],
  ]);
});
