// The left column's upper island: where the selected worktree's ticket and pull request stand, and what waits on you.
// Two tiles say it at a glance and open their pages; below them, the details, what to do, and the unresolved comments.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { notify, setShared, shared, theme } from "herdr";
import { EYE, HOSTS, REVIEW, agentName, agentOf, ago, checksOf, chip, current, frameColor, hostName, icon, openSetup, openUrl, ownerOf, press, prOf, prPage, reviewOf, ticketName, ticketOf, ticketUrl, tracker, trackerName, zoomed } from "./data.js";
import { placeOf, promptFor, todo } from "./todo.js";
import { askAgent, fixConflicts, openPr } from "./work.js";

const TICKET = "#4C9AFF", PULL = "#B794F6"; // where a line comes from keeps its color everywhere in the island
const PR = "mods/canopy/pull-request.svg", OUT = "mods/canopy/external.svg", AGAIN = "mods/canopy/refresh.svg";
const REVIEWER = { APPROVED: ["Approved", "done"], CHANGES_REQUESTED: ["Asked for changes", "blocked"], AGAIN: ["Asked to look again", "accent"], ASKED: ["Not reviewed yet", "muted"], DISMISSED: ["Dismissed", "muted"] };
const GROUPS = [["reply", "Reply", "blocked"], ["fix", "Fix", "working"], ["next", "Next step", "accent"]];

/** A ticket status's color: what stops it, then review, then the three stages every tracker has. */
function toneOf(k, t) {
  if (k.category === "done") return t.done;
  if (/revision|reject|fail/i.test(k.status)) return t.blocked;
  if (/hold|block/i.test(k.status)) return t.working;
  if (/review|qa|test|verif/i.test(k.status)) return PULL;
  return k.category === "new" ? t.muted : t.accent;
}

export class Status {
  init() { this.width = 560; this.asked = new Map(); } // row id -> "busy" or "sent"

  get tab() { return shared("canopy.updates") ?? "details"; }
  from(name) { return name === "ticket" ? ["file-text", TICKET] : [PR, PULL]; }

  /** Hands a row to the worktree's chat. A conflict is merged in first, so the AI tool has something to resolve. */
  ask(n, pr, cx) {
    const w = current(), key = `${w?.path} ${n.id}`;
    if (!w || this.asked.get(key) === "busy") return;
    this.asked.set(key, "busy");
    cx.spawn(async cx => {
      let sent = false;
      try {
        if (n.id === "conflict") { notify({ title: await fixConflicts(w, pr?.base), timeout: 9000 }); sent = true; }
        else sent = await askAgent(w, promptFor(n, pr));
      } catch (e) { notify({ title: "Couldn't merge", body: String(e.message ?? e), level: "error", timeout: 12000 }); }
      if (sent) this.asked.set(key, "sent"); else this.asked.delete(key);
      cx.notify();
    });
  }
  asker(n, pr, t) {
    const conflict = n.id === "conflict" && pr?.mine !== false;
    if (!conflict && (n.id === "conflict" || !promptFor(n, pr))) return null;
    const state = this.asked.get(`${current()?.path} ${n.id}`), busy = state === "busy";
    return press(h_flex().id(`ask-${n.id}`).flex_none().h(20).px(7).gap(5).items_center().rounded(5).text_size(11).font_medium().bg(agentOf().color + "22").text_color(state === "sent" ? t.done : agentOf().color).whitespace_nowrap().hover(s => s.bg(agentOf().color + "44"))
      .tooltip(conflict ? `Merges ${pr?.base ?? "the base branch"} into this worktree and has ${agentName()} resolve the conflicts. Nothing is pushed.` : `Sends this to the chat below. ${agentName()} drafts, you decide: nothing is posted or pushed.`),
      (_e, cx) => { cx.stop_propagation(); this.ask(n, pr, cx); })
      .when(busy, el => el.child(icon("spinner", 11, agentOf().color).spin(900))).when(state === "sent", el => el.child(icon("check", 11, t.done)))
      .child(state === "sent" ? "Sent" : conflict ? "Fix conflicts" : this.narrow ? "Ask" : `Ask ${agentName()}`);
  }

