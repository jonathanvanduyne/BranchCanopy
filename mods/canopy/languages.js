// The languages that syntax.js can color. A mode is {kind, rules, line}: `kind` colors what no rule matches, `line` closes it at the line's end.
// A rule is {re, kind} with, if it needs them: `word` (its kind follows from the word lists), `when` (a last check), `push` (the modes it opens),
// `pop` (it closes its own), `until` (the word that ends a heredoc), `raw` (a string without escapes). Groups in `re` must be (?:…).
// Without imports, so that Node can test it.

/** A table that has nothing but what is put in it: a file may well hold the word "constructor". */
const table = entries => Object.assign(Object.create(null), entries);
const list = text => text.trim().split(/\s+/);
/** The words of a language. `names`: after this word comes the name of a function or a type. `spaced`: "f (" is no call. */
function words({ keyword = "", type = "", constant = "", fn = "", names = {}, capitals = true, anyCase = false, spaced = false }) {
  const known = new Map();
  for (const [kind, some] of [
    ["type", type],
    ["constant", constant],
    ["function", fn],
    ["keyword", keyword],
  ])
    for (const w of list(some)) known.set(w, kind);
  for (const w of ["true", "false"]) known.set(w, "boolean");
  known.delete("");
  return { known, names: table(names), capitals, anyCase, spaced };
}

const WORD = { re: /[A-Za-z_$\u00a1-\uffff][\w$\u00a1-\uffff]*/, word: true };
const NUMBER = { re: /0[xXbBoO][\da-fA-F_]+\w*|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?[A-Za-z]*%?/, kind: "number" };
const SIGNS = [
  { re: /[-+*\/%=<>!&|^~?:]/, kind: "operator" },
  { re: /[{}()[\].,;@]/, kind: "punctuation" },
];
const DOUBLE = { re: /"(?:\\.|[^"\\])*"/, kind: "string" },
  SINGLE = { re: /'(?:\\.|[^'\\])*'/, kind: "string" };
const SLASHES = { re: /\/\/.*/, kind: "comment" },
  STARS = { re: /\/\*/, kind: "comment", push: ["stars"] };
