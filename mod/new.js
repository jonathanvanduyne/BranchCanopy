// The dialog behind "+ New Worktree": paste a ticket, get a branch named after it, its worktree, and the AI tool reading the ticket.
// With a `branch` prop it checks that one out instead (a pull request without a worktree).
import { div } from "gpui-kit";
import { InputState, TextareaState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props } from "herdr";
import { button, closeX } from "./button.js";
import { Based } from "./based.js";
import {
  agentName,
  argv,
  argvWith,
  busy,
  goTo,
  icon,
  job,
  keepUnsent,
  nameOf,
  prefers,
  press,
  prs,
  reviews,
  startJob,
  ticketName,
  ticketUrl,
  ticketWord,
  tracker,
  unsent,
  worktrees,
} from "./data.js";
import { area, field, labeled } from "./field.js";
import { ask, cancelX, progress } from "./jobs.js";
import { atRest } from "./keys.js";
import { kept } from "./kept.js";
import { Mine } from "./assigned.js";
import { wrong } from "./notice.js";
import { ROUND, SPACE, TEXT } from "./sizes.js";
import { steps } from "./steps.js";
import { theme } from "./theme.js";

/** What the chat starts with: the ticket, whatever else was pasted, and to plan before it changes anything. */
export function firstPrompt(key, title, pasted) {
  const issue = key?.includes("#"),
    item = tracker() === "azure",
    n = key && ticketName(key);
  const extra = pasted
    .replace(/https?:\/\/\S+/g, " ")
    .replace(n ?? "\0", " ")
    .trim();
  const how = item
    ? ` with the Azure CLI (az boards work-item show --id ${n?.slice(1)}; if you can't open it, ask me to paste them)`
    : issue
      ? " with gh"
      : agentName() === "Claude"
        ? ""
        : " (if you can't open Jira, ask me to paste them)";
  return [
    key ? `${ticketWord()} ${n}${title ? `: ${title}` : ""}\n${ticketUrl(key)}` : `Task: ${title}`,
    extra && extra !== title ? `What I pasted with it:\n${extra}` : null,
    `${key ? `Read the ${item ? "work item" : issue ? "issue" : "ticket"} and its comments${how}, then the code it touches.` : "Read the code this touches."} Propose a plan, and wait for my go-ahead before you change anything.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const PASTE = {
  jira: "Paste a Jira link, a key like ABC-123, or the ticket's text",
  github: "Paste an issue's link, a number like #123, or what you want to do",
  azure: "Paste a work item's link, a number like #123, or what you want to do",
  none: "What do you want to do? The first line names the branch",
};

export class New {
  init(_props, cx) {
    this.branch = props()?.branch ?? null;
    this.repo = props()?.repo;
    this.based = this.branch ? null : new Based();
    this.mine = this.branch || tracker() === "none" ? null : new Mine(); // your open tickets
    this.found = null;
    this.look = 0;
    this.error = null;
    this.made = null;
    this.handle = cx.focus_handle();
    this.paste = TextareaState.new({ placeholder: PASTE[tracker()], rows: 4 });
    this.name = InputState.new({ placeholder: "Branch name", value: this.branch ?? "" });
    for (const [field, flag] of [
      [this.paste, "pasting"],
      [this.name, "naming"],
    ]) {
      field.on("focus", (_e, cx) => {
        this[flag] = true;
        cx.notify();
      });
      field.on("blur", (_e, cx) => {
        this[flag] = false;
        cx.notify();
      });
    }
    this.paste.on("change", (_e, cx) => {
      if (!this.tabbed()) this.read(cx);
    });
    this.paste.on("submit", (e, cx) => {
      if (e.secondary) this.create(cx);
    }); // Enter alone starts a new line
    this.name.on("change", (_e, cx) => {
      if (this.name.value() !== this.given) {
        this.edited = Boolean(this.name.value());
        this.error = null; // it may have been about the name
      }
      this.made = null;
      cx.notify();
    });
    this.name.on("submit", (_e, cx) => this.create(cx));
    if (checking()) return;
    this.handle.focus();
    cx.timer.every(150, cx => this.follow(cx));
    if (!this.branch) {
      cx.timer.after(100, () => this.paste.focus());
      const words = unsent("new");
      if (words) {
        this.fill(words);
        this.read(cx);
      }
      cx.timer.every(500, () => this.keep()); // Herdr can close it too
    }
    this.based?.load(this.repo, cx);
    this.mine?.load(this.repo, cx);
  }
  /** Puts a text there. It is known from then on, so that a Tab after it is seen as one: see `tabbed`. */
  fill(text) {
    this.typed = text;
    this.paste.set_value(text);
  }
  /** Was that the Tab key? A text of several lines would keep it, and nobody could go on to the branch's name without a mouse. */
  tabbed() {
    const before = this.typed ?? "",
      now = this.paste.value();
    this.typed = now;
    let at = 0;
    while (at < before.length && before[at] === now[at]) at++;
    const more = now.slice(at, at + now.length - before.length);
    if (!/^(\t| {2,})$/.test(more) || now.slice(at + more.length) !== before.slice(at)) return false;
    this.fill(before);
    this.name.focus();
    return true;
  }
  /** Fills in one of your tickets, as if you had pasted its link. Its title is known, so it isn't looked up again. */
  pick(ticket, cx) {
    this.picked = { text: ticketUrl(ticket.key), found: ticket };
    this.edited = false;
    this.fill(this.picked.text);
    this.read(cx);
  }

  /** What the button is going to do, or what it still needs. */
  get promise() {
    if (!this.name.value().trim()) {
      if (this.paste.value().trim() && !this.reading) return "Give the branch a name to go on.";
      return this.mine
        ? "Pick a ticket or say what you want to do. The branch gets its name from it."
        : "Say what you want to do to begin. The first line names the branch.";
    }
    if (this.there)
      return `You are working on this already, in ${nameOf(this.there)}. Go there, or give the branch another name to start a second one beside it.`;
    const { chosen } = this.based;
    return `You get a branch and a folder of its own${prefers("push_new") ? ", and the branch is pushed" : ". The branch stays on this computer until you publish it"}${chosen ? `. Its pull request goes to ${chosen}` : ""}. Then ${agentName()} reads ${tracker() === "none" ? "the code" : this.found && !this.found.key ? "what you wrote" : "the ticket"} and proposes a plan. No code changes before you agree.`;
  }

  /** Remembers what you typed, for when you come back. Once it is being made that is up to the job: it forgets it when that worked. */
  keep() {
    if (!this.branch && !this.done && !this.job && !this.made) keepUnsent("new", this.paste.value().trim());
  }

  /** Looks the pasted ticket up, and names the branch after it unless you already did. */
  read(cx) {
    const id = ++this.look,
      text = this.paste.value().trim();
    this.wanted = false;
    this.error = null;
    this.made = null;
    if (!text) {
      this.found = null;
      this.reading = false;
      cx.notify();
      return;
    }
    if (this.picked?.text === text) {
      this.reading = false;
      this.take(this.picked.found);
      cx.notify();
      return;
    }
    this.reading = true;
    cx.notify();
    cx.spawn(async cx => {
      await cx.sleep(400);
      if (id !== this.look) return;
      try {
        const found = await ask("ticket", text, this.repo);
        if (id !== this.look) return;
        this.take(found);
      } catch (e) {
        if (id === this.look) {
          this.take({ branch: "" }); // or Create would make the one from before
          this.found = null;
          this.error = String(e.message ?? e);
        }
      } finally {
        if (id === this.look) {
          this.reading = false;
          if (this.wanted && !this.error && !this.there) this.create(cx); // you pressed it already
          this.wanted = false;
        }
        cx.notify();
      }
    });
  }

  take(found) {
    this.found = found;
    if (this.edited && found.branch) return;
    this.edited = false;
    this.given = this.missing ? "" : found.branch;
    this.name.set_value(this.given);
  }
  /** Is there no such ticket? Another reason why its title can't be read, like no connection, doesn't stop you. */
  get missing() {
    return Boolean(this.found?.key && !this.found.title && /^There is no/.test(this.found.error ?? ""));
  }
  /** The worktree that has this ticket or this branch already, or null. With a name of your own you can still make a second one. */
  get there() {
    const name = this.name.value().trim(),
      key = this.found?.key;
    return this.branch
      ? null
      : (worktrees().find(w => w.repo === this.repo && (w.branch === name || (key && !this.edited && w.tickets?.includes(key)))) ?? null);
  }

  /** The pull request this is for, and whether it is a teammate's. */
  get pr() {
    return this.branch ? ([...prs(), ...reviews()].find(p => p.repo === this.repo && p.branch === this.branch) ?? null) : null;
  }
  get theirs() {
    return Boolean(this.pr?.author && this.pr.mine !== true);
  }
  get ready() {
    return Boolean(this.repo && !busy() && (this.reading ? this.paste.value().trim() : this.name.value().trim()));
  }

  prompt() {
    const pasted = this.paste.value().trim();
    return pasted ? argvWith(firstPrompt(this.found?.key, this.found?.title ?? "", pasted)) : argv();
  }

  create(cx) {
    if (!this.ready) return;
    if (this.reading) {
      this.wanted = true; // it goes on by itself once the text is read
      return cx.notify();
    }
    if (this.there) {
      const { there } = this;
      this.close();
      goTo(there);
      return;
    }
    const branch = this.name.value().trim();
    this.error = null;
    this.job = startJob({
      kind: "create",
      existing: Boolean(this.branch),
      local: !prefers("push_new"),
      base: this.based?.chosen ?? null,
      words: this.found?.title && !this.found.key ? this.paste.value().trim() || null : null, // a link alone says nothing
      plain: this.theirs,
      repo: this.repo,
      branch,
      name: branch,
      argv: this.prompt(),
    });
    cx.notify();
  }

  /** The worktree is there, only the push failed. */
  open(cx) {
    this.error = null;
    this.job = startJob({ kind: "open", path: this.made, name: this.name.value().trim(), argv: this.prompt() });
    cx.notify();
  }

  /** The job is this dialog's until it's over: then the dialog goes too, or says what went wrong. */
  follow(cx) {
    if (!this.job) return;
    const now = job();
    if (now?.id !== this.job) {
      this.job = null;
      this.done = true;
      this.close();
    } else if (now.state === "cancelled") {
      this.job = null; // everything is as it was before, with what you typed still here
      (this.branch ? this.handle : this.paste).focus();
      cx.notify();
    } else if (now.state === "failed") {
      this.job = null;
      this.error = now.error;
      this.made = now.made ?? null;
      cx.notify();
    }
  }
  close() {
    this.keep();
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme(),
      working = busy(),
      repos = kept.local.get()?.repos ?? [],
      { pr, theirs } = this,
      f = this.found;
    return v_flex()
      .id("canopy-new")
      .track_focus(this.handle)
      .size_full()
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(TEXT.lead)
      .text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (busy()) cx.stop_propagation();
        else if (e.key === "escape") this.close();
        else if (e.key === "enter" && this.branch && atRest(this.handle)) this.create(cx);
      })
      .child(
        h_flex()
          .flex_none()
          .gap(8)
          .items_center()
          .child(icon("git-branch", 16, t.accent))
          .child(
            div()
              .flex_1()
              .text_size(TEXT.title)
              .font_semibold()
              .child(
                this.branch ? (theirs ? `Review ${pr.author}'s pull request` : "Check out a pull request") : working ? "Planting your branch" : "New worktree",
              ),
          )
          .children(
            repos.length > 1 && !this.branch && !working
              ? repos.map(r =>
                  press(
                    div()
                      .id(`repo-${r.path}`)
                      .flex_none()
                      .px(8)
                      .py(3)
                      .rounded(ROUND.item)
                      .text_size(TEXT.small)
                      .bg(this.repo === r.path ? t.selected : t.popover)
                      .text_color(this.repo === r.path ? t.foreground : t.dim)
                      .child(r.name),
                    (_e, cx) => {
                      this.repo = r.path;
                      this.based?.load(this.repo, cx);
                      this.picked = null;
                      this.mine?.load(this.repo, cx);
                      this.read(cx);
                    },
                  ),
                )
              : [
                  div()
                    .flex_none()
                    .text_size(TEXT.small)
                    .text_color(t.dim)
                    .child((this.repo ?? "").split("/").pop()),
                ],
          )
          .children([working ? cancelX(24, t) : closeX("new-close", 24, "Close", t, () => this.close())].filter(Boolean)),
      )
      .when(working, el => el.child(progress(t)))
      .when(!this.branch && !working, el =>
        el
          .when(Boolean(this.mine), el =>
            el.child(
              this.mine.view(
                {
                  picked: this.found?.key,
                  pick: (k, cx) => this.pick(k, cx),
                  again: (insist, cx) => this.mine.load(this.repo, cx, insist),
                },
                t,
              ),
            ),
          )
          .child(
            labeled(
              this.mine ? `Or paste a ${ticketWord()}, or say what you want to do` : ticketWord(),
              area("new-paste", this.paste, this.pasting, t).h(this.mine ? 56 : 104),
              t,
            ),
          )
          .child(
            h_flex()
              .flex_none()
              .h(20)
              .gap(7)
              .items_center()
              .text_size(TEXT.body)
              .text_color(t.dim)
              .when(this.reading, el =>
                el.child(icon("spinner", 13, t.accent).spin(900)).child(/https?:|\d/.test(this.paste.value()) ? "Reading the ticket…" : "Naming the branch…"),
              )
              .when(!this.reading && Boolean(f), el =>
                el
                  .child(icon(f.title ? "circle-check" : "clock", 13, f.title ? t.positive : t.warning))
                  .when(Boolean(f.key), el => el.child(div().flex_none().font_semibold().text_color(t.accent).child(ticketName(f.key))))
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .truncate()
                      .text_color(t.foreground)
                      .child(
                        f.title || (this.missing ? `${f.error}.` : `Couldn't read its title. Name the branch yourself, ${agentName()} can still open it.`),
                      ),
                  ),
              ),
          )
          .child(
            h_flex()
              .flex_none()
              .gap(SPACE.roomy)
              .child(
                labeled("Branch", field("new-name", this.name, this.naming, t), t)
                  .flex_1()
                  .min_w(0),
              )
              .child(labeled("Starts from", this.based.view(t), t).w(190)),
          )
          .when(!this.error, el => el.child(div().flex_none().text_size(TEXT.body).line_height("18px").text_color(t.muted).child(this.promise))),
      )
      .when(Boolean(this.branch) && !working, el =>
        el
          .child(
            div()
              .text_color(t.foreground)
              .child(pr ? `#${pr.number}  ${pr.title}` : this.branch),
          )
          .child(
            div()
              .text_size(TEXT.body)
              .text_color(t.dim)
              .child(
                theirs
                  ? `Checks out ${this.branch} in its own worktree, outlined in silver, and opens a terminal there. ${agentName()} starts when you say so, since the branch isn't yours.`
                  : `Checks out ${this.branch} in its own worktree and opens ${agentName()} there.`,
              ),
          )
          .child(div().h(2))
          .child(steps({ kind: "create", existing: true, plain: theirs }, t)),
      )
      .when(Boolean(this.error) && !working, el => el.child(wrong(this.error ?? "", t)))
      .child(div().flex_1())
      .when(!working, el =>
        el.child(
          h_flex()
            .flex_none()
            .gap(8)
            .justify_end()
            .child(
              this.made
                ? button("new-open", "Open without pushing", "quiet", t, (_e, cx) => this.open(cx))
                : button("new-cancel", "Cancel", "quiet", t, () => this.close()),
            )
            .child(
              button(
                "new-create",
                this.made ? "Push again" : this.there ? "Go there" : this.branch || !prefers("push_new") ? "Create worktree" : "Create and push branch",
                "main",
                t,
                (_e, cx) => this.create(cx),
                { on: this.ready, busy: Boolean(this.wanted), tip: "Cmd or Ctrl + Enter" },
              ),
            ),
        ),
      );
  }
}