  /** Icon by where it comes from, a title, where, when, and up to two lines of what was said. */
  line(n, tone, t, pr = null) {
    const [mark, color] = this.from(n.from), ask = this.asker(n, pr, t);
    return press(h_flex().id(n.id).mx(6).px(8).py(5).gap(9).items_start().rounded(7).hover(s => s.bg(t.hover)).tooltip(n.from === "ticket" ? `Open in ${trackerName()}` : `Open on ${pr ? HOSTS[pr.host] ?? "GitHub" : "the web"}`), () => openUrl(n.url))
      .child(h_flex().flex_none().w(20).h(20).items_center().justify_center().rounded(5).bg(color + "24").child(icon(mark, 12, color)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().h(20).gap(6).items_center().text_size(12)
          .child(div().flex_none().w(6).h(6).rounded(3).bg(tone))
          .child(div().flex_shrink_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(n.title))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(n.where ?? ""))
          .when(Boolean(n.at), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(ago(n.at)))))
        .when(Boolean(n.text), el => el.child(div().max_h(34).overflow_hidden().text_size(12).line_height("17px").text_color(t.muted).child(n.text))))
      .children(ask ? [ask] : []);
  }

  // --- the two tiles ---

  get narrow() { return this.width < 440; } // then one below the other
  side(el) { return this.narrow ? el.flex_none().w_full() : el.flex_1().flex_basis(0); }

  tile(id, tone, tip, url, t) {
    return press(this.side(v_flex().id(id)).min_w(0).h(76).pl(12).pr(8).py(8).gap(4).justify_center().rounded(8).overflow_hidden().relative().bg(tone + "14").border_1().border_color(tone + "55")
      .hover(s => s.bg(tone + "26")).tooltip(tip), () => openUrl(url))
      .child(div().absolute().left(0).top(0).bottom(0).w(3).bg(tone));
  }
  /** "Jira ABC-1 ↗" or "GitHub #1 ↗", in its source's color. */
  source(from, key, name) {
    const [mark, color] = this.from(from);
    return h_flex().flex_none().gap(6).items_center().text_size(12.5).text_color(color).whitespace_nowrap().child(icon(mark, 13, color))
      .child(div().font_semibold().child(name)).child(key).child(icon(OUT, 11, color));
  }
  head(from, name, key, state, tone, t, ...more) {
    return h_flex().h(18).gap(6).items_center().child(this.source(from, key, name)).children(more).child(div().flex_1())
      .child(h_flex().flex_shrink_1().min_w(0).h(18).px(8).items_center().rounded(9).bg(tone).text_size(10.5).font_semibold().text_color(t.chrome).child(div().min_w(0).truncate().child(state)));
  }
  title(text, t) { return div().h(17).truncate().text_size(12).text_color(t.foreground).child(text); }

  ticket(keys, t) {
    const key = keys.includes(this.key) ? this.key : keys[0], k = ticketOf(key), jira = shared("canopy.jira"), known = Boolean(k?.status), state = shared("canopy.remote")?.tracker, app = trackerName();
    if (!known && state === "connect") return this.empty("no-tracker", "file-text", `${ticketName(key)} in ${app}`, `Connect ${app} to see its status`, openSetup, t);
    const others = keys.filter(o => o !== key).map(o => press(h_flex().id(`key-${o}`).flex_none().h(16).px(5).items_center().rounded(4).bg(t.raised).text_size(10).text_color(t.muted).hover(s => s.text_color(t.foreground)).tooltip(`Show ${o}`).child(ticketName(o)),
      (_e, cx) => { cx.stop_propagation(); this.key = o; }));
    if (!known) return this.tile("tile-ticket", t.dim, `Open in ${app}`, ticketUrl(key), t)
      .child(h_flex().h(18).gap(6).items_center().child(this.source("ticket", ticketName(key), app)).children(others))
      .child(h_flex().h(17).gap(6).items_center().text_size(12).text_color(t.dim).when(Boolean(jira?.asking), el => el.child(icon("spinner", 11, t.dim).spin(900)))
        .child(div().min_w(0).truncate().child(jira?.asking ? `Asking ${app}…` : k?.error ?? jira?.error ?? (["ok", "off", "login", undefined].includes(state) ? "Not read yet" : state))));
    const tone = toneOf(k, t), stage = { new: 1, indeterminate: 2, done: 3 }[k.category] ?? 2;
    return this.tile("tile-ticket", tone, `${k.summary}\nOpen in ${app}`, ticketUrl(key), t)
      .child(this.head("ticket", app, ticketName(key), k.status, tone, t, ...others))
      .child(this.title(k.summary, t))
      .child(h_flex().h(16).gap(7).items_center().overflow_hidden().text_size(11).text_color(t.muted).whitespace_nowrap()
        .child(h_flex().flex_none().gap(2).children([1, 2, 3].map(n => div().w(12).h(4).rounded(2).bg(n <= stage ? tone : t.input))))
        .child(div().flex_none().text_color(k.mine ? t.muted : t.working).child(k.mine ? "Yours" : k.assignee ?? "Unassigned"))
        .when(Boolean(k.priority), el => el.child(div().flex_none().text_color(/high/i.test(k.priority) ? t.working : t.muted).child(k.priority)))
        .when(k.talk?.length > 0, el => el.child(div().flex_none().child(`${k.talk.length} ${k.talk.length === 1 ? "comment" : "comments"}`)))
        .child(div().flex_1()).when(Boolean(k.updated), el => el.child(div().flex_none().text_color(t.dim).child(ago(k.updated)))));
  }

  pull(pr, t) {
    const [words, rc] = pr.draft ? ["Draft", "muted"] : reviewOf(pr), [checks, cc] = checksOf(pr), tone = t[rc], host = HOSTS[pr.host] ?? "GitHub";
    return this.tile("tile-pr", tone, `${pr.title}\nOpen on ${host}`, pr.url, t)
      .child(this.head("pr", host, `#${pr.number}`, words, tone, t))
      .child(this.title(pr.title, t))
      .child(h_flex().h(18).gap(5).items_center().overflow_hidden()
        .child(chip(pr.checks?.bad ? `${pr.checks.bad} failing` : checks, t[cc], t))
        .when(pr.conflict, el => el.child(chip("Conflicts", t.blocked, t)))
        .child(div().flex_1())
        .when((this.narrow || this.width > 480) && pr.files > 0, el => el.child(h_flex().flex_none().gap(5).text_size(11).child(div().text_color(t.done).child(`+${pr.add}`)).child(div().text_color(t.blocked).child(`−${pr.del}`)))));
  }

  empty(id, mark, words, link, go, t) {
    const box = this.side(v_flex().id(id)).min_w(0).h(76).px(12).gap(4).justify_center().rounded(8).border_1().border_dashed().border_color(t.input).overflow_hidden()
      .child(h_flex().gap(6).items_center().text_size(12).text_color(t.dim).child(icon(mark, 13, t.dim)).child(div().min_w(0).truncate().child(words)))
      .when(Boolean(go), el => el.child(div().text_size(11.5).text_color(t.accent).child(link)));
    return go ? press(box.hover(s => s.bg(t.hover)), go) : box;
  }

  // --- the lists under them ---

  todo(rows, pr, t) {
    if (!rows.length) return [h_flex().h(40).px(14).gap(8).items_center().text_size(12.5).text_color(t.done).child(icon("circle-check", 15, t.done)).child("Nothing on your end holds this up")];
    return GROUPS.flatMap(([id, words, color]) => {
      const some = rows.filter(r => r.group === id);
      return some.length ? [this.group(words, some.length, t[color], t), ...some.map(r => this.line(r, t[color], t, pr))] : [];
    });
  }
  group(words, count, color, t) {
    return h_flex().h(24).px(14).gap(6).items_center().text_size(11).font_semibold().text_color(color).child(words).when(count !== null, el => el.child(div().text_color(t.dim).child(String(count))));
  }

  /** Open threads and what else needs a reply. Red waits on you; a grey one you answered last, but it is still open. */
  comments(rows, pr, t) {
    if (!rows.length) return [h_flex().h(40).px(14).gap(8).items_center().text_size(12.5).text_color(t.done).child(icon("circle-check", 15, t.done)).child("No unresolved comments")];
    return rows.map(c => this.line({ id: `talk-${c.from}-${c.id}`, from: c.from, title: !c.mine ? c.author : c.by ? `You answered ${c.by}` : "You", where: c.where, at: c.at, url: c.url,
      text: c.text || (c.state === "CHANGES_REQUESTED" ? "Asked for changes" : "(no text)"),
      author: c.mine ? null : c.author, path: c.path, line: c.line }, c.mine || c.theirs ? t.dim : t.blocked, t, pr));
  }

  details(tickets, pr, t) {
    const row = (id, label, value, color = t.foreground, url = null) => {
      const el = h_flex().id(`detail-${id}`).mx(6).px(8).h(24).gap(8).items_center().rounded(6).text_size(12).child(div().flex_none().w(84).text_color(t.dim).child(label))
        .child(div().flex_shrink_1().min_w(0).truncate().text_color(color).child(value)).when(Boolean(url), e => e.child(icon(OUT, 11, color)));
      return url ? press(el.hover(s => s.bg(t.hover)), () => openUrl(url)) : el;
    };
    const out = [];
    for (const [key, k] of tickets) {
      if (!k.status) continue;
      if (tickets.length > 1) out.push(this.group(ticketName(key), null, TICKET, t)); // the tile above names a single one
      out.push(row(`${key}-status`, "Status", k.status, toneOf(k, t), ticketUrl(key)), row(`${key}-who`, "Assignee", k.assignee ?? "Nobody", k.mine ? t.foreground : t.working));
      if (k.parent) out.push(row(`${key}-parent`, "Part of", `${ticketName(k.parent.key)} ${k.parent.summary}`, TICKET, ticketUrl(k.parent.key)));
      for (const b of k.blockers ?? []) out.push(row(`${key}-by-${b.key}`, "Blocked by", `${ticketName(b.key)} ${b.summary} (${b.status})`, t.working, ticketUrl(b.key)));
      if (k.priority) out.push(row(`${key}-priority`, "Priority", [k.priority, k.type].filter(Boolean).join(", "), /high/i.test(k.priority) ? t.working : t.foreground));
      if (k.reporter) out.push(row(`${key}-reporter`, "Reported by", k.reporter));
      if (k.due) out.push(row(`${key}-due`, "Due", k.due, k.category !== "done" && Date.parse(`${k.due}T23:59:59`) < Date.now() ? t.blocked : t.foreground));
    }
    if (pr) {
      const [checks, cc] = checksOf(pr), c = pr.checks;
      if (out.length) out.push(div().mx(14).my(5).h(1).flex_none().bg(t.input)); // ticket above, pull request below
      out.push(row("base", "Merges into", pr.base ?? "?", pr.conflict ? t.blocked : t.foreground));
      for (const r of pr.reviewers ?? []) { const [words, color] = REVIEWER[r.state] ?? [r.state, "muted"]; out.push(row(`reviewer-${r.name}`, r.state === "ASKED" ? "Asked" : "Reviewer", `${r.name}: ${words}`, t[color], r.url)); }
      out.push(row("checks", "Checks", c && (c.ok || c.bad || c.running) ? [c.bad && `${c.bad} failing`, c.running && `${c.running} running`, c.ok && `${c.ok} passed`].filter(Boolean).join(", ") : checks, t[cc], prPage(pr, "checks")));
      if (pr.threads) out.push(row("threads", "Threads", `${pr.threads.open} open${pr.waiting ? ` (${pr.waiting} you answered last)` : ""}, ${pr.threads.resolved} resolved`));
      if (pr.files) out.push(row("size", "Size", `${pr.files} files, +${pr.add} −${pr.del}`, t.foreground, prPage(pr, "files")));
    }
    return out.length ? out : [div().px(14).py(8).text_size(12).text_color(t.dim).child("Nothing to show yet")];
  }

  render() {
    const t = theme(), sel = current(), data = shared("canopy.remote"), jira = shared("canopy.jira"), pr = prOf(sel);
    const keys = [...new Set([...(sel?.tickets ?? []), ...(pr?.tickets ?? [])])], tickets = keys.map(k => [k, ticketOf(k)]).filter(([, k]) => k);
    const root = v_flex().id("canopy-status").size_full().min_h(0).overflow_hidden().rounded(10).border_2().border_color(frameColor(t)).text_color(t.foreground)
      .on_size_change((size, cx) => {
        this.width = zoomed(size).w;
        cx.notify();
      });
    if (!sel) return root.child(div().p(14).text_size(12).text_color(t.dim).child("Select a worktree above to see its ticket and pull request"));
    const rows = todo(pr, tickets, ticketUrl, prPage), tab = this.tab;
    const open = [...(pr?.unresolved ?? []).map(c => ({ ...c, from: "pr", where: placeOf(c) })), ...tickets.flatMap(([key, k]) => (k.needs ?? []).map(c => ({ ...c, from: "ticket", where: ticketName(key) })))].sort((a, b) => a.at < b.at ? 1 : -1);
    const looking = Boolean(jira?.asking) || shared("canopy.looking") === true;
    const error = data?.error ?? (keys.length ? jira?.error : null);
    const pick = (id, label, count, color) => press(h_flex().id(`updates-${id}`).flex_none().h(24).px(9).gap(6).items_center().rounded(6).text_size(12).bg(tab === id ? t.selected : t.background).text_color(tab === id ? t.foreground : t.dim).hover(s => s.bg(t.hover))
      .child(label).when(count > 0, el => el.child(h_flex().h(15).min_w(15).px(4).items_center().justify_center().rounded(8).bg(color).text_size(9.5).font_semibold().text_color(t.chrome).child(String(count)))), () => setShared("canopy.updates", id));
    const owner = ownerOf(sel);
    return root
      .when(Boolean(owner), el => el.child(h_flex().flex_none().h(26).px(14).gap(7).items_center().bg(REVIEW + "1F").text_size(12).text_color(REVIEW).child(icon(EYE, 12, REVIEW))
        .child(div().min_w(0).truncate().child(`${owner}'s work. You are reviewing it.`))))
      .child((this.narrow ? v_flex() : h_flex()).flex_none().p(8).pb(6).gap(8)
        .when(tracker() !== "none", el => el.child(keys.length ? this.ticket(keys, t) : this.empty("no-ticket", "file-text", `No ${trackerName() === "GitHub" ? "issue number" : "Jira ticket"} in the branch name`, "", null, t)))
        .child(pr ? this.pull(pr, t) : !data ? this.empty("no-pr", PR, "Loading…", "", null, t)
          : this.empty("no-pr", PR, "No open pull request", "Open one", sel.branch && !/^(main|master)$/.test(sel.branch) ? () => openPr(sel) : null, t)))
      .child(h_flex().flex_none().h(32).px(8).gap(2).items_center().border_b(1).border_color(t.input)
        .child(pick("details", "Details", 0, t.dim)).child(pick("todo", "To do", rows.length, rows.some(r => r.group === "reply") ? t.blocked : rows.some(r => r.group === "fix") ? t.working : t.accent)).child(pick("talk", "Unresolved comments", open.length, open.some(c => !c.mine && !c.theirs) ? t.blocked : t.dim))
        .child(div().flex_1())
        .child(press(h_flex().id("updates-refresh").flex_none().h(24).px(7).gap(5).items_center().rounded(6).text_size(11).text_color(error ? t.blocked : t.dim).hover(s => s.bg(t.hover)).tooltip(error ?? `Ask ${[hostName(sel.repo), tracker() === "jira" && "Jira"].filter(Boolean).join(" and ")} again`)
          .child(looking ? icon("spinner", 12, t.dim).spin(900) : icon(AGAIN, 12, error ? t.blocked : t.dim)).child(error ? "Couldn't refresh" : data?.at ? ago(data.at) : "…"), () => { if (!looking) setShared("canopy.refresh", Date.now()); })))
      .child(v_flex().id(`canopy-status-${tab}-${sel.path}`).flex_1().min_h(0).overflow_y_scrollbar().py(4)
        .children(tab === "talk" ? this.comments(open, pr, t) : tab === "details" ? this.details(tickets, pr, t) : this.todo(rows, pr, t)));
  }
}
