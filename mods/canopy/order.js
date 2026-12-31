// In which order the cards of a repository stand, and what a pull request that is over or changed means for a card. Without Herdr's modules, so that Node can
// test it.
import { ticketName } from "./pulls.js";
import { many } from "./words.js";

const WORK = 0,
  REVIEW = 1,
  OVER = 2;
/** Yours, then your teammates', then what is merged or closed. One that got commits after that is work again. */
const group = c => (c.ended && !c.ended.later ? OVER : c.owner ? REVIEW : WORK);
/** The number of its first ticket, or of its pull request when it is on no branch. Without one it comes last in its group. */
const number = c => {
  const found = /(\d+)\D*$/.exec(c.tickets?.[0] ? ticketName(c.tickets[0]) : "")?.[1] ?? c.number;
  return found ? Number(found) : Infinity;
};
const project = c => (c.tickets?.[0] ? ticketName(c.tickets[0]).replace(/\d+\D*$/, "") : "");
/** `cards`: [{ w, tickets, owner, ended, number, title }]. The same worktrees are always in the same order: nothing in it changes while you work. */
export const ordered = cards =>
  [...cards].sort(
    (a, b) =>
      group(a) - group(b) ||
      Number(number(a) === Infinity) - Number(number(b) === Infinity) ||
      project(a).localeCompare(project(b)) ||
      (number(a) === number(b) ? 0 : number(a) - number(b)) ||
      a.title.localeCompare(b.title, "en", { numeric: true }) ||
      (a.w.path < b.w.path ? -1 : 1),
  );

/** [short, in full] of a pull request that is over: for a card, and for a tooltip or a line. */
export function endOf(ended) {
  if (!ended) return null;
  const word = ended.state === "merged" ? "Merged" : "Closed",
    how = ended.state === "merged" ? "is merged" : "was closed without merging";
  return [word, `#${ended.number} ${how}${ended.later ? `, and ${many(ended.later, "commit")} came after that` : ""}`];
}
/** The same of a teammate's pull request that changed since you reviewed it. */
export function newOf(since) {
  if (!since) return null;
  if (since.rewritten) return ["Rewritten", "Its branch was rewritten since your review"];
  const n = `${since.count}${since.more ? "+" : ""}`;
  return [`${n} new`, `${since.more ? `${n} new commits` : many(since.count, "new commit")} since your review`];
}
