// The left column's lower island: the tabs over the chat. Keeps Claude there: a space that only has plain terminals gets a Claude tab of its own.
import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, checking, panes, run, setShared, shared, spaces, theme } from "herdr";
import { agentName, agentOf, argv, busy, frameColor, icon, press, worktreeOf, worktrees } from "./data.js";
import { closeTab } from "./close.js";

const SHELL = "#8BD49C"; // a chat and a terminal keep their colors in the tabs and the buttons
const WORDS = { working: "Working", blocked: "Needs you", done: "Done" };

/** Opens the agent in a new tab of the space, in the space's worktree (or where its terminal is). */
function startAgent(space) {
  const tabs = new Set(space.tabs.map(t => t.id));
  const folder = worktreeOf(space, worktrees())?.path ?? panes().find(p => tabs.has(p.tab) && p.cwd)?.cwd ?? space.folder;
  run("tab.new", { space: space.id, name: agentName(), argv: argv(), ...(folder ? { folder } : {}), focus: true });
}

export class Chat {
  init(_props, cx) {
    if (checking()) return;
    this.closing = new Set(); // tabs whose programs are being ended
    this.since = new Map(); // when each space was first seen shown without an agent
    this.known = null;      // the spaces that were there before this layout opened
    cx.timer.every(500, () => this.keep());
  }

  /** Once per set of terminals: quitting Claude leaves the plain terminal alone, a restart's new terminals get Claude again. */
  keep() {
    const all = spaces(), space = all.find(s => s.active);
    if (!space || space.machine || !shared("canopy.config") || busy()) return;
    this.known ??= new Set(all.map(s => s.id));
    const tabs = new Set(space.tabs.map(t => t.id)), terminals = panes().filter(p => tabs.has(p.tab) && p.terminal).map(p => p.terminal);
    if (!terminals.length) return;
    const served = shared("canopy.served") ?? {}, mine = served[space.id] ?? [];
    const serve = () => {
      const live = new Set(all.map(s => s.id));
      setShared("canopy.served", { ...Object.fromEntries(Object.entries(served).filter(([id]) => live.has(id))), [space.id]: terminals });
    };
    if (agents().some(a => a.space === space.id)) {
      this.since.delete(space.id);
      if (terminals.some(id => !mine.includes(id))) serve();
      return;
    }
    if (terminals.some(id => mine.includes(id))) return;
    // A space just made may have an agent that is still starting up.
    const from = this.since.get(space.id) ?? Date.now();
    this.since.set(space.id, from);
    if (Date.now() - from < (this.known.has(space.id) ? 2000 : 12000)) return;
    serve();
    startAgent(space);
  }

  close(tab, cx) {
    if (this.closing.has(tab.id)) return;
    this.closing.add(tab.id);
    cx.notify();
    cx.spawn(async cx => {
      try { await closeTab(tab); }
      finally { this.closing.delete(tab.id); cx.notify(); }
    });
  }

  /** Working and waiting show by color; a quiet agent needs no words. */
  tab(tab, space, agent, t) {
    const program = panes().find(p => p.tab === tab.id && p.program)?.program, tone = agent && agent.status !== "idle" ? t[agent.status] : null;
    const name = tab.named ? tab.name : agent ? agentName() : "Terminal", face = tab.active ? t.foreground : t.muted;
    return press(h_flex().id(`chat-${tab.id}`).min_w(0).h(28).px(10).gap(7).items_center().rounded(8).text_size(12).bg(tab.active ? t.selected : t.background).border_1().border_color(tab.active ? t.accent : t.input)
      .text_color(face).hover(s => s.bg(t.hover)).tooltip(agent?.title || name), () => run("tab.select", { id: tab.id }))
      .child(program?.icon && !program.tint ? image(program.icon).w(14).h(14).flex_none() : icon(program?.icon ?? (agent ? agentOf().icon : "icons/shell.svg"), 14, agent ? agentOf().color : SHELL))
      .child(div().min_w(0).truncate().child(name))
      .when(Boolean(tone), el => el.child(h_flex().flex_none().gap(4).items_center().text_size(10.5).text_color(tone).child(div().w(6).h(6).rounded(3).bg(tone)).child(WORDS[agent.status] ?? agent.status)))
      .when(space.tabs.length > 1, el => el.child(this.closing.has(tab.id) ? icon("spinner", 12, t.dim).spin(900)
        : press(div().id(`chat-close-${tab.id}`).flex_none().hover(s => s.opacity(0.6)).tooltip("Stop what runs in it, and close it").child(icon("x", 12, t.dim)), (_e, cx) => { cx.stop_propagation(); this.close(tab, cx); })));
  }

  render() {
    const t = theme(), space = spaces().find(s => s.active), live = agents();
    const button = (id, label, name, color, tip, fn) => press(h_flex().id(id).flex_none().h(28).px(10).gap(6).items_center().rounded(8).bg(color + "22").border_1().border_color(color + "66")
      .text_size(12).font_medium().text_color(color).hover(s => s.bg(color + "3D")).tooltip(tip).child(icon("plus", 12, color)).child(icon(name, 13, color)).child(label), fn);
    return h_flex().id("canopy-chat").size_full().px(8).gap(12).items_center().border_t(2).border_l(2).border_r(2).rounded_tl(10).rounded_tr(10).border_color(frameColor(t)).overflow_hidden().opacity(busy() ? 0.45 : 1)
      .child(h_flex().flex_1().min_w(0).gap(6).overflow_hidden().children((space?.tabs ?? []).map(tab => this.tab(tab, space, live.find(a => a.tab === tab.id), t))))
      .when(Boolean(space), el => el.child(h_flex().flex_none().gap(6)
        .child(button("chat-new-agent", agentName(), agentOf().icon, agentOf().color, `New ${agentName()} chat in this worktree`, () => startAgent(space)))
        .child(button("chat-new-terminal", "Terminal", "icons/shell.svg", SHELL, "New plain terminal in this worktree", () => {
          const folder = worktreeOf(space, worktrees())?.path;
          run("tab.new", { space: space.id, ...(folder ? { folder } : {}), focus: true });
        }))));
  }
}
