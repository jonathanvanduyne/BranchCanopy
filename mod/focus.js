// Focus: the chat gets the window, and the other islands are put away. What they would tell you stays in sight, in a thin bar at the edge of the window, and a
// click there brings one back. An island that you put away yourself has its place there too. Herdr hides them, so they go on reading in the meantime, and the
// chat and its terminals never start again.
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { agents, layout, props } from "herdr";
import { ISLANDS, foldsOf, railOf } from "./arrange.js";
import { iconButton } from "./button.js";
import { badge } from "./chip.js";
import { INK } from "./colors.js";
import { current, isHome, openOn, prefers, prOf, showUpdates, spaceOf } from "./data.js";
import { ABOUT, arrangement, bring, fold, openArranger, room } from "./islands.js";
import { kept } from "./kept.js";
import { HEIGHT, SPACE } from "./sizes.js";
import { theme } from "./theme.js";

const hiddenIn = now => now?.columns.some(c => c.hidden || c.places.some(p => p.hidden)) ?? false;
/** Are some hidden for a while? */
export const anyFolded = () => hiddenIn(arrangement());
/** The button and the key: only the chat, or everything as it was. */
export function focus() {
  const now = arrangement();
  if (hiddenIn(now)) return fold(() => true);
  if (now?.columns.some(c => c.places.some(p => p.islands.includes("chat")))) return fold(p => p.islands.includes("chat"));
  bring("chat");
}
/** Hides the files and the summary when the window opens, or shows them: what the settings say. */
export const open = how => fold(p => how !== "focus" || p.islands.includes("chat"), true);

/** In a window that got too narrow the columns furthest from the chat make room, and they come back with it. */
export function crowd() {
  const now = arrangement(),
    r = now && room(now);
  if (!r) return;
  const chat = now.columns.findIndex(c => c.places.some(p => p.islands.includes("chat"))),
    gone = kept.crowd.get() ?? [],
    ids = c => c.places.flatMap(p => p.islands),
    fits = some => some.reduce((sum, c) => sum + Math.max(...ids(c).map(id => ISLANDS[id].wide)) + 10, -10) <= r.w;
  const shown = now.columns.filter(c => !c.hidden && c.places.some(p => !p.hidden));
  if (shown.length > 1 && !fits(shown)) {
    const far = [...shown]
      .sort((a, b) => Math.abs(now.columns.indexOf(b) - chat) - Math.abs(now.columns.indexOf(a) - chat))
      .find(c => !ids(c).includes("chat"));
    if (!far) return;
    kept.crowd.set([...gone, ...ids(far)]);
    fold((p, c) => c.id !== far.id && !c.hidden && !p.hidden, true);
  } else if (gone.length) {
    const back = now.columns.filter(c => c.hidden && ids(c).some(id => gone.includes(id)));
    if (!back.length) kept.crowd.set([]);
    else if (fits([...shown, ...back])) {
      kept.crowd.set([]);
      fold((p, c) => back.some(b => b.id === c.id) || (!c.hidden && !p.hidden), true);
    }
  }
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
  return { n: 0 };
}

const divider = t => div().flex_none().w(HEIGHT.chip).h(1).bg(t.input);
/** The bar. There is one on each side of the window, and the one that the chat isn't at shows. */
export class Rail {
  /** One of its buttons. `n`: what waits there, `color`: of that number. */
  item(id, mark, tip, { n = 0, color }, t, fn) {
    return div()
      .relative()
      .flex_none()
      .child(iconButton(id, mark, tip, t, fn, { size: HEIGHT.compact, color: t.muted, over: t.hover }))
      .children(n ? [badge(n, color, t.chrome, t)] : []);
  }
  /** The buttons of an island. The files have one for each of their tabs. */
  of(id, t) {
    const has = waiting(id, t);
    if (id !== "files")
      return [
        this.item(`rail-${id}`, ABOUT[id].mark, [ABOUT[id].words, has.words].filter(Boolean).join("\n"), has, t, () => {
          if (id === "summary" && has.n) showUpdates("todo");
          bring(id);
        }),
      ];
    const changed = kept.git.get()?.files?.length ?? 0,
      show = tab => () => {
        kept.tab.set(tab);
        bring("files");
      };
    return [
      this.item("rail-files", "files", "Files", {}, t, show("files")),
      this.item("rail-changes", "git-branch", "Source Control", { n: changed, color: t.accent }, t, show("changes")),
      this.item("rail-search", "search", "Search", {}, t, show("search")),
    ];
  }
  render() {
    const t = theme(),
      tree = layout(),
      w = current();
    if (railOf(tree) !== props()?.side) return div(); // the hidden one
    const away = foldsOf(tree),
      there = ["chat", "summary", "plan", "files"].filter(id => away[id] && (id !== "plan" || (prefers("plan_board") && w && !isHome(w))));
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