/** "#" starts a comment only at a line's start or after a space: it is in $# and in colors too. */
const HASH = { re: /#.*/, kind: "comment", when: (text, at) => at === 0 || /[\s;(]/.test(text[at - 1]) };

/** A mode of one kind, until `end`. */
const until = (kind, end, ...rules) => ({ kind, rules: [...rules, { re: end, kind, pop: true }] });
const ESCAPED = { re: /\\./, kind: "string.escape" };
const stars = until("comment", /\*\//);

/** A language that is mostly words, numbers and signs. `first`: its own rules, which go before the common ones. */
const code = (vocabulary, first, modes = {}) => ({
  words: words(vocabulary),
  modes: { main: { rules: [...first, NUMBER, WORD, ...SIGNS] }, stars, ...modes },
  anyCase: Boolean(vocabulary.anyCase),
});
const TYPES = { class: "type", interface: "type", struct: "type", enum: "type", trait: "type", extends: "type", implements: "type", new: "type" };

// --- JavaScript and TypeScript, also with JSX ---

/** A "/" starts a regular expression where a value may start: not after a name, a number or a closing bracket. */
function maybeRegex(text, at) {
  const left = text.slice(0, at).trimEnd();
  return !left || /[=(,:[!&|?{};+\-*%~^<>]$/.test(left) || /\b(?:return|typeof|case|in|of|do|else|yield|await)$/.test(left);
}
const JS_WORDS = {
  keyword: `as async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super
    switch this throw try typeof var void while with yield abstract declare enum implements infer interface is keyof namespace override private protected public readonly satisfies type unique asserts`,
  type: "any bigint boolean never number object string symbol unknown",
  constant: "null undefined NaN Infinity",
  names: { ...TYPES, function: "function", type: "type", namespace: "type" },
};
const JS_RULES = [
  SLASHES,
  STARS,
  DOUBLE,
  SINGLE,
  { re: /`/, kind: "string", push: ["template"] },
  { re: /\/(?![*\/])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^\/\\[])+\/[a-z]*/, kind: "string", raw: true, when: maybeRegex },
  { re: /<\/?[a-z][\w.-]*(?=[\s\/>]|$)/, kind: "variable", when: maybeTag },
  { re: /@[A-Za-z_]\w*/, kind: "function" },
];
/** "<" before a small name is a tag where a value may start, and in front of a "/" always. */
function maybeTag(text, at) {
  return text[at + 1] === "/" || maybeRegex(text, at) || /\)$/.test(text.slice(0, at).trimEnd());
}
const common = [NUMBER, WORD, ...SIGNS];
const js = code(JS_WORDS, JS_RULES, {
  template: until("string", /`/, ESCAPED, { re: /\$\{/, kind: "punctuation", push: ["hole"] }),
  hole: { rules: [{ re: /\{/, kind: "punctuation", push: ["hole"] }, { re: /\}/, kind: "punctuation", pop: true }, ...JS_RULES, ...common] },
});

// --- the others with braces ---

const TRIPLE = { re: /"""/, kind: "string", push: ["triple"] },
  triple = until("string", /"""/, ESCAPED);
const ANNOTATION = { re: /@[A-Za-z_][\w.]*/, kind: "function" };
const c = code(
  {
    keyword: `alignas alignof auto break case catch class const consteval constexpr constinit const_cast continue co_await co_return co_yield decltype default delete do dynamic_cast else enum explicit export extern final for friend
    goto if inline mutable namespace new noexcept operator override private protected public register reinterpret_cast restrict return sizeof static static_assert static_cast struct switch template this throw try typedef typename union
    using virtual volatile while`,
    type: "bool char char8_t char16_t char32_t double float int int8_t int16_t int32_t int64_t long short signed size_t ssize_t uint8_t uint16_t uint32_t uint64_t uintptr_t unsigned void wchar_t",
    constant: "NULL nullptr",
    names: { ...TYPES, namespace: "type" },
  },
  [SLASHES, STARS, DOUBLE, SINGLE, { re: /#\s*(?:include|import)\s*<[^>]*>/, kind: "keyword" }, { re: /#\s*[a-z]+/, kind: "keyword" }],
);
const java = code(
  {
    keyword: `abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new non-sealed package permits private protected public record
    return sealed static strictfp super switch synchronized this throw throws transient try var volatile when while yield`,
    type: "boolean byte char double float int long short void",
    constant: "null",
    names: TYPES,
  },
  [SLASHES, STARS, TRIPLE, DOUBLE, SINGLE, ANNOTATION],
  { triple },
);
const kotlin = code(
  {
    keyword: `abstract actual as break by catch class companion const constructor continue crossinline data do else enum expect external final finally for fun get if import in infix init inline inner interface internal is lateinit
    noinline object open operator out override package private protected public reified return sealed set super suspend tailrec this throw try typealias val value var vararg when where while`,
    constant: "null it",
    names: { ...TYPES, fun: "function", object: "type" },
  },
  [SLASHES, STARS, TRIPLE, DOUBLE, SINGLE, ANNOTATION],
  { triple },
);
const scala = code(
  {
    keyword: `abstract case catch class def do else enum export extends extension final finally for given if implicit import inline lazy match new object opaque open override package private protected return sealed super then this
    throw trait try type using val var while with yield`,
    constant: "null",
    names: { ...TYPES, def: "function", object: "type", type: "type" },
  },
  [SLASHES, STARS, TRIPLE, DOUBLE, { re: /'(?:\\.|[^'\\])'/, kind: "string" }, ANNOTATION],
  { triple },
);
const swift = code(
  {
    keyword: `actor any as associatedtype async await break case catch class continue convenience default defer deinit didSet do dynamic else enum extension fallthrough fileprivate final for func get guard if import in indirect init
    inout internal is isolated lazy let mutating nonisolated nonmutating open operator optional override package private protocol public repeat required rethrows return self set some static struct subscript super switch throw
    throws try typealias unowned var weak where while willSet`,
    type: "Self",
    constant: "nil",
    names: { ...TYPES, func: "function", protocol: "type", extension: "type" },
  },
  [SLASHES, STARS, TRIPLE, DOUBLE, { re: /#[a-zA-Z]+/, kind: "keyword" }, ANNOTATION],
  { triple },
);
const csharp = code(
  {
    keyword: `abstract as async await base break case catch checked class const continue default delegate do else enum event explicit extern file finally fixed for foreach from get global goto group if implicit in init interface internal
    into is join let lock namespace new not on operator or orderby out override params partial private protected public readonly record ref required return sealed select set sizeof stackalloc static struct switch this throw try
    typeof unchecked unsafe using value var virtual volatile when where while with yield`,
    type: "bool byte char decimal double dynamic float int long nint nuint object sbyte short string uint ulong ushort void",
    constant: "null",
    names: { ...TYPES, namespace: "type", record: "type" },
  },
  [
    SLASHES,
    STARS,
    TRIPLE,
    { re: /\$?@\$?"/, kind: "string", push: ["verbatim"] },
    { re: /\$?"(?:\\.|[^"\\])*"/, kind: "string" },
    SINGLE,
    { re: /^\s*#\s*[a-z]+/, kind: "keyword" },
  ],
  { triple: until("string", /"""/), verbatim: until("string", /"/, { re: /""/, kind: "string.escape" }) },
);
const dart = code(
  {
    keyword: `abstract as assert async await base break case catch class const continue covariant default deferred do else enum export extends extension external factory final finally for get hide if implements import in interface is
    late library mixin new of on operator part required rethrow return sealed set show static super switch sync this throw try typedef var when while with yield`,
    type: "bool double dynamic int num void",
    constant: "null",
    names: { ...TYPES, mixin: "type", extension: "type" },
  },
  [SLASHES, STARS, TRIPLE, { re: /'''/, kind: "string", push: ["tripleSingle"] }, DOUBLE, SINGLE, ANNOTATION],
  { triple, tripleSingle: until("string", /'''/, ESCAPED) },
);
const go = code(
  {
    keyword:
      "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var",
    type: "any bool byte comparable complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr",
    constant: "nil iota",
    names: { func: "function", type: "type", package: "type" },
  },
  [SLASHES, STARS, DOUBLE, SINGLE, { re: /`/, kind: "string", push: ["raw"] }],
  { raw: until("string", /`/) },
);
const rust = code(
  {
    keyword:
      "as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self static struct super trait type union unsafe use where while",
    type: "Self bool char f32 f64 i8 i16 i32 i64 i128 isize str u8 u16 u32 u64 u128 usize",
    names: { fn: "function", struct: "type", enum: "type", trait: "type", type: "type", mod: "type", impl: "type" },
  },
  [
    SLASHES,
    STARS,
    { re: /b?r#+"/, kind: "string", push: ["raw"] },
    { re: /b?r"[^"]*"/, kind: "string", raw: true },
    { re: /b?"/, kind: "string", push: ["text"] },
    { re: /b?'(?:\\(?:u\{[^}]*\}|x..|.)|[^'\\])'/, kind: "string" },
    { re: /'[a-z_]\w*/, kind: "constant" },
    { re: /#!?\[/, kind: "function" },
    { re: /[a-z_]\w*!(?!=)/, kind: "function" },
  ],
  {
    raw: until("string", /"#+/),
    text: until("string", /"/, ESCAPED),
    stars: {
      kind: "comment",
      rules: [
        { re: /\/\*/, kind: "comment", push: ["stars"] },
        { re: /\*\//, kind: "comment", pop: true },
      ],
    },
  },
);
const php = code(
  {
    keyword: `abstract and as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum exit extends final finally fn for foreach function
    global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return self static switch throw trait try unset use var
    while xor yield`,
    type: "array bool float int iterable mixed never object string void",
    constant: "null NULL TRUE FALSE parent",
    names: { ...TYPES, function: "function", namespace: "type" },
  },
  [
    SLASHES,
    STARS,
    { re: /#(?!\[).*/, kind: "comment" },
    { re: /<\?(?:php|=)?|\?>/, kind: "keyword" },
    { re: /<<<\s*["']?\w+["']?/, kind: "keyword", until: m => /\w+/.exec(m)[0] + ";" },
    { re: /"/, kind: "string", push: ["text"] },
    SINGLE,
    { re: /\$\w+/, kind: "variable" },
  ],
  { text: until("string", /"/, ESCAPED, { re: /\$\w+/, kind: "variable" }) },
);
const hcl = code(
  {
    keyword: "data for if in locals module moved output provider resource terraform variable dynamic import check removed",
    type: "any bool list map number object set string tuple",
    constant: "null",
    capitals: false,
  },
  [HASH, SLASHES, STARS, { re: /<<[-~]?\s*\w+/, kind: "keyword", until: m => /\w+/.exec(m)[0] }, DOUBLE],
);
const graphql = code(
  {
    keyword: "directive enum extend fragment implements input interface mutation on query repeatable scalar schema subscription type union",
    type: "Boolean Float ID Int String",
    constant: "null",
    names: {
      type: "type",
      input: "type",
      interface: "type",
      enum: "type",
      union: "type",
      scalar: "type",
      on: "type",
      fragment: "function",
      query: "function",
      mutation: "function",
      subscription: "function",
    },
  },
  [{ re: /#.*/, kind: "comment" }, TRIPLE, DOUBLE, { re: /\$\w+/, kind: "variable" }, ANNOTATION],
  { triple },
);

// --- without braces ---

const python = code(
  {
    keyword:
      "and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield",
    type: "bool bytes dict float frozenset int list object set str tuple",
    constant: "None Ellipsis NotImplemented self cls",
    names: { def: "function", class: "type" },
  },
  [
    { re: /#.*/, kind: "comment" },
    { re: /\b[rRbBuUfF]{0,2}"""/, kind: "string", push: ["triple"] },
    { re: /\b[rRbBuUfF]{0,2}'''/, kind: "string", push: ["tripleSingle"] },
    { re: /"""/, kind: "string", push: ["triple"] },
    { re: /'''/, kind: "string", push: ["tripleSingle"] },
    { re: /\b[rRbBuUfF]{1,2}(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/, kind: "string" },
    DOUBLE,
    SINGLE,
    ANNOTATION,
  ],
  { triple, tripleSingle: until("string", /'''/, ESCAPED) },
);
for (const [w, kind] of [
  ["True", "boolean"],
  ["False", "boolean"],
])
  python.words.known.set(w, kind);
const ruby = code(
  {
    keyword: `alias and begin break case class def defined? do else elsif end ensure extend for if in include module next not or private protected public raise redo require require_relative rescue retry return self super then undef
    unless until when while yield attr_accessor attr_reader attr_writer`,
    constant: "nil",
    names: { def: "function", class: "type", module: "type" },
  },
  [
    HASH,
    { re: /^=begin\b.*/, kind: "comment", push: ["block"] },
    { re: /<<[-~]["'`]?[A-Za-z_]\w*["'`]?/, kind: "keyword", until: m => /[A-Za-z_]\w*/.exec(m)[0] },
    { re: /"/, kind: "string", push: ["text"] },
    SINGLE,
    { re: /`[^`]*`/, kind: "string" },
    { re: /::/, kind: "operator" },
    { re: /:[A-Za-z_]\w*[?!]?/, kind: "constant" },
    { re: /[A-Za-z_]\w*[?!]?:(?!:)/, kind: "constant" },
    { re: /@@?\w+|\$\w+/, kind: "variable" },
  ],
  {
    block: until("comment", /^=end\b.*/),
    text: until("string", /"/, ESCAPED, { re: /#\{/, kind: "punctuation", push: ["hole"] }),
    hole: {
      rules: [
        { re: /\{/, kind: "punctuation", push: ["hole"] },
        { re: /\}/, kind: "punctuation", pop: true },
        DOUBLE,
        SINGLE,
        { re: /@@?\w+/, kind: "variable" },
        ...common,
      ],
    },
  },
);
const elixir = code(
  {
    keyword:
      "after alias and case catch cond def defdelegate defexception defimpl defmacro defmacrop defmodule defp defprotocol defstruct do else end fn for if import in not or quote raise receive require rescue try unless unquote use when with",
    constant: "nil",
    names: { def: "function", defp: "function", defmacro: "function", defmodule: "type" },
  },
  [
    { re: /#.*/, kind: "comment" },
    TRIPLE,
    DOUBLE,
    SINGLE,
    { re: /::/, kind: "operator" },
    { re: /:[A-Za-z_]\w*[?!]?/, kind: "constant" },
    { re: /[A-Za-z_]\w*[?!]?:(?!:)/, kind: "constant" },
    { re: /@\w+/, kind: "variable" },
  ],
  { triple },
);
const lua = code(
  {
    keyword: "and break do else elseif end for function goto if in local not or repeat return then until while",
    constant: "nil self",
    names: { function: "function" },
  },
  [{ re: /--\[\[/, kind: "comment", push: ["block"] }, { re: /--.*/, kind: "comment" }, { re: /\[\[/, kind: "string", push: ["raw"] }, DOUBLE, SINGLE],
  { block: until("comment", /\]\]/), raw: until("string", /\]\]/) },
);

const EXPANDED = { re: /\$(?:\{[^}]*\}|\w+|[@*#?$!-])/, kind: "variable" };
const shell = code(
  {
    keyword:
      "case do done elif else esac fi for function if in local export readonly return select then time until while declare source set unset shift exit trap",
    capitals: false,
    spaced: true,
    names: { function: "function" },
    fn: "alias awk cat cd chmod cp curl cut echo eval exec find git grep head kill ln ls mkdir mv node npm npx printf pwd python python3 read rm sed sleep sort sudo tail tee test touch tr uniq xargs",
  },
  [
    HASH,
    { re: /<<-?\s*\\?["']?[A-Za-z_]\w*["']?/, kind: "keyword", until: m => /[A-Za-z_]\w*/.exec(m)[0], when: (text, at) => text[at - 1] !== "<" },
    { re: /\\./, kind: "string.escape" },
    { re: /"/, kind: "string", push: ["double"] },
    { re: /'/, kind: "string", push: ["single"] },
    EXPANDED,
    { re: /[A-Za-z_]\w*(?==)/, kind: "variable" },
    { re: /[\w.\/-]*[\/-][\w.\/-]*/, kind: null },
  ],
  { double: until("string", /"/, ESCAPED, EXPANDED), single: until("string", /'/) },
);
const docker = code(
  {
    keyword: "add arg as cmd copy entrypoint env expose from healthcheck label maintainer onbuild run shell stopsignal user volume workdir",
    capitals: false,
    anyCase: true,
    spaced: true,
  },
  [{ re: /^\s*#.*/, kind: "comment" }, DOUBLE, SINGLE, EXPANDED, { re: /[\w.\/-]*[\/-][\w.\/-]*/, kind: null }],
);
const make = code({ keyword: "define else endef endif export ifdef ifeq ifndef ifneq include override unexport", capitals: false, spaced: true }, [
  HASH,
  { re: /\$(?:\([^)]*\)|\{[^}]*\}|[@<^+*?%$])/, kind: "variable" },
  { re: /^[\w.\/%-]+(?=(?:\s+[\w.\/%-]+)*\s*:(?!=))/, kind: "function" },
  { re: /^[\w.-]+(?=\s*[:?+]?=)/, kind: "variable" },
  DOUBLE,
  SINGLE,
]);
const sql = code(
  {
    keyword: `add all alter analyze and as asc begin between by cascade case check column commit conflict constraint create cross database default delete desc distinct do drop else end except exists explain false fetch for foreign from full
    function grant group having if ilike in index inner insert intersect into is join key left like limit materialized merge natural not nothing offset on or order outer over partition primary procedure recursive references replace
    returning returns revoke right rollback row rows schema select sequence set table temporary then to transaction trigger truncate union unique update using values view when where window with`,
    type: "bigint bigserial blob boolean bytea char character date datetime decimal double float int integer interval json jsonb numeric nvarchar precision real serial smallint text time timestamp timestamptz tinyint uuid varchar",
    constant: "null",
    capitals: false,
    anyCase: true,
    spaced: true,
  },
  [
    { re: /--.*/, kind: "comment" },
    STARS,
    { re: /'/, kind: "string", push: ["text"] },
    { re: /"[^"]*"|`[^`]*`/, kind: "variable" },
    { re: /[@$:]\w+/, kind: "variable" },
  ],
  { text: until("string", /'/, { re: /''/, kind: "string.escape" }) },
);

// --- data ---

const json = code({ constant: "null", capitals: false }, [SLASHES, STARS, { re: /"(?:\\.|[^"\\])*"(?=\s*:)/, kind: "variable" }, DOUBLE]);
const YES = { re: /\b(?:true|false|yes|no|on|off)\b(?=\s*(?:$|[,\]}#]))/, kind: "boolean" };
const yaml = {
  words: words({ constant: "null", capitals: false }),
  modes: {
    main: {
      rules: [
        HASH,
        { re: /^(?:---|\.\.\.)\s*$/, kind: "punctuation" },
        {
          re: /"(?:\\.|[^"\\])*"(?=\s*:(?:\s|$))|'[^']*'(?=\s*:(?:\s|$))|<<(?=\s*:)|[\w.$\/@][\w .$\/@()-]*(?=\s*:(?:\s|$))/,
          kind: "variable",
          when: (text, at) => /^\s*(?:- +)*$|[{,]\s*$/.test(text.slice(0, at)),
        },
        DOUBLE,
        { re: /'(?:''|[^'])*'/, kind: "string", raw: true },
        { re: /[&*][A-Za-z_][\w-]*/, kind: "constant" },
        { re: /!!?\w+/, kind: "type" },
        YES,
        { re: /\$\{\{.*?\}\}/, kind: "variable" },
        { re: /\bnull\b|~(?=\s*$)/, kind: "constant" },
        { re: /[A-Za-z_][\w.\/@-]*/, kind: null },
        NUMBER,
        { re: /[-|>:?](?=\s|$)|[{}[\],]/, kind: "punctuation" },
      ],
    },
  },
};
const toml = {
  words: words({ capitals: false }),
  modes: {
    main: {
      rules: [
        HASH,
        { re: /^\s*\[\[?[^\]]*\]\]?/, kind: "type" },
        { re: /^\s*(?:"[^"]*"|[\w.$-]+)(?=\s*[=:])/, kind: "variable" },
        { re: /^\s*;.*/, kind: "comment" },
        TRIPLE,
        { re: /'''/, kind: "string", push: ["tripleSingle"] },
        DOUBLE,
        { re: /'[^']*'/, kind: "string", raw: true },
        YES,
        { re: /\d{4}-\d\d-\d\d(?:[T ][\d:.]+(?:Z|[+-][\d:]+)?)?/, kind: "number" },
        { re: /[A-Za-z_][\w.\/@-]*/, kind: null },
        NUMBER,
        { re: /[=:]/, kind: "operator" },
        { re: /[{}[\],]/, kind: "punctuation" },
      ],
    },
    triple,
    tripleSingle: until("string", /'''/),
  },
};

// --- pages ---

const css = {
  words: words({ capitals: false }),
  modes: {
    stars,
    main: {
      rules: [
        STARS,
        { re: /\/\/.*/, kind: "comment", when: (text, at) => text[at - 1] !== ":" },
        DOUBLE,
        SINGLE,
        { re: /@[\w-]+/, kind: "keyword" },
        { re: /!\s*(?:important|default|global)/, kind: "keyword" },
        { re: /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/, kind: "number", when: (text, at) => /[:,(\s]/.test(text[at - 1] ?? "") },
        { re: /--[\w-]+|\$[\w-]+/, kind: "variable" },
        { re: /[.#][A-Za-z_][\w-]*/, kind: "type" },
        { re: /::?[a-z][\w-]*(?=[^;]*[{,]|\s*$)/, kind: "constant" },
        { re: /[A-Za-z-]+(?=\s*:(?!:))/, kind: "variable" },
        { re: /[A-Za-z][\w-]*(?=\()/, kind: "function" },
        { re: /-?(?:\d+\.?\d*|\.\d+)(?:[a-zA-Z]+|%)?/, kind: "number" },
        { re: /[A-Za-z_-][\w-]*/, kind: null },
        { re: /[>+~*&=|^\/]/, kind: "operator" },
        { re: /[{}()[\],;:]/, kind: "punctuation" },
      ],
    },
  },
};
const TAG_NAME = /<\/?[A-Za-z][\w:.-]*/;
const embed = (tag, lang) => ({
  re: new RegExp(`<${tag}(?=[\\s>]|$)`),
  kind: "variable",
  push: [
    { mode: `in-${tag}`, lang },
    { mode: "tag", lang: "html" },
  ],
});
const quoted = [
  { re: /"/, kind: "string", push: ["double"] },
  { re: /'/, kind: "string", push: ["single"] },
];
const html = {
  words: words({ capitals: false }),
  modes: {
    main: {
      rules: [
        { re: /<!--/, kind: "comment", push: ["comment"] },
        embed("script", "js"),
        embed("style", "css"),
        { re: TAG_NAME, kind: "variable", push: ["tag"] },
        { re: /<[!?][^>]*>/, kind: "keyword" },
        { re: /&#?\w+;/, kind: "constant" },
        { re: /\{\{|\}\}/, kind: "punctuation" },
      ],
    },
    comment: until("comment", /-->/),
    tag: {
      rules: [{ re: /\/?>/, kind: "variable", pop: true }, ...quoted, { re: /[@:#]?[A-Za-z_][\w:.@[\]-]*/, kind: "constant" }, { re: /=/, kind: "operator" }],
    },
    double: until("string", /"/),
    single: until("string", /'/),
  },
};
// Inside <script> and <style> the page's own language goes on, until the tag that closes it.
for (const [lang, tag] of [
  [js, "script"],
  [css, "style"],
])
  lang.modes[`in-${tag}`] = { rules: [{ re: new RegExp(`(?=</${tag})`), kind: null, pop: true }, ...lang.modes.main.rules] };

const markdown = {
  words: words({ capitals: false }),
  modes: {
    main: {
      rules: [
        { re: /^\s*(?:```|~~~).*/, kind: "keyword", push: ["fence"] },
        { re: /^#{1,6}\s.*/, kind: "keyword" },
        { re: /^\s*>.*/, kind: "comment" },
        { re: /^\s*(?:[-*+]|\d+[.)])(?=\s)/, kind: "operator" },
        { re: /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/, kind: "punctuation" },
        { re: /<!--/, kind: "comment", push: ["comment"] },
        { re: /``[^`].*?``|`[^`]+`/, kind: "string", raw: true },
        { re: /!?\[[^\]]*\](?=\(|\[)/, kind: "function" },
        { re: /\((?:https?:|mailto:|[.\/#])[^)\s]*[^)]*\)/, kind: "string", raw: true },
        { re: /\*\*[^*]+\*\*|__[^_]+__/, kind: "type" },
        { re: /https?:\/\/[^\s)>]+/, kind: "string", raw: true },
        { re: /\|/, kind: "punctuation" },
      ],
    },
    fence: { kind: "string", rules: [{ re: /^\s*(?:```|~~~)\s*$/, kind: "keyword", pop: true }] },
    comment: until("comment", /-->/),
  },
};

export const LANGUAGES = {
  js,
  c,
  java,
  kotlin,
  scala,
  swift,
  csharp,
  dart,
  go,
  rust,
  php,
  hcl,
  graphql,
  python,
  ruby,
  elixir,
  lua,
  shell,
  docker,
  make,
  sql,
  json,
  yaml,
  toml,
  css,
  html,
  markdown,
};

const ENDS = {
  js: "js jsx mjs cjs ts tsx mts cts",
  c: "c h cc cpp cxx hh hpp hxx ino m mm",
  java: "java groovy gradle",
  kotlin: "kt kts",
  scala: "scala sc",
  swift: "swift",
  csharp: "cs",
  dart: "dart",
  go: "go",
  rust: "rs",
  php: "php",
  hcl: "tf tfvars hcl",
  graphql: "graphql gql",
  python: "py pyi pyw",
  ruby: "rb rake gemspec",
  elixir: "ex exs",
  lua: "lua",
  shell: "sh bash zsh ksh",
  docker: "dockerfile",
  make: "mk",
  sql: "sql",
  json: "json jsonc json5 webmanifest",
  yaml: "yml yaml",
  toml: "toml ini cfg conf properties env editorconfig",
  css: "css scss less",
  html: "html htm xml svg vue svelte xhtml plist csproj",
  markdown: "md mdx markdown",
};
/** A file name's ending -> its language. */
export const FILES = table(Object.fromEntries(Object.entries(ENDS).flatMap(([lang, ends]) => list(ends).map(end => [end, lang]))));
/** Files that are known by their whole name. */
export const NAMES = [
  [/^(?:Dockerfile|Containerfile)(?:\..+)?$/, "docker"],
  [/^(?:GNU)?[Mm]akefile$/, "make"],
  [/^(?:Gemfile|Rakefile|Podfile|Fastfile|Brewfile)$/, "ruby"],
  [/^\.(?:bashrc|bash_profile|zshrc|zprofile|profile|envrc)$/, "shell"],
  [/^\.env(?:\..+)?$/, "toml"],
  [/^\.(?:gitconfig|gitmodules|npmrc)$/, "toml"],
  [/^\.(?:babelrc|eslintrc|prettierrc)$/, "json"],
];
/** What a script's first line starts -> its language. */
export const PROGRAMS = table({
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  dash: "shell",
  ksh: "shell",
  python: "python",
  node: "js",
  bun: "js",
  deno: "js",
  ruby: "ruby",
  php: "php",
  lua: "lua",
  elixir: "elixir",
});
