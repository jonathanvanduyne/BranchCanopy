// Focus: the chat gets the window, and the other islands are put away. What they would tell you stays in sight, in a thin bar at the edge of the window, and a
// click there brings one back. An island that you put away yourself has its place there too. Herdr hides them, so they go on reading in the meantime, and the
// chat and its terminals never start again.
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { agents, layout } from "herdr";
import { EXTRA, GAP, foldsOf, hiding, shows, whereIs, widest } from "./arrange.js";
import { iconButton } from "./button.js";
import { brokenIn } from "./checking.js";
import { badge } from "./chip.js";
import { INK } from "./colors.js";
import { current, isHome, openOn, prefers, prOf, showUpdates, spaceOf } from "./data.js";
import { holds } from "./grip.js";
import { ABOUT, arrangement, bring, crowded, fold, mend, openArranger, rearrange, room, stuck } from "./islands.js";
import { kept } from "./kept.js";
import { HEIGHT, SPACE } from "./sizes.js";
import { theme } from "./theme.js";
import { many } from "./words.js";

/** Are some hidden for a while? Not those that only wait for a wider window: nothing else brings them back. */
const hiddenIn = now => {
  const waits = crowded();
  return now?.columns.some(c => c.places.some(p => p.hidden && !p.islands.some(id => waits.includes(id)))) ?? false;
};
export const anyFolded = () => hiddenIn(arrangement());
/** Only the chat, and it in front of whatever shares its place. Without a chat there is nothing to focus on. */
function onlyChat(still = false) {
  const now = arrangement(),
    at = now && whereIs(now, "chat");
  if (!at) return;
  const to = hiding(now, p => !p.islands.includes("chat"));
  whereIs(to, "chat").p.shown = "chat";
  kept.crowd.set([]); // all of it is hidden because you want it so
  rearrange(to, still);
}
/** The button and the key: only the chat, or everything as it was. */
export function focus() {
  const now = arrangement();
  if (hiddenIn(now)) return fold(() => true);
  if (now && !whereIs(now, "chat")) return bring("chat");
  onlyChat();
}
/** What the settings say about the window when it opens: only the chat, or all of them. */
export const open = how => (how === "focus" ? onlyChat(true) : fold(() => true, true));

/** In a window that got too narrow, columns make room, and they come back with it: first the one furthest from the chat, and last the one that you asked for. */
export function crowd() {
  mend();
  const now = arrangement(),
    r = now && room(now);
  if (!r || stuck()) return;
  const gone = crowded(),
    ids = c => c.places.flatMap(p => p.islands),
    at = whereIs(now, kept.wanted.get()) ?? whereIs(now, "chat"),
    far = c => Math.abs(now.columns.indexOf(c) - (at?.col ?? 0)) + (ids(c).includes("chat") ? 0 : 20),
    fit = some => some.reduce((sum, c) => sum + widest(c) + GAP, -GAP) <= r.w;
  const shown = now.columns.filter(shows);
  if (shown.length > 1 && !fit(shown)) {
    const less = shown.filter(c => c !== at?.c).sort((a, b) => far(b) - far(a))[0],
      hides = less.places.filter(p => !p.hidden);
    kept.crowd.set([...new Set([...gone, ...hides.flatMap(p => p.islands)])]);
    rearrange(
      hiding(now, p => p.hidden || hides.includes(p)),
      true,
    );
  } else if (gone.length) {
    const waits = p => p.hidden && p.islands.some(id => gone.includes(id));
    if (!now.columns.some(c => c.places.some(waits))) kept.crowd.set([]);
    else if (fit(now.columns.filter(c => shows(c) || c.places.some(waits)))) {
      kept.crowd.set([]);
      rearrange(
        hiding(now, p => p.hidden && !waits(p)),
        true,
      );
    }
  } else if (kept.wanted.get()) kept.wanted.set(null); // there is room for everything again
}

/** What waits in an island that you can't see: { n, color, words }. */
export function waiting(id, t) {
  const w = current(),
    mine = w && !isHome(w);
  if (id === "summary") {
    const has = mine ? openOn(prOf(w), w.tickets ?? [], t) : { count: 0 };
    return { n: has.count, color: has.color, words: has.words };
  }
  if (id === "chat") {
    const asks = mine && agents().some(a => a.space === spaceOf(w)?.id && a.status === "blocked");
    return { n: asks || (mine && kept.turns.get()?.[w.path]) ? 1 : 0, color: asks ? t.negative : t.accent, words: asks ? "It needs you" : null };
  }
  if (id === "checks") {
    const n = mine ? brokenIn(w) : 0;
    return { n, color: t.negative, words: n ? `${many(n, "thing")} to fix` : null };
  }
  return { n: 0 };
}

const divider = t => div().flex_none().w(HEIGHT.chip).h(1).bg(t.input);
/** The bar. arrange.js says when there is one, and on which side. */
export class Rail {
  /** One of its buttons. `n`: what waits there, `color`: of that number. `island`: what it stands for, and can be dragged out as. */
  item(id, mark, tip, { n = 0, color }, t, fn, island = null) {
    const el = iconButton(id, mark, island ? `${tip}\nDrag it to where you want it` : tip, t, fn, { size: HEIGHT.compact, color: t.muted, over: t.hover });
    return div()
      .relative()
      .flex_none()
      .child(island ? holds(this, island, el, false) : el)
      .children(n ? [badge(n, color, t.chrome, t)] : []);
  }
  /** The buttons of an island. The files have one for each of their tabs. */
  of(id, t) {
    const has = waiting(id, t);
    if (id !== "files")
      return [
        this.item(
          `rail-${id}`,
          ABOUT[id].mark,
          [ABOUT[id].words, has.words].filter(Boolean).join("\n"),
          has,
          t,
          () => {
            if (id === "summary" && has.n) showUpdates("todo");
            bring(id);
          },
          id,
        ),
      ];
    const changed = kept.git.get()?.files?.length ?? 0,
      show = tab => () => {
        kept.tab.set(tab);
        bring("files");
      };
    return [
      this.item("rail-files", "files", "Files", {}, t, show("files"), id),
      this.item("rail-changes", "git-branch", "Source Control", { n: changed, color: t.accent }, t, show("changes"), id),
      this.item("rail-search", "search", "Search", {}, t, show("search"), id),
    ];
  }
  render() {
    const t = theme(),
      w = current(),
      away = foldsOf(layout()),
      there = ["chat", "summary", "plan", "checks", "files"].filter(
        id => away[id] && (!EXTRA.includes(id) || (w && !isHome(w) && (id !== "plan" || prefers("plan_board")))),
      );
    return v_flex()
      .id("canopy-rail")
      .size_full()
      .items_center()
      .gap(SPACE.close)
      .bg(INK.clear)
      .children(anyFolded() ? [this.item("rail-all", "mods/canopy/unfocus.svg", "Bring everything back", {}, t, focus), divider(t)] : [])
      .children(there.flatMap((id, i) => [...(i ? [divider(t)] : []), ...this.of(id, t)]))
      .child(div().flex_1())
      .child(this.item("rail-arrange", "mods/canopy/islands.svg", "Arrange the islands", {}, t, openArranger));
  }
}
