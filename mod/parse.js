// Reads what git prints, and finds paths by name. Without Herdr's modules, so that Node can test it.

export const MAX_HITS = 2000,
  PER_FILE = 200,
  MAX_LINE = 2000;

/** What `git diff --numstat -z` prints, by path. */
function countsOf(numstat) {
  const stats = {};
  for (const entry of numstat.split("\0")) {
    const [add, del, ...path] = entry.split("\t");
    if (path.length) stats[path.join("\t")] = { add: Number(add) || 0, del: Number(del) || 0, binary: add === "-" };
  }
  return stats;
}
/** `git diff --raw --no-abbrev -z --no-renames` and the same with --numstat: what a whole branch changed, as [{path, status, blob, add, del, binary}]. `blob`:
 * which version of the file it has now. */
export function parseChanges(names, numstat) {
  const stats = countsOf(numstat),
    parts = names.split("\0").filter(Boolean),
    out = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [, , , blob, how] = parts[i].split(" ");
    out.push({
      path: parts[i + 1],
      status: { A: "A", D: "D" }[how[0]] ?? "M",
      blob: blob.slice(0, 16),
      ...(stats[parts[i + 1]] ?? { add: 0, del: 0, binary: false }),
    });
  }
  return out;
}

/** `git status --porcelain=v1 -z --no-renames` and `git diff --numstat -z` as [{path, status, fresh, conflict, staged,
 *  unstaged, add, del, binary}]. A file can be both staged and unstaged; one with a conflict is neither until it is resolved. */
export function parseStatus(status, numstat) {
  const stats = countsOf(numstat);
  return status
    .split("\0")
    .filter(Boolean)
    .map(entry => {
      const xy = entry.slice(0, 2),
        path = entry.slice(3),
        fresh = xy === "??";
      const letter = xy.includes("U") || xy === "AA" || xy === "DD" ? "U" : xy.includes("D") ? "D" : fresh || xy.includes("A") ? "A" : "M";
      const conflict = letter === "U",
        staged = !conflict && !" ?".includes(xy[0]),
        unstaged = !conflict && xy[1] !== " ";
      return { path, status: letter, fresh, conflict, staged, unstaged, ...(stats[path] ?? { add: 0, del: 0, binary: false }) };
    });
}

/** `git grep -z -n` output as {files: [{path, hits: [{line, text}], more}], count}. `more`: git stopped at PER_FILE, so the file may hold more. */
export function parseHits(out) {
  const files = new Map();
  let count = 0;
  for (const row of out.split("\n")) {
    const [path, line, ...text] = row.split("\0");
    if (!text.length || count >= MAX_HITS) continue;
    count++;
    if (!files.has(path)) files.set(path, []);
    files.get(path).push({ line: Number(line), text: text.join("").slice(0, MAX_LINE).replaceAll("\t", "    ").trim() });
  }
  return { files: [...files].map(([path, hits]) => ({ path, hits, more: hits.length >= PER_FILE })), count };
}

/** Tabs as spaces, up to the next fourth column. */
export const untab = text => text.replace(/[^\t]*\t/g, s => s.slice(0, -1).padEnd(s.length - 1 - ((s.length - 1) % 4) + 4));

/** Unified diff lines, from the first hunk on, as rows: {kind: "@" "+" "-" " ", text, old, now}. */
export function diffRows(lines) {
  let old = 0,
    now = 0;
  const rows = [];
  for (const line of lines) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)/.exec(line);
    if (hunk) {
      old = Number(hunk[1]);
      now = Number(hunk[2]);
      rows.push({ kind: "@", text: hunk[3].trim(), now });
      continue;
    }
    const kind = line[0],
      text = untab(line.slice(1, MAX_LINE));
    if (kind === "+") rows.push({ kind, text, now: now++ });
    else if (kind === "-") rows.push({ kind, text, old: old++ });
    else if (kind === " ") rows.push({ kind, text, old: old++, now: now++ });
  }
  return rows;
}

