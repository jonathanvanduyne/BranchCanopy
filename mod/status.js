// The left column's upper island: where the selected worktree's ticket and pull request stand, and what waits on you.
// Two tiles say it at a glance and open their pages; below them, the details, what to do, the unresolved comments and the errors.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { notify } from "herdr";
import { shownInChecks } from "./checking.js";
import { button } from "./button.js";
import { INK, TINT } from "./colors.js";
import {
  EYE,
  HOSTS,
  agentName,
  agentOf,
  ago,
  checksOf,
  current,
  endedOf,
  frameColor,
  headOf,
  hostName,
  icon,
  isDefault,
  lookAgain,
  lookedAt,
  mono,
  nothingYet,
  openOn,
  openSetup,
  openUrl,
  ownerOf,
  prOf,
  prPage,
  press,
  removeWorktree,
  report,
  reviewOf,
  showUpdates,
  ticketName,
  ticketOf,
  ticketUrl,
  tool,
  tracker,
  trackerName,
  wordsOf,
  zoomed,
} from "./data.js";
import { Errors, howMany } from "./errors.js";
import { trouble } from "./mistakes.js";
import { grip } from "./grip.js";
import { kept } from "./kept.js";
import { endOf } from "./order.js";
import { legible } from "./palette.js";
import { bareTitle } from "./pulls.js";
import { ROUND, TEXT, circle } from "./sizes.js";
import { theme } from "./theme.js";
import { promptFor, todoColor } from "./todo.js";
import { many } from "./words.js";
import { askAgent, fixConflicts, openPr } from "./work.js";

const PR = "mods/canopy/pull-request.svg",
  OUT = "mods/canopy/external.svg",
  AGAIN = "mods/canopy/refresh.svg";
const REVIEWER = {
  APPROVED: ["Approved", "positive"],
  CHANGES_REQUESTED: ["Asked for changes", "negative"],
  AGAIN: ["Asked to look again", "info"],
  ASKED: ["Not reviewed yet", "muted"],
  DISMISSED: ["Dismissed", "muted"],
};
const GROUPS = [
  ["reply", "Reply", "negative"],
  ["fix", "Fix", "warning"],
  ["next", "Next step", "info"],
];

/** A ticket status's color: what stops it, then review, then the three stages every tracker has. */
function toneOf(k, t) {
  if (k.category === "done") return t.positive;
  if (/revision|reject|fail/i.test(k.status)) return t.negative;
  if (/hold|block/i.test(k.status)) return t.warning;
  if (/review|qa|test|verif/i.test(k.status)) return INK.pull;
  return k.category === "new" ? t.muted : t.accent;
}

export class Status {
  init() {
    this.width = 560;
    this.asked = new Map();
    this.logs = new Map();
    this.errors = new Errors();
  } // row id -> "busy" or "sent"

  get tab() {
    return kept.updates.get() ?? "details";
  }
  from(name) {
    return name === "ticket" ? ["file-text", INK.ticket] : [PR, INK.pull];
  }

