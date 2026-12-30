// What the menu on a card offers, in words. Without Herdr's modules, so that Node can test it.
import { stateOf, ticketName } from "./pulls.js";
import { testState } from "./todo.js";

/** [{id, icon, tone, title, about, url}], in their order. `tone`: a theme color, "hold", or null for the worktree's own. `on`: the ones you want, from the
 * settings; to put it on hold is always there.
 *  `notes`: the first line of each sticky note, or null when you don't use them.
 *  `stack`: [words, tone] of its dev stack, or null when it can't have one. `stoppable`: does it run, and isn't it stopping already. `tickets`: [[key, ticket
 * or null]]. */
export function choices({ on, tickets = [], pr, stack, stoppable = false, tests, stamp, notes = null, tracker, host, ticketUrl = () => null }) {
  const out = [],
    has = id => on.includes(id);
  if (has("ticket"))
    for (const [key, k] of tickets)
      out.push({
        id: `ticket-${key}`,
        icon: "mods/canopy/external.svg",
        tone: null,
        title: `Open ${ticketName(key)} in ${tracker}`,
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
  if (has("stack") && stack)
    out.push({
      id: "stack",
      icon: "server",
      tone: stack[1] === "neutral" ? null : stack[1],
      title: stack[1] === "positive" ? "Your app is running" : "Run the app here",
      about: stack[1] === "positive" ? "Open it, stop it or start it again" : stack[0],
    });
  if (has("stack") && stack && stoppable) out.push({ id: "stop", icon: "x", tone: "negative", title: "Stop the app", about: "And everything it started" });
  if (has("tests")) {
    const [words, tone] = testState(tests, stamp);
    out.push({
      id: "tests",
      icon: "mods/canopy/flask.svg",
      tone: tone === "neutral" ? null : tone,
      title: tests ? "See the tests" : "Run the tests",
      about: tests ? words : "Only those that belong to what changed here",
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
  out.push({ id: "hold", icon: "mods/canopy/hand.svg", tone: "hold", title: "Move to On hold", about: "Clears its card away for now" });
  return out;
}

/** What the dots on a card tell before you open them: [theme color, words], the most pressing first, or null. */
export function hint({ on, stack, tests, stamp }) {
  const [words, tone] = on.includes("tests") && tests ? testState(tests, stamp) : [null, "neutral"];
  if (tone === "warning" || tone === "negative") return [tone, `Tests: ${words}`];
  return on.includes("stack") && stack && stack[1] !== "neutral" ? [stack[1], `Dev stack: ${stack[0]}`] : null;
}
