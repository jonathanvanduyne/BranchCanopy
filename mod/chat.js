// The left column's lower island: the tabs over the chat. Keeps Claude there: a space that only has plain terminals gets a Claude tab of its own.
import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, checking, layout, panes, run, spaces } from "herdr";
import { startIn } from "./allow.js";
import { closeX } from "./button.js";
import { closeTab } from "./close.js";
import { INK, TINT } from "./colors.js";
import {
  AGENTS,
  EYE,
  agentName,
  agentOf,
  argv,
  busy,
  chatToOpen,
  frameColor,
  icon,
  nothingYet,
  openAgain,
  openPast,
  openSkills,
  statusOf,
  prefers,
  ownerOf,
  waitsForYou,
  press,
  resume,
  served,
  worktreeOf,
  worktrees,
  zoomed,
} from "./data.js";
import { boardOf } from "./arrange.js";
import { showBoard } from "./board.js";
import { anyFolded, focus } from "./focus.js";
import { planOf } from "./plans.js";
import { kept } from "./kept.js";
import { legible } from "./palette.js";
import { homeSpace } from "./home.js";
import { ROUND, TEXT, circle } from "./sizes.js";
import { CORNER, Drag, corner, cornerNow } from "./seam.js";
import { asMessages, showAs, terminalOf } from "./talks.js";
import { theme } from "./theme.js";

const WORDS = { working: "Working", blocked: "Needs you", done: "Done" };

/** Opens the agent in a new tab of the space, in the space's worktree (or where its terminal is). In a teammate's it asks first. */
function startAgent(space) {
  const tabs = new Set(space.tabs.map(t => t.id)),
    w = worktreeOf(space, worktrees());
  const folder = w?.path ?? panes().find(p => tabs.has(p.tab) && p.cwd)?.cwd ?? space.folder;
  return startIn(w, { space: space.id, folder, name: agentName(), argv: argv() });
}

/** What the buttons at the right take with their words, and the space around them. */
const ROOM = 379,
  PLAN = 60; // and its word on the button for the plan, the first one to go

export class Chat {
  drag = new Drag(["columns", "rows"]);
  init(_props, cx) {
    if (checking()) return;
    this.closing = new Set(); // tabs whose programs are being ended
    this.since = new Map(); // when each space was first seen shown without an agent
    this.known = null; // the spaces that were there before this layout opened
    cx.timer.every(500, () => {
      this.keep();
      this.fill();
    });
  }

  /** While no space is open, the way to one is in the chat's place: see idle.js. */
  fill() {
    const want = !spaces().some(s => s.active) ? "no-chat" : asMessages(terminalOf()) ? "talk" : "chat",
      find = node => (node?.id === "chat-stack" ? node : (node?.children ?? []).reduce((found, child) => found ?? find(child), null)),
      stack = find(layout());
    if (stack && (stack.active ?? "chat") !== want) run("layout.select", { stack: "chat-stack", child: want });
  }
  /** A space without a chat, as after a restart: the last one there goes on, or you are asked, or a new one starts. */
  async begin(space) {
    const w = worktreeOf(space, worktrees()),
      chat = w ? await chatToOpen(w, chat => openAgain(w, chat, space.id)) : null;
    if (chat === undefined) return;
    if (chat) startIn(w, { space: space.id, folder: w.path, name: AGENTS[chat.agent].name, argv: resume(chat) });
    else startAgent(space);
  }
  /** Once per set of terminals: quitting Claude leaves the plain terminal alone, a restart's new terminals get Claude again. */
  keep() {
    const all = spaces(),
      space = all.find(s => s.active);
    if (!space || space.machine || !kept.config.get() || busy()) return;
    this.known ??= new Set(all.map(s => s.id));
    if (!worktreeOf(space, worktrees())) return; // a terminal somewhere else, like in your home folder: no AI tool starts there by itself
    if (homeSpace(space)) return; // nobody works in a main checkout, so none starts there either
    const tabs = new Set(space.tabs.map(t => t.id)),
      terminals = panes()
        .filter(p => tabs.has(p.tab) && p.terminal)
        .map(p => p.terminal);
    if (!terminals.length) return;
    const mine = kept.served.get()?.[space.id] ?? [],
      serve = () => served(space.id, terminals);
    if (agents().some(a => a.space === space.id)) {
      this.since.delete(space.id);
      if (terminals.some(id => !mine.includes(id))) serve();
      return;
    }
    if (terminals.some(id => mine.includes(id)) || waitsForYou(worktreeOf(space, worktrees()))) return; // in a teammate's worktree it is yours to start
    // A space just made may have an agent that is still starting up.
    const from = this.since.get(space.id) ?? Date.now();
    this.since.set(space.id, from);
    if (Date.now() - from < (this.known.has(space.id) ? 2000 : 12000)) return;
    serve();
    this.begin(space);
  }