  /** A failed check's log: a first click reads and shows it, the next one folds it away. */
  log(n, cx) {
    const w = current(),
      key = `${w?.path} ${n.url}`,
      known = this.logs.get(key);
    if (!w || known?.busy) return;
    if (known && !known.error) {
      this.logs.set(key, { ...known, open: !known.open });
      return;
    }
    this.logs.set(key, { busy: true, open: true });
    cx.spawn(async cx => {
      try {
        this.logs.set(key, { open: true, ...(await tool("checklog.py", ["show", w.path, n.url], 90000)) });
      } catch (e) {
        this.logs.set(key, { open: true, error: String(e.message ?? e) });
      }
      cx.notify();
    });
  }
  /** The link under a failing check, and the log itself once it is open. */
  logOf(n, t) {
    const l = this.logs.get(`${current()?.path} ${n.url}`);
    return v_flex()
      .gap(5)
      .child(
        press(
          h_flex()
            .id(`log-${n.id}`)
            .h(18)
            .gap(5)
            .items_center()
            .text_size(TEXT.note)
            .text_color(t.dim)
            .hover(s => s.text_color(t.foreground)),
          (_e, cx) => {
            cx.stop_propagation();
            this.log(n, cx);
          },
        )
          .child(l?.busy ? icon("spinner", 10, t.accent).spin(900) : icon(l?.open ? "chevron-down" : "chevron-right", 10, t.dim))
          .child(l?.busy ? "Reading its log" : l?.open ? "Hide the log" : "Show the log"),
      )
      .when(Boolean(l?.open && !l.busy), el =>
        el.child(
          l.text
            ? div()
                .id(`log-text-${n.id}`)
                .max_h(180)
                .overflow_y_scroll()
                .p(8)
                .rounded(ROUND.item)
                .bg(t.background)
                .font_family(mono())
                .text_size(TEXT.badge)
                .line_height("15px")
                .text_color(t.muted)
                .child(l.text)
            : div()
                .text_size(TEXT.small)
                .text_color(t.dim)
                .child(l.error ? `Couldn't read it: ${l.error}` : `${l.why} Click the row to open it.`),
        ),
      );
  }

  /** Hands a row to the worktree's chat. A conflict is merged in first, so the AI tool has something to resolve. */
  ask(n, pr, cx) {
    const w = current(),
      key = `${w?.path} ${n.id}`;
    if (!w || this.asked.get(key) === "busy") return;
    this.asked.set(key, "busy");
    cx.spawn(async cx => {
      let sent = false;
      try {
        if (n.id === "conflict") {
          notify({ title: await fixConflicts(w, pr?.base), timeout: 9000 });
          sent = true;
        } else {
          const log = n.check && this.logs.get(`${w.path} ${n.url}`)?.text;
          sent = await askAgent(
            w,
            [
              promptFor(n, pr),
              log &&
                `The end of its log, as the check printed it:\n${log
                  .split("\n")
                  .map(l => `> ${l}`)
                  .join("\n")}`,
            ]
              .filter(Boolean)
              .join("\n\n"),
          );
        }
      } catch (e) {
        report("Couldn't merge", e, w);
      }
      if (sent) this.asked.set(key, "sent");
      else this.asked.delete(key);
      cx.notify();
    });
  }
  asker(n, pr, t) {
    const conflict = n.id === "conflict" && pr?.mine !== false;
    if (!conflict && (n.id === "conflict" || !promptFor(n, pr))) return null;
    const state = this.asked.get(`${current()?.path} ${n.id}`),
      busy = state === "busy";
    return press(
      h_flex()
        .id(`ask-${n.id}`)
        .flex_none()
        .h(20)
        .px(7)
        .gap(5)
        .items_center()
        .rounded(ROUND.chip)
        .text_size(TEXT.note)
        .font_medium()
        .bg(agentOf().color + TINT.soft)
        .text_color(legible(state === "sent" ? t.positive : agentOf().color, t, agentOf().color + TINT.medium))
        .whitespace_nowrap()
        .hover(s => s.bg(agentOf().color + TINT.medium))
        .tooltip(
          conflict
            ? `Merges ${pr?.base ?? "the base branch"} into this worktree and has ${agentName()} resolve the conflicts. Nothing is pushed.`
            : `Sends this to the chat below. ${agentName()} drafts, you decide: nothing is posted or pushed.`,
        ),
      (_e, cx) => {
        cx.stop_propagation();
        this.ask(n, pr, cx);
      },
    )
      .when(busy, el => el.child(icon("spinner", 11, agentOf().color).spin(900)))
      .when(state === "sent", el => el.child(icon("check", 11, t.positive)))
      .child(state === "sent" ? "Sent" : conflict ? "Fix conflicts" : this.narrow ? "Ask" : `Ask ${agentName()}`);
  }

