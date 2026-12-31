// What the menu on a card offers, in words. Without Herdr's modules, so that Node can test it.
import { stateOf, ticketName } from "./pulls.js";
import { testState } from "./todo.js";

/** The number of each action in the menu. It is always the same, whatever else is in it, so that a hand that knows it never does something else. */
const KEYS = { pull: 2, stack: 3, tests: 4, notes: 5, hold: 6, remove: 7 };

/** [{id, key, icon, tone, title, about, url, stop, go}], in their order. `key`: its number, or null. `stop`: it also has a button to stop the app. `go`: it runs
 * at once, once it is set up. `tone`: a theme color, "hold", or null for the worktree's own. `on`: the ones you want, from the
 * settings; to put it on hold is always there.
 *  `home`: is it a main checkout. You can go there, and it has no card to put on hold. `doing`: what goes on in it, in words. `others`: the other main
 * checkouts where something does, [{path, title, doing}]. A row with `other` shows the menu of that one.
 *  `notes`: the first line of each sticky note, or null when you don't use them.
 *  `ended`: its pull request that is over, `canOpen`: could it get one.
 *  `stack`: [words, tone] of its dev stack, or null when it can't have one. `stoppable`: does it run, and isn't it stopping already. `starting`: is it on its way. `tickets`: [[key, ticket
 * or null]]. */
export function choices({
  home = false,
  doing = [],
  others = [],
  on,
  tickets = [],
  pr,
  ended = null,
  canOpen = false,
  stack,
  stoppable = false,
  starting = false,
  tests,
  stamp,
  notes = null,
  tracker,
  host,
  ticketUrl = () => null,
}) {
  const out = [],
    has = id => on.includes(id);
  if (home) out.push({ id: "go", icon: "folder", tone: null, title: "Go to its folder", about: told(doing) || "In a plain terminal, without an AI tool" });
  if (has("ticket"))
    for (const [i, [key, k]] of tickets.entries())
      out.push({
        key: i ? null : 1,
        id: `ticket-${key}`,
        icon: "mods/canopy/external.svg",
        tone: null,
        title: `Open ${ticketName(key)} ${tracker === "GitHub" ? "on" : "in"} ${tracker}`,
        about: [k?.status, k?.summary].filter(Boolean).join("  ·  ") || "The ticket this branch is for",
        url: ticketUrl(key),
      });
  if (has("pull") && pr)
    out.push({
      id: "pull",
      icon: host === "GitHub" ? "mods/canopy/github.svg" : "mods/canopy/pull-request.svg",
      tone: null,
      title: `See pull request #${pr.number} on ${host}`,
      about: `${stateOf(pr)[0]}  ·  ${pr.title}`,
      url: pr.url,
    });
  else if (has("pull") && ended)
    out.push({
      id: "pull",
      icon: host === "GitHub" ? "mods/canopy/github.svg" : "mods/canopy/pull-request.svg",
      tone: null,
      title: `See pull request #${ended.number} on ${host}`,
      about: ended.state === "merged" ? "Merged" : "Closed without merging",
      url: ended.url,
    });
  else if (has("pull") && canOpen)
    out.push({ id: "pull", icon: "mods/canopy/pull-request.svg", tone: null, title: "Open a pull request…", about: "There is none for this branch yet" });
  if (has("stack") && stack)
    out.push({
      id: "stack",
      icon: "server",
      tone: stack[1] === "neutral" ? null : stack[1],
      title: stack[1] === "positive" ? "Your app is running" : starting ? "Your app is starting" : "Run the app here",
      about: stack[1] === "positive" ? "Open it or start it again" : stack[0],
      stop: stoppable,
      go: stack[1] !== "positive" && !starting,
    });
  if (has("tests")) {
    const [words, tone] = testState(tests, stamp);
    out.push({
      id: "tests",
      icon: "mods/canopy/flask.svg",
      tone: tone === "neutral" ? null : tone,
      title: tests ? "See the tests" : "Run the tests",
      about: tests ? words : "Only those that belong to what changed here",
      go: !tests,
    });
  }
  if (notes)
    out.push({
      id: "notes",
      icon: "mods/canopy/note.svg",
      tone: null,
      title: notes.length ? `See ${notes.length === 1 ? "the sticky note" : `the ${notes.length} sticky notes`}` : "Write a sticky note",
      about: notes.find(Boolean) ?? "It hangs on the card until it's done",
    });
  for (const o of others) out.push({ id: `other-${o.path}`, icon: "git-branch", tone: null, title: o.title, about: told(o.doing), other: o.path });
  if (!home) out.push({ id: "hold", icon: "mods/canopy/hand.svg", tone: "hold", title: "Move to On hold", about: "Clears its card away for now" });
  if (!home) out.push({ id: "remove", icon: "x", tone: "negative", title: "Remove this worktree…", about: "Shows first what would go and what stays" });
  return out.map((row, i) => ({ key: home ? i + 1 : (KEYS[row.id] ?? null), ...row }));
}

/** What goes on, as one line that starts with a capital letter. */
const told = doing => doing.join(", ").replace(/^./, c => c.toUpperCase());

/** What the dots on a card tell before you open them: [theme color, words], the most pressing first, or null. */
export function hint({ on, stack, tests, stamp }) {
  const [words, tone] = on.includes("tests") && tests ? testState(tests, stamp) : [null, "neutral"];
  if (tone === "warning" || tone === "negative") return [tone, `Tests: ${words}`];
  return on.includes("stack") && stack && stack[1] !== "neutral" ? [stack[1], `App: ${stack[0]}`] : null;
}