/** The lines of a diff from one text to another, like git's, with `around` lines that stay the same. For texts that are in no file. */
export function compare(from, to, around = 3) {
  const a = from.split("\n"),
    b = to.split("\n");
  let start = 0,
    end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end),
    y = b.slice(start, b.length - end),
    steps = a.slice(0, start).map(line => " " + line);
  if (x.length * y.length > 1e6) steps.push(...x.map(l => "-" + l), ...y.map(l => "+" + l));
  else {
    // same[i][j]: how many lines x from i and y from j have in common, in order
    const wide = y.length + 1,
      same = new Uint32Array((x.length + 1) * wide);
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        same[i * wide + j] = x[i] === y[j] ? same[(i + 1) * wide + j + 1] + 1 : Math.max(same[(i + 1) * wide + j], same[i * wide + j + 1]);
    for (let i = 0, j = 0; i < x.length || j < y.length;)
      if (i < x.length && j < y.length && x[i] === y[j]) {
        steps.push(" " + x[i++]);
        j++;
      } else if (i < x.length && (j >= y.length || same[(i + 1) * wide + j] >= same[i * wide + j + 1])) steps.push("-" + x[i++]);
      else steps.push("+" + y[j++]);
  }
  steps.push(...a.slice(a.length - end).map(line => " " + line));
  const near = steps.map(() => false);
  steps.forEach((s, i) => {
    if (s[0] !== " ") for (let k = Math.max(0, i - around); k <= Math.min(steps.length - 1, i + around); k++) near[k] = true;
  });
  const out = [];
  let old = 1,
    now = 1;
  steps.forEach((s, i) => {
    if (near[i] && !near[i - 1]) out.push(`@@ -${old} +${now} @@`);
    if (near[i]) out.push(s);
    if (s[0] !== "+") old++;
    if (s[0] !== "-") now++;
  });
  return out;
}

/** {found, more}: the paths holding every word of `query`, hits in the file name first, then the shortest. `more`: there are more than `most`. */
export function find(paths, query, most) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const all = paths
    .filter(p => {
      const l = p.toLowerCase();
      return words.every(w => l.includes(w));
    })
    .map(p => {
      const name = p.slice(p.lastIndexOf("/") + 1).toLowerCase();
      return [words.filter(w => name.includes(w)).length, p];
    })
    .sort((a, b) => b[0] - a[0] || a[1].length - b[1].length || a[1].localeCompare(b[1]))
    .map(x => x[1]);
  return { found: all.slice(0, most), more: all.length > most };
}
/** The folders above a path, the outermost first. */
export const ancestors = path =>
  path
    .split("/")
    .slice(0, -1)
    .map((_, i, all) => all.slice(0, i + 1).join("/"));

/** Changed files as a tree, in drawing order: a folder {dir, name, depth, files: everything in it} comes before its folders and then its files {file, depth}.
 *  Folders that hold nothing but one folder share a row. `closed` tells whether a folder is folded away. */
export function treeRows(files, closed = () => false) {
  const out = [],
    walk = (some, prefix, depth) => {
      const inside = new Map(),
        here = [];
      for (const f of some) {
        const rest = f.path.slice(prefix.length),
          at = rest.indexOf("/");
        if (at < 0) here.push(f);
        else {
          const name = rest.slice(0, at);
          inside.set(name, [...(inside.get(name) ?? []), f]);
        }
      }
      for (let [name, mine] of [...inside].sort((a, b) => a[0].localeCompare(b[0]))) {
        for (;;) {
          const under = mine.map(f => f.path.slice(prefix.length + name.length + 1).split("/"));
          if (under.some(p => p.length < 2 || p[0] !== under[0][0])) break;
          name += `/${under[0][0]}`;
        }
        const dir = prefix + name;
        out.push({ dir, name, depth, files: mine });
        if (!closed(dir)) walk(mine, `${dir}/`, depth + 1);
      }
      out.push(...here.sort((a, b) => a.path.localeCompare(b.path)).map(file => ({ file, depth })));
    };
  walk(files, "", 0);
  return out;
}

/** What git log is asked for, and its answer: a file's commits, newest first, with the name the file had in each. */
export const LOG = ["log", "--follow", "--no-merges", "--name-only", "-z", "--format=%x1e%H%x1f%an%x1f%at%x1f%s%x1f"];
export function parseLog(out) {
  return out
    .split("\x1e")
    .slice(1)
    .map(entry => {
      const [sha, who, at, text, path] = entry.split("\x1f");
      return { sha, who, at: Number(at) * 1000, text, path: path.replace(/^[\0\n]+|[\0\n]+$/g, "").split("\0")[0] };
    });
}

/** Who last changed the one line that git blame --porcelain was asked about, or null while the change isn't committed. */
export function parseBlame(out) {
  const sha = out.split(" ", 1)[0],
    field = name => out.match(new RegExp(`^${name} (.*)$`, "m"))?.[1] ?? "";
  return !sha || /^0+$/.test(sha) ? null : { sha, who: field("author"), at: Number(field("author-time")) * 1000, text: field("summary") };
}