  /** Icon by where it comes from, a title, where, when, and up to two lines of what was said. */
  line(n, tone, t, pr = null) {
    const [mark, color] = this.from(n.from),
      ask = this.asker(n, pr, t);
    return press(
      h_flex()
        .id(n.id)
        .mx(6)
        .px(8)
        .py(5)
        .gap(9)
        .items_start()
        .rounded(ROUND.control)
        .hover(s => s.bg(t.hover))
        .tooltip(n.from === "ticket" ? `Open in ${trackerName()}` : `Open on ${pr ? (HOSTS[pr.host] ?? "GitHub") : "the web"}`),
      (_e, cx) => openUrl(cx, n.url),
    )
      .child(
        h_flex()
          .flex_none()
          .w(20)
          .h(20)
          .items_center()
          .justify_center()
          .rounded(ROUND.chip)
          .bg(color + TINT.soft)
          .child(icon(mark, 12, color)),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(
            h_flex()
              .h(20)
              .gap(6)
              .items_center()
              .text_size(TEXT.body)
              .child(div().flex_none().w(6).h(6).rounded(circle(6)).bg(tone))
              .child(div().flex_shrink_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(n.title))
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(TEXT.note)
                  .text_color(t.dim)
                  .child(n.where ?? ""),
              )
              .when(Boolean(n.at), el => el.child(div().flex_none().text_size(TEXT.note).text_color(t.dim).child(ago(n.at)))),
          )
          .when(Boolean(n.text), el => el.child(div().max_h(34).overflow_hidden().text_size(TEXT.body).line_height("17px").text_color(t.muted).child(n.text)))
          .when(Boolean(n.check && n.url), el => el.child(this.logOf(n, t))),
      )
      .children(ask ? [ask] : []);
  }

  // --- the two cards ---

  get narrow() {
    return this.width < 440;
  } // then one below the other
  /** Is there so little height that the two cards would leave nothing for the list under them? Then each is one line. */
  get low() {
    return (this.height ?? 999) < (this.narrow ? 440 : 250);
  }
  side(el) {
    return this.narrow ? el.flex_none().w_full() : el.flex_1().flex_basis(0);
  }

  /** One quiet card, the same three rows for both: where it lives and its state, its title, then the facts that matter. Only the state has a strong color. */
  tile(id, tip, url, t) {
    return press(
      this.side(v_flex().id(id))
        .min_w(0)
        .h(this.low ? 32 : 98)
        .px(11)
        .py(this.low ? 6 : 9)
        .gap(5)
        .rounded(ROUND.card)
        .overflow_hidden()
        .bg(t.raised)
        .border_1()
        .border_color(t.input)
        .hover(s => s.border_color(t.dim))
        .tooltip(tip),
      (_e, cx) => openUrl(cx, url),
    );
  }
  head(from, name, key, state, tone, t, more = []) {
    const [mark, color] = this.from(from);
    return h_flex()
      .flex_none()
      .h(18)
      .gap(6)
      .items_center()
      .text_size(TEXT.body)
      .whitespace_nowrap()
      .child(icon(mark, 13, color))
      .child(div().flex_none().text_color(color).font_medium().child(name))
      .child(div().flex_none().font_semibold().text_color(t.foreground).child(key))
      .children(more)
      .child(div().flex_1())
      .when(Boolean(state), el =>
        el.child(
          h_flex()
            .flex_shrink_1()
            .min_w(0)
            .h(18)
            .px(8)
            .gap(5)
            .items_center()
            .rounded(circle(18))
            .bg(tone + TINT.soft)
            .text_size(TEXT.note)
            .font_semibold()
            .text_color(legible(tone, t, tone + TINT.soft))
            .child(div().flex_none().w(6).h(6).rounded(circle(6)).bg(tone))
            .child(div().min_w(0).truncate().child(state)),
        ),
      );
  }
  /** Up to two lines, cut at a word: the toolkit can only shorten one line itself. About 6.2 px a letter. */
  title(text, t) {
    const room = Math.floor((this.narrow ? this.width - 45 : (this.width - 77) / 2) / 6.2) * 2 - 6,
      short = text.length <= room ? text : `${text.slice(0, room).replace(/\s+\S*$/, "")}…`;
    return div().flex_1().min_h(0).overflow_hidden().text_size(TEXT.control).line_height("17px").text_color(t.foreground).child(short);
  }
  /** The last row: [words, color] each, the most important first, since what doesn't fit wraps out of sight. `right` stays. */
  facts(all, right, t) {
    return h_flex()
      .flex_none()
      .h(16)
      .gap(10)
      .items_center()
      .text_size(TEXT.note)
      .whitespace_nowrap()
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .h(16)
          .gap_x(10)
          .flex_wrap()
          .items_start()
          .line_height("16px")
          .overflow_hidden()
          .children(
            all.filter(Boolean).map(([words, color]) =>
              div()
                .flex_none()
                .text_color(legible(color ?? t.muted, t))
                .child(words),
            ),
          ),
      )
      .child(h_flex().flex_none().gap(5).text_color(t.dim).children(right));
  }

  ticket(keys, t) {
    const key = keys.includes(this.key) ? this.key : keys[0],
      k = ticketOf(key),
      jira = kept.jira.get(),
      known = Boolean(k?.status),
      state = kept.remote.get()?.tracker,
      app = trackerName(),
      short = app.replace(" DevOps", ""); // the status needs the room
    if (!known && state === "connect")
      return this.empty("no-tracker", "file-text", `${ticketName(key)} in ${app}`, `Connect ${app} to see its status`, openSetup, t);
    const others = keys
      .filter(o => o !== key)
      .map(o =>
        press(
          h_flex()
            .id(`key-${o}`)
            .flex_none()
            .h(16)
            .px(5)
            .items_center()
            .rounded(ROUND.mark)
            .bg(t.raised)
            .text_size(TEXT.mini)
            .text_color(t.muted)
            .hover(s => s.text_color(t.foreground))
            .tooltip(`Show ${ticketName(o)}`)
            .child(ticketName(o)),
          (_e, cx) => {
            cx.stop_propagation();
            this.key = o;
          },
        ),
      );
    if (!known)
      return this.tile("tile-ticket", `Open in ${app}`, ticketUrl(key), t)
        .child(this.head("ticket", short, ticketName(key), null, null, t, others))
        .child(
          h_flex()
            .h(17)
            .gap(6)
            .items_center()
            .text_size(TEXT.body)
            .text_color(t.dim)
            .when(Boolean(jira?.asking), el => el.child(icon("spinner", 11, t.dim).spin(900)))
            .child(
              div()
                .min_w(0)
                .truncate()
                .child(
                  jira?.asking ? `Asking ${app}…` : (k?.error ?? jira?.error ?? (!state || ["ok", "off", "login"].includes(state) ? "Not read yet" : state)),
                ),
            ),
        );
    const stops = (k.blockers ?? []).length,
      talk = k.talk?.length ?? 0,
      title = k.summary || "No title";
    return this.tile("tile-ticket", `${title}\nOpen in ${app}`, ticketUrl(key), t)
      .child(this.head("ticket", short, ticketName(key), k.status, toneOf(k, t), t, others))
      .child(this.title(title, t))
      .child(
        this.facts(
          [
            stops > 0 && [`Blocked by ${stops}`, t.negative],
            k.mine ? ["Yours"] : [k.assignee ?? "Unassigned", t.warning],
            k.priority && [
              /^\d+$/.test(k.priority) ? `Priority ${k.priority}` : `${k.priority} priority`,
              /high|critical|urgent/i.test(k.priority) ? t.warning : t.muted,
            ],
            talk > 0 && [many(talk, "comment")],
          ],
          k.updated ? [ago(k.updated) === "now" ? "Updated now" : `Updated ${ago(k.updated)} ago`] : [],
          t,
        ),
      );
  }

  pull(pr, keys, t) {
    const [words, rc] = pr.draft ? ["Draft", "muted"] : reviewOf(pr),
      [checks, cc] = checksOf(pr),
      host = HOSTS[pr.host] ?? "GitHub",
      open = pr.threads?.open ?? 0,
      bad = pr.checks?.bad;
    return this.tile("tile-pr", `${pr.title}\nOpen on ${host}`, pr.url, t)
      .child(this.head("pr", host, `#${pr.number}`, words, t[rc], t))
      .child(this.title(bareTitle(pr.title, keys), t))
      .child(
        this.facts(
          [
            pr.conflict && ["Conflicts", t.negative],
            [bad ? `${many(bad, "check")} failing` : checks, t[cc]],
            open > 0 && [`${open} unresolved`, INK.talk],
            pr.mine === false && [`By ${pr.author}`],
          ],
          pr.files > 0 ? [div().text_color(t.positive).child(`+${pr.add}`), div().text_color(t.negative).child(`−${pr.del}`)] : [],
          t,
        ),
      );
  }

  /** Why the pull requests aren't there, with what helps. */
  unread(error, t) {
    const why = trouble(error);
    return ["again", "wait"].includes(why?.fix)
      ? this.empty("no-pr", PR, why.fix === "wait" ? "GitHub was asked too often" : "Can't reach the code host", "Look again", () => lookAgain(), t)
      : this.empty(
          "no-pr",
          PR,
          why?.fix === "sign-in" ? "You aren't signed in" : "Couldn't read pull requests",
          why?.fix === "sign-in" ? "Sign in" : "Check the sign-in",
          () => openSetup(why?.fix === "sign-in" ? "host" : undefined),
          t,
        );
  }

  /** Has it no commit yet that its base doesn't have? Then there is nothing to open a pull request with. */
  bare(w) {
    const now = kept.git.get();
    return now?.root !== w.path || now.own === 0; // while it isn't known yet, nothing is offered that may go away again
  }
  /** What you wrote that it is for, where a ticket would be. */
  words(words, t) {
    return this.side(v_flex().id("own-words"))
      .min_w(0)
      .h(98)
      .px(12)
      .py(9)
      .gap(5)
      .rounded(ROUND.card)
      .bg(t.raised)
      .overflow_hidden()
      .tooltip(words)
      .child(
        h_flex()
          .flex_none()
          .gap(6)
          .items_center()
          .text_size(TEXT.body)
          .text_color(t.muted)
          .child(icon("file-text", 13, INK.ticket))
          .child("What you want to do"),
      )
      .child(div().min_w(0).text_size(TEXT.control).line_height("18px").text_color(t.foreground).child(words));
  }

  empty(id, mark, words, link, go, t) {
    const box = this.side((this.low ? h_flex() : v_flex()).id(id))
      .min_w(0)
      .h(this.low ? 32 : 98)
      .px(12)
      .gap(this.low ? 10 : 5)
      .when(!this.low, el => el.justify_center())
      .rounded(ROUND.card)
      .border_1()
      .border_dashed()
      .border_color(t.input)
      .overflow_hidden()
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .text_size(TEXT.body)
          .text_color(t.dim)
          .child(icon(mark, 13, t.dim))
          .child(div().min_w(0).truncate().child(words)),
      )
      .when(Boolean(go), el => el.child(div().text_size(TEXT.small).text_color(t.accent).child(link)));
    return go
      ? press(
          box.hover(s => s.bg(t.hover)),
          go,
        )
      : box;
  }

  // --- the lists under them ---

  /** `elsewhere`: how many more there are, which the island Checks shows. */
  todo(rows, pr, t, elsewhere = 0) {
    const w = current(),
      ended = endedOf(w);
    if (!rows.length && ended && !ended.later)
      return [
        h_flex()
          .h(52)
          .px(14)
          .gap(8)
          .items_center()
          .text_size(TEXT.control)
          .text_color(t.positive)
          .child(icon("circle-check", 15, t.positive))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .child(ended.state === "merged" ? "Merged. This work is done!" : "Closed. Nothing is left to do here"),
          )
          .child(button("done-remove", "Remove this worktree…", "main", t, () => removeWorktree(w))),
      ];
    if (!rows.length)
      return [
        h_flex()
          .h(40)
          .px(14)
          .gap(8)
          .items_center()
          .text_size(TEXT.control)
          .text_color(elsewhere ? t.muted : t.positive)
          .child(elsewhere ? icon("mods/canopy/flask.svg", 15, t.muted) : icon("circle-check", 15, t.positive))
          .child(elsewhere ? "What is left to fix is in Checks" : "Nothing on your end holds this up"),
      ];
    return GROUPS.flatMap(([id, words, color]) => {
      const some = rows.filter(r => r.group === id);
      return some.length ? [this.group(words, some.length, t[color], t), ...some.map(r => this.line(r, t[color], t, pr))] : [];
    });
  }
  group(words, count, color, t) {
    return h_flex()
      .h(24)
      .px(14)
      .gap(6)
      .items_center()
      .text_size(TEXT.note)
      .font_semibold()
      .text_color(color)
      .child(words)
      .when(count !== null, el => el.child(div().text_color(t.dim).child(String(count))));
  }

  /** Open threads and what else needs a reply. Red waits on you; a grey one you answered last, but it is still open. */
  comments(rows, pr, t) {
    if (!rows.length)
      return [
        h_flex()
          .h(40)
          .px(14)
          .gap(8)
          .items_center()
          .text_size(TEXT.control)
          .text_color(t.positive)
          .child(icon("circle-check", 15, t.positive))
          .child("No unresolved comments"),
      ];
    return rows.map(c =>
      this.line(
        {
          id: `talk-${c.from}-${c.id}`,
          from: c.from,
          title: !c.mine ? c.author : c.by ? `You answered ${c.by}` : "You",
          where: c.where,
          at: c.at,
          url: c.url,
          text: c.text || (c.state === "CHANGES_REQUESTED" ? "Asked for changes" : "(no text)"),
          author: c.mine ? null : c.author,
          path: c.path,
          line: c.line,
        },
        c.mine || c.theirs ? t.dim : t.negative,
        t,
        pr,
      ),
    );
  }

  details(tickets, pr, t) {
    const row = (id, label, value, color = t.foreground, url = null) => {
      const el = h_flex()
        .id(`detail-${id}`)
        .mx(6)
        .px(8)
        .h(24)
        .gap(8)
        .items_center()
        .rounded(ROUND.item)
        .text_size(TEXT.body)
        .child(div().flex_none().w(84).text_color(t.dim).child(label))
        .child(div().flex_shrink_1().min_w(0).truncate().text_color(color).child(value))
        .when(Boolean(url), e => e.child(icon(OUT, 11, color)));
      return url
        ? press(
            el.hover(s => s.bg(t.hover)),
            (_e, cx) => openUrl(cx, url),
          )
        : el;
    };
    const out = [];
    for (const [key, k] of tickets) {
      if (!k.status) continue;
      if (tickets.length > 1) out.push(this.group(ticketName(key), null, INK.ticket, t)); // the tile above names a single one
      out.push(
        row(`${key}-status`, "Status", k.status, toneOf(k, t), ticketUrl(key)),
        row(`${key}-who`, "Assignee", k.assignee ?? "Nobody", k.mine ? t.foreground : t.warning),
      );
      if (k.parent) out.push(row(`${key}-parent`, "Part of", `${ticketName(k.parent.key)} ${k.parent.summary}`, INK.ticket, ticketUrl(k.parent.key)));
      for (const b of k.blockers ?? [])
        out.push(row(`${key}-by-${b.key}`, "Blocked by", `${ticketName(b.key)} ${b.summary} (${b.status})`, t.warning, ticketUrl(b.key)));
      if (k.priority)
        out.push(row(`${key}-priority`, "Priority", [k.priority, k.type].filter(Boolean).join(", "), /high/i.test(k.priority) ? t.warning : t.foreground));
      if (k.reporter) out.push(row(`${key}-reporter`, "Reported by", k.reporter));
      if (k.due) out.push(row(`${key}-due`, "Due", k.due, k.category !== "done" && Date.parse(`${k.due}T23:59:59`) < Date.now() ? t.negative : t.foreground));
      for (const p of k.pages ?? []) out.push(row(`${key}-page-${p.host}-${p.id}`, "Confluence", p.title || "A page without a title", INK.ticket, p.url));
    }
    if (pr) {
      const [checks, cc] = checksOf(pr),
        c = pr.checks;
      if (out.length) out.push(div().mx(14).my(5).h(1).flex_none().bg(t.input)); // ticket above, pull request below
      out.push(row("base", "Merges into", pr.base ?? "?", pr.conflict ? t.negative : t.foreground));
      for (const r of pr.reviewers ?? []) {
        const [words, color] = REVIEWER[r.state] ?? [r.state, "muted"];
        out.push(row(`reviewer-${r.name}`, r.state === "ASKED" ? "Asked" : "Reviewer", `${r.name}: ${words}`, t[color], r.url));
      }
      out.push(
        row(
          "checks",
          "Checks",
          c && (c.ok || c.bad || c.running)
            ? [c.bad && `${c.bad} failing`, c.running && `${c.running} running`, c.ok && `${c.ok} passed`].filter(Boolean).join(", ")
            : checks,
          t[cc],
          prPage(pr, "checks"),
        ),
      );
      if (pr.threads)
        out.push(
          row("threads", "Threads", `${pr.threads.open} open${pr.waiting ? ` (${pr.waiting} you answered last)` : ""}, ${pr.threads.resolved} resolved`),
        );
      if (pr.files) out.push(row("size", "Size", `${pr.files} files, +${pr.add} −${pr.del}`, t.foreground, prPage(pr, "files")));
    }
    return out.length
      ? out
      : [
          div()
            .px(14)
            .py(8)
            .text_size(TEXT.body)
            .text_color(t.dim)
            .child(
              tracker() === "none"
                ? "The pull request's reviewers, checks and size show here once there is one"
                : "The ticket and the pull request show here once this branch has them",
            ),
        ];
  }

  render() {
    return this.draw().child(grip(this, "summary", theme()));
  }
  draw() {
    const t = theme(),
      sel = current(),
      data = kept.remote.get(),
      jira = kept.jira.get(),
      pr = prOf(sel),
      over = endedOf(sel),
      at = headOf(sel);
    const keys = [...new Set([...(sel?.tickets ?? []), ...(pr?.tickets ?? [])])],
      { tickets, rows: all, open } = openOn(pr, sel?.tickets ?? [], t),
      rows = shownInChecks(sel) ? all.filter(r => !r.check && r.id !== "checks") : all; // those are in Checks while that is there
    const root = v_flex()
      .id("canopy-status")
      .relative()
      .size_full()
      .min_h(0)
      .overflow_hidden()
      .rounded(ROUND.card)
      .border_2()
      .border_color(frameColor(t))
      .text_color(t.foreground)
      .on_size_change((size, cx) => {
        this.width = zoomed(size).w;
        this.height = zoomed(size).h;
        cx.notify();
      });
    if (!sel)
      return root
        .child(div().p(14).text_size(TEXT.body).text_color(t.muted).child(nothingYet("The ticket and pull request show here once you open a worktree")))
        .when(howMany() > 0, el => el.child(div().id("canopy-errors").flex_1().min_h(0).overflow_y_scrollbar().children(this.errors.list(t))));
    const tab = this.tab;
    const unplaced = tracker() === "azure" && !kept.config.get()?.azure?.project && hostName(sel.repo) !== HOSTS.azure;
    const looking = Boolean(jira?.asking) || kept.looking.get() === true;
    const error = data?.error ?? (keys.length ? jira?.error : null);
    const pick = (id, label, count, color) =>
      press(
        h_flex()
          .id(`updates-${id}`)
          .flex_none()
          .h(24)
          .px(9)
          .gap(6)
          .items_center()
          .rounded(ROUND.item)
          .text_size(TEXT.body)
          .bg(tab === id ? t.selected : t.background)
          .text_color(tab === id ? t.foreground : t.dim)
          .hover(s => s.bg(t.hover))
          .child(label)
          .when(count > 0, el =>
            el.child(
              h_flex()
                .h(15)
                .min_w(15)
                .px(4)
                .items_center()
                .justify_center()
                .rounded(circle(15))
                .bg(color)
                .text_size(TEXT.mini)
                .font_semibold()
                .text_color(t.chrome)
                .child(String(count)),
            ),
          ),
        () => showUpdates(id),
      );
    const owner = ownerOf(sel);
    return root
      .when(Boolean(owner), el =>
        el.child(
          h_flex()
            .flex_none()
            .h(26)
            .px(14)
            .gap(7)
            .items_center()
            .bg(INK.review + TINT.soft)
            .text_size(TEXT.body)
            .text_color(legible(INK.review, t, INK.review + TINT.soft))
            .child(icon(EYE, 12, INK.review))
            .child(div().min_w(0).truncate().child(`${owner}'s work. You are reviewing it.`)),
        ),
      )
      .child(
        (this.narrow ? v_flex() : h_flex())
          .flex_none()
          .p(8)
          .pb(6)
          .gap(8)
          .when(tracker() !== "none" || Boolean(wordsOf(sel)), el =>
            el.child(
              keys.length
                ? this.ticket(keys, t)
                : wordsOf(sel)
                  ? this.words(wordsOf(sel), t)
                  : this.empty(
                      "no-ticket",
                      "file-text",
                      `${unplaced ? "No Azure DevOps project" : `No ${{ github: "issue", azure: "work item" }[tracker()] ?? "ticket"} in branch name`}`,
                      unplaced ? "Set it" : "",
                      unplaced ? openSetup : null,
                      t,
                    ),
            ),
          )
          .child(
            pr
              ? this.pull(pr, keys, t)
              : !lookedAt(sel.repo)
                ? this.empty("no-pr", PR, "Loading…", "", null, t)
                : data.failed?.includes(sel.repo)
                  ? this.unread(data.error, t)
                  : over
                    ? this.empty("over-pr", PR, endOf(over)[1], `See it on ${hostName(sel.repo)}`, (_e, cx) => openUrl(cx, over.url), t)
                    : at
                      ? this.empty(
                          "at-pr",
                          PR,
                          `#${at.number} ${at.title}`,
                          at.mine ? "Open it" : `By ${at.author}. Open it`,
                          (_e, cx) => openUrl(cx, at.url),
                          t,
                        )
                      : this.empty(
                          "no-pr",
                          PR,
                          "No open pull request",
                          "Open one",
                          sel.branch && !isDefault(sel) && !this.bare(sel) ? () => openPr(sel) : null,
                          t,
                        ),
          ),
      )
      .child(
        h_flex()
          .flex_none()
          .h(32)
          .px(8)
          .gap(2)
          .items_center()
          .border_b(1)
          .border_color(t.input)
          .child(pick("details", "Details", 0, t.dim))
          .child(pick("todo", "To do", rows.length, todoColor(rows, t)))
          .child(pick("talk", this.width < 520 ? "Comments" : "Unresolved comments", open.length, INK.talk))
          .child(pick("errors", "Errors", howMany(), t.negative))
          .child(div().flex_1())
          .child(
            press(
              h_flex()
                .id("updates-refresh")
                .flex_none()
                .h(24)
                .px(7)
                .gap(5)
                .items_center()
                .rounded(ROUND.item)
                .text_size(TEXT.note)
                .text_color(error ? t.negative : t.dim)
                .hover(s => s.bg(t.hover))
                .tooltip(error ?? `Ask ${[...new Set([hostName(sel.repo), ...(tracker() === "none" ? [] : [trackerName()])])].join(" and ")} again`)
                .child(looking ? icon("spinner", 12, t.dim).spin(900) : icon(AGAIN, 12, error ? t.negative : t.dim))
                .child(error ? "Couldn't refresh" : data?.at ? ago(data.at) : "…"),
              () => {
                if (!looking) lookAgain();
              },
            ),
          ),
      )
      .child(
        v_flex()
          .id(`canopy-status-${tab}-${sel.path}`)
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .py(4)
          .children(
            tab === "errors"
              ? this.errors.list(t)
              : tab === "talk"
                ? this.comments(open, pr, t)
                : tab === "details"
                  ? this.details(tickets, pr, t)
                  : this.todo(rows, pr, t, all.length - rows.length),
          ),
      );
  }
}