  close(tab, cx) {
    if (this.closing.has(tab.id)) return;
    this.closing.add(tab.id);
    cx.notify();
    cx.spawn(async cx => {
      try {
        await closeTab(tab);
      } finally {
        this.closing.delete(tab.id);
        cx.notify();
      }
    });
  }

  /** Working and waiting show by color; a quiet agent needs no words. */
  tab(tab, space, agent, starts, t) {
    const program = panes().find(p => p.tab === tab.id && p.program)?.program,
      state = agent && statusOf(agent),
      tone = state && state !== "idle" ? t[state] : null;
    const name = starts ? `Starting ${agentName()}…` : tab.named ? tab.name : agent ? agentName() : "Terminal",
      face = tab.active ? t.foreground : t.muted;
    return press(
      h_flex()
        .id(`chat-${tab.id}`)
        .when(tab.active, el => el.flex_none()) // where there is little room, the others give way
        .min_w(0)
        .h(28)
        .px(10)
        .gap(7)
        .items_center()
        .rounded(ROUND.control)
        .text_size(TEXT.body)
        .bg(tab.active ? t.selected : t.background)
        .border_1()
        .border_color(tab.active ? t.accent : t.input)
        .text_color(face)
        .hover(s => s.bg(t.hover))
        .tooltip(agent?.title || name),
      () => run("tab.select", { id: tab.id }),
    )
      .child(
        starts
          ? icon("spinner", 12, t.accent).spin(900)
          : program?.icon && !program.tint
            ? image(program.icon).w(14).h(14).flex_none()
            : icon(program?.icon ?? (agent ? agentOf().icon : "icons/shell.svg"), 14, agent ? agentOf().color : INK.shell),
      )
      .child(div().min_w(0).truncate().child(name))
      .when(Boolean(tone), el =>
        el.child(
          h_flex()
            .flex_none()
            .gap(4)
            .items_center()
            .text_size(TEXT.badge)
            .text_color(legible(tone, t, tab.active ? t.selected : null))
            .child(div().w(6).h(6).rounded(circle(6)).bg(tone))
            .child(WORDS[state] ?? state),
        ),
      )
      .when(space.tabs.length > 1 || !worktreeOf(space, worktrees()), el =>
        // one that has no card can be closed here, or nowhere
        el.child(
          this.closing.has(tab.id)
            ? icon("spinner", 12, t.dim).spin(900)
            : closeX(`chat-close-${tab.id}`, 17, "Stop what runs in it, and close it", t, (_e, cx) => this.close(tab, cx)),
        ),
      );
  }

  render() {
    const t = theme(),
      space = spaces().find(s => s.active),
      live = agents(),
      w = space && worktreeOf(space, worktrees());
    const starting = kept.starting.get(),
      up = live.some(a => a.space === space?.id) || panes().some(p => p.program?.agent && space?.tabs.some(tab => tab.id === p.tab)),
      begins = Boolean(space) && !up && starting?.space === space.id && Date.now() - starting.at < 30000;
    const owner = ownerOf(w),
      waits = waitsForYou(w) && !live.some(a => a.space === space.id);
    const roomy = (this.width ?? 600) - ROOM - (terminalOf(space) ? 34 : 0) >= (space?.tabs.length ?? 0) * (begins ? 150 : 115); // else the buttons keep to their icons, so that the tabs can be read
    const button = (id, label, name, color, tip, fn) =>
      press(
        h_flex()
          .id(id)
          .flex_none()
          .h(28)
          .px(10)
          .gap(6)
          .items_center()
          .rounded(ROUND.control)
          .bg(color + TINT.soft)
          .border_1()
          .border_color(color + TINT.line)
          .text_size(TEXT.body)
          .font_medium()
          .text_color(legible(color, t, color + TINT.medium))
          .hover(s => s.bg(color + TINT.medium))
          .tooltip(tip)
          .child(icon("plus", 12, color))
          .child(icon(name, 13, color))
          .when(roomy, el => el.child(label)),
        fn,
      );
    const at = cornerNow(),
      alone = anyFolded(),
      board = boardOf(layout()),
      terminal = terminalOf(space),
      reads = asMessages(terminal); // then the skills and the past are beside the field to write in
    return h_flex()
      .id("canopy-chat")
      .relative()
      .size_full()
      .pl(at.top && !at.right && !at.none ? CORNER + 6 : 8)
      .pr(at.top && at.right && !at.none ? CORNER + 6 : 8)
      .gap(12)
      .items_center()
      .border_t(2)
      .border_l(2)
      .border_r(2)
      .rounded_tl(ROUND.card)
      .rounded_tr(ROUND.card)
      .border_color(frameColor(t))
      .overflow_hidden()
      .opacity(busy() ? 0.45 : 1)
      .on_size_change((size, cx) => {
        this.width = zoomed(size).w;
        cx.notify();
      })
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(6)
          .overflow_hidden()
          .children(
            (space?.tabs ?? []).map(tab =>
              this.tab(
                tab,
                space,
                live.find(a => a.tab === tab.id),
                begins && tab.id === starting.tab,
                t,
              ),
            ),
          )
          .when(!space, el =>
            el.child(
              div()
                .px(6)
                .min_w(0)
                .truncate()
                .text_size(TEXT.body)
                .text_color(t.muted)
                .child(kept.config.get()?.repos?.length ? `Open a worktree to chat with ${agentName()}` : nothingYet()),
            ),
          ),
      )
      .when(waits && (this.width ?? 600) - 380 >= (space?.tabs.length ?? 0) * 105, el =>
        el.child(
          h_flex()
            .flex_none()
            .gap(6)
            .items_center()
            .text_size(TEXT.body)
            .text_color(t.muted)
            .tooltip(
              `${owner ? `This branch is ${owner}'s` : "This worktree is on no branch, so it may be a teammate's"}, and may bring settings for ${agentName()} that nobody here has looked at.\nStart it with the button beside this when you're ready`,
            )
            .child(icon(EYE, 14, INK.review))
            .child(`${agentName()} waits`),
        ),
      )
      .when(Boolean(space), el =>
        el.child(
          h_flex()
            .flex_none()
            .gap(6)
            .items_center()
            .when(Boolean(terminal), el =>
              el.child(
                press(
                  h_flex()
                    .id("chat-view")
                    .size(28)
                    .justify_center()
                    .items_center()
                    .rounded(ROUND.control)
                    .hover(s => s.bg(t.hover))
                    .tooltip(reads ? "Show this chat in its terminal" : "Show this chat as messages, with buttons"),
                  () => showAs(terminal, reads ? "terminal" : "messages"),
                ).child(icon(reads ? "terminal" : "mods/canopy/talk.svg", 14, t.muted)),
              ),
            )
            .when(Boolean(w) && !reads, el =>
              el.child(
                press(
                  h_flex()
                    .id("chat-skills")
                    .h(28)
                    .px(8)
                    .gap(6)
                    .items_center()
                    .rounded(ROUND.control)
                    .text_size(TEXT.body)
                    .text_color(t.muted)
                    .hover(s => s.bg(t.hover))
                    .tooltip(`What ${agentName()} can run here`)
                    .child(icon("mods/canopy/skills.svg", 13, t.muted))
                    .when(roomy, el => el.child("Skills")),
                  () => openSkills(w),
                ),
              ),
            )
            .when(Boolean(w) && !reads, el =>
              el.child(
                press(
                  h_flex()
                    .id("chat-past")
                    .size(28)
                    .justify_center()
                    .items_center()
                    .rounded(ROUND.control)
                    .hover(s => s.bg(t.hover))
                    .tooltip("Undo a request, or open a past chat")
                    .child(icon("clock", 14, t.muted)),
                  () => openPast(w),
                ),
              ),
            )
            .when(Boolean(w) && prefers("plan_board"), el =>
              el.child(
                press(
                  h_flex()
                    .id("chat-plan")
                    .h(28)
                    .px(8)
                    .gap(6)
                    .items_center()
                    .rounded(ROUND.control)
                    .text_size(TEXT.body)
                    .text_color(board ? t.foreground : t.muted)
                    .when(board, el => el.bg(t.selected))
                    .hover(s => s.bg(t.hover))
                    .tooltip(planOf(w) ? `The plan: ${planOf(w).title}` : "What is going to be built, on a board beside the chat")
                    .child(icon("layers", 13, board || planOf(w) ? t.accent : t.muted))
                    .when(roomy && (this.width ?? 600) - ROOM - PLAN >= (space?.tabs.length ?? 0) * 115, el => el.child("Plan")),
                  () => showBoard(),
                ),
              ),
            )
            .child(button("chat-new-agent", agentName(), agentOf().icon, agentOf().color, `New ${agentName()} chat in this worktree`, () => startAgent(space)))
            .child(
              button("chat-new-terminal", "Terminal", "icons/shell.svg", INK.shell, "New plain terminal in this worktree", () => {
                const folder = w?.path;
                run("tab.new", { space: space.id, ...(folder ? { folder } : {}), focus: true });
              }),
            )
            .child(
              press(
                h_flex()
                  .id("chat-focus")
                  .size(28)
                  .justify_center()
                  .items_center()
                  .rounded(ROUND.control)
                  .hover(s => s.bg(t.hover))
                  .tooltip(alone ? "Bring the other islands back" : "Focus: only the chat"),
                focus,
              ).child(icon(alone ? "mods/canopy/unfocus.svg" : "mods/canopy/focus.svg", 14, alone ? t.accent : t.muted)),
            ),
        ),
      )
      .when(at.top && !at.none, el => el.child(corner(this.drag, at, t)));
  }
}
