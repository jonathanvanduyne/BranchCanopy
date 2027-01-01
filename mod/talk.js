// The chat as messages: what you and Claude Code wrote, what it did in between, its questions with buttons, and a field to write in. Claude Code runs in its
// terminal as always, one click away. Where the messages and the questions come from: talks.js and talk.py.
import { div } from "gpui-kit";
import { ScrollHandle, TextView, TextareaState, h_flex, v_flex } from "gpui-base";
import { agents, checking, hc, spaces } from "herdr";
import { button, iconButton } from "./button.js";
import { chip } from "./chip.js";
import { INK, TINT } from "./colors.js";
import {
  agentName,
  agentOf,
  colorOf,
  current,
  icon,
  keepUnsent,
  moves,
  mono,
  openFile,
  openOn,
  openPast,
  openSkills,
  openUrl,
  prOf,
  press,
  testsOf,
  ticketOf,
  titleOf,
  tool,
  unsent,
  zoomed,
} from "./data.js";
import { area } from "./field.js";
import { kept } from "./kept.js";
import { looking } from "./notice.js";
import { legible } from "./palette.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT, circle } from "./sizes.js";
import {
  alwaysOf,
  answer,
  askIn,
  asksIn,
  besides,
  changesOf,
  grouped,
  listenSoon,
  opensMenu,
  plainly,
  sessionOf,
  showAs,
  suggestions,
  summed,
} from "./talks.js";
import { theme } from "./theme.js";
import { tick } from "./toggle.js";
import { many } from "./words.js";
import { sendTo } from "./work.js";

const WIDTH = 760 /* lines that are longer are hard to read */,
  SETTLE = 600 /* milliseconds that a question has to be there before a click answers it: a second click may have been meant for the one before */,
  SHOWN = 40; /* things that are drawn at once: "Earlier" adds as many */
const MARKS = { read: "file-text", edit: "square-pen", run: "terminal", search: "search", web: "mods/canopy/external.svg", helper: "layers", skill: "mods/canopy/skills.svg", other: "settings" }; // prettier-ignore
/** What it wants to do with each tool, in words. */
const WANTS = {
  Bash: "wants to run",
  Write: "wants to write",
  Edit: "wants to change",
  MultiEdit: "wants to change",
  WebFetch: "wants to open",
  Read: "wants to read",
  NotebookEdit: "wants to change",
};

/** "wants to run", or for a tool from elsewhere also whose it is. */
function wish(tool) {
  const [, server, name] = /^mcp__(.+?)__(.+)$/.exec(tool) ?? [];
  return WANTS[tool] ?? `wants to use ${plainly(name ?? tool).replaceAll("_", " ")}${server ? ` of ${plainly(server)}` : ""}`;
}

export class Talk {
  init(_props, cx) {
    this.open = new Set(); // what is unfolded
    this.items = [];
    this.sending = [];
    this.shown = SHOWN;
    this.picked = {}; // question -> [labels], for the one that is asked now
    this.at = ScrollHandle.new();
    this.words = TextareaState.new({ placeholder: "Write to Claude…" });
    this.words.set_auto_grow?.(1, 8);
    this.other = TextareaState.new({ placeholder: "Or say what you want instead…" });
    for (const [field, flag] of [
      [this.words, "writing"],
      [this.other, "saying"],
    ])
      for (const [event, on] of [
        ["focus", true],
        ["blur", false],
      ])
        field.on(event, (_e, cx) => {
          this[flag] = on;
          if (!on) this.left = Date.now(); // a field that makes way for a question loses the keyboard first
          cx.notify();
        });
    this.words.on("change", (_e, cx) => {
      this.typedOn = true;
      if (this.ended && this.lines() !== this.tall) this.toEnd(); // the field grows over the messages
      this.tall = this.lines();
      cx.notify();
    });
    this.words.on("submit", (e, cx) => {
      if (!e.shift) this.send(cx);
    });
    this.other.on("change", (_e, cx) => cx.notify());
    this.other.on("submit", (e, cx) => {
      if (!e.shift) this.typed(cx);
    });
    if (checking()) return;
    cx.timer.every(200, cx => this.look(cx));
    cx.timer.every(500, () => this.keep());
  }
  /** Keeps what you are writing for when you come back. Not at every key: the whole window hears of it. */
  keep() {
    if (!this.typedOn || !this.session) return;
    this.typedOn = false;
    keepUnsent(`talk ${this.session}`, this.words.value().trim() ? this.words.value() : null);
  }

  /** What is new since the last look: another chat, more messages, a question. */
  look(cx) {
    // What never shows up in the chat, such as a command, doesn't wait for ever.
    const idle = agents().find(a => a.address === this.terminal)?.status !== "working",
      late = this.sending.filter(m => idle && Date.now() - m.at > 8000);
    if (late.length) {
      this.sending = this.sending.filter(m => !late.includes(m));
      cx.notify();
    }
    const now = { stamp: null, ...kept.messages.get() },
      asked = askIn(now.terminal)?.id ?? null,
      session = sessionOf(now.terminal);
    if (now.terminal !== this.terminal || session !== this.session) {
      this.keep();
      this.terminal = now.terminal;
      this.session = session;
      this.read = false;
      this.shown = SHOWN;
      this.open.clear();
      this.items = [];
      this.stamp = null;
      this.sending = [];
      this.words.set_value((session && unsent(`talk ${session}`)) || "");
      this.typedOn = false;
      this.toEnd();
    }
    if (now.stamp && now.stamp !== this.stamp) this.fetch(cx);
    if (asked === this.asked) {
      if (this.down) cx.notify();
      else if (this.ended !== this.atEnd()) {
        this.ended = !this.ended;
        cx.notify();
      }
      return;
    }
    this.picked = {};
    this.other.set_value("");
    this.askedAt = Date.now();
    this.toEnd();
    const here = this.writing || this.saying || Date.now() - (this.left ?? 0) < 1500;
    if (here && !(asked && this.words.value().trim())) (asked ? this.other : this.words).focus();
    this.asked = asked;
    cx.notify();
  }
  /** Reads the messages, when there are others than those that show. */
  fetch(cx) {
    if (this.fetching) return;
    this.fetching = true;
    const { terminal, session } = this;
    cx.spawn(async cx => {
      try {
        const { stamp, items, more } = await tool("talk.py", ["said", terminal], 20000);
        if (session !== this.session) return;
        Object.assign(this, { stamp, items, more, read: true });
        this.sending = this.sending.filter(m => !items.some(i => i.k === "you" && i.text === m.text && !m.before.has(i.id)));
        if (this.ended) this.toEnd();
        cx.notify();
      } catch {
        /* the next look tries again */
      } finally {
        this.fetching = false;
      }
    });
  }
  /** Gives the question that shows its answer. A click that comes too fast was meant for the one before it. */
  reply(ask, what) {
    if (ask.id === this.asked && Date.now() - this.askedAt >= SETTLE) answer(ask, what);
  }
  /** Down to the newest, for a moment: a message gets its height only once it is drawn. */
  toEnd() {
    this.down = Date.now() + 700;
    this.ended = true;
  }
  /** Do you look at the end? Then new messages keep it in sight, else they don't take you away from what you read. */
  atEnd() {
    const at = this.at;
    return !at.content_size || at.offset().y + at.viewport_size().height >= at.content_size().height - 40;
  }

  send(cx, text = this.words.value().trim()) {
    const { terminal, session } = this;
    if (!text || !terminal) return;
    this.words.set_value("");
    this.typedOn = false;
    keepUnsent(`talk ${session}`, null);
    const message = { text, at: Date.now(), before: new Set(this.items.map(i => i.id)) };
    this.sending.push(message); // until it is in the chat
    if (opensMenu(text)) showAs(terminal, "terminal", false);
    listenSoon();
    this.toEnd();
    cx.notify();
    cx.spawn(async cx => {
      if (!(await sendTo(terminal, text))) {
        this.sending = this.sending.filter(m => m !== message);
        // It isn't lost, and it stays with the chat that it was for.
        if (session === this.session) this.words.set_value([text, this.words.value()].filter(Boolean).join("\n"));
        else keepUnsent(`talk ${session}`, text);
        cx.notify();
      }
    });
  }
  /** How many lines the field needs, up to eight: what wraps counts too. */
  lines() {
    const room = Math.max(20, (Math.min(WIDTH, (this.wide ?? 600) - 2 * SPACE.page) - 150) / 6.8);
    return Math.min(
      8,
      this.words
        .value()
        .split("\n")
        .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / room)), 0),
    );
  }
  /** What a click on a suggestion does: its words go into the field, so that you can change them first. */
  suggest(words) {
    const now = this.words.value();
    this.words.set_value(now.trim() ? `${now.trimEnd()}\n${words}` : words);
    this.words.focus();
  }
  stop() {
    if (this.terminal) hc(["interrupt", this.terminal]);
  }

  // --- the messages ---

  markdown(id, text, t) {
    return TextView.markdown(id, text)
      .raw_html(false)
      .selectable(true)
      .on_link_click((url, cx) => {
        const w = current(),
          file = /^(?!\w+:)([\w@./()[\]-]+?)(?::(\d+))?$/.exec(url);
        if (file && w && !file[1].startsWith("/") && !file[1].split("/").includes("..")) openFile(w.path, file[1], "file", Number(file[2]) || null);
        else openUrl(cx, url);
      })
      .text_size(TEXT.lead)
      .line_height("20px")
      .text_color(t.foreground);
  }
  you(item, t, waits = false) {
    const w = current(),
      color = w ? colorOf(w) : t.accent;
    return h_flex()
      .w_full()
      .justify_end()
      .child(
        v_flex()
          .max_w("80%")
          .px(SPACE.button)
          .py(SPACE.normal)
          .gap(SPACE.tight)
          .rounded(ROUND.dialog)
          .bg(color + TINT.soft)
          .border_1()
          .border_color(color + TINT.strong)
          .opacity(waits ? 0.6 : 1)
          .children(item.text ? [div().text_size(TEXT.lead).line_height("19px").text_color(t.foreground).whitespace_normal().child(item.text)] : [])
          .children(
            item.pictures
              ? [
                  div()
                    .text_size(TEXT.small)
                    .text_color(t.muted)
                    .child(item.pictures === 1 ? "With a picture" : `With ${item.pictures} pictures`),
                ]
              : [],
          ),
      );
  }
  /** One thing that it did. A click opens what is behind it: the changes of a file, or what a command printed. */
  deed(d, t) {
    const open = this.open.has(d.id),
      color = d.state === "failed" ? t.negative : t.dim,
      w = current();
    const act =
      d.kind === "edit" && d.file && w ? () => openFile(w.path, d.file, "diff") : d.kind === "read" && d.file && w ? () => openFile(w.path, d.file) : null;
    return v_flex()
      .w_full()
      .child(
        press(
          h_flex()
            .id(`talk-${d.id}`)
            .min_h(HEIGHT.small)
            .px(SPACE.close)
            .gap(SPACE.normal)
            .items_center()
            .rounded(ROUND.item)
            .hover(s => s.bg(t.hover))
            .tooltip(act ? (d.kind === "edit" ? "See what changed" : "Open the file") : d.out || d.command ? "See what it printed" : d.about),
          (_e, cx) => {
            if (act) return act();
            if (!this.open.delete(d.id)) this.open.add(d.id);
            cx.notify();
          },
        )
          .child(
            d.state === "running" && !this.asked
              ? icon("spinner", ICON.mini, t.accent).when(moves(), el => el.spin(900))
              : icon(MARKS[d.kind] ?? "settings", ICON.mini, color),
          )
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(TEXT.body)
              .text_color(d.state === "failed" ? t.negative : t.muted)
              .when(["read", "edit"].includes(d.kind), el => el.font_family(mono()).text_size(TEXT.small))
              .child(d.about || d.tool),
          )
          .children(
            d.add || d.del
              ? [
                  div().flex_none().text_size(TEXT.small).text_color(t.positive).child(`+${d.add}`),
                  div().flex_none().text_size(TEXT.small).text_color(t.negative).child(`−${d.del}`),
                ]
              : [],
          )
          .children(d.state === "failed" ? [chip("Didn't work", t.negative, t)] : []),
      )
      .children(
        open && (d.command || d.out)
          ? [
              v_flex()
                .id(`talk-out-${d.id}`)
                .ml(SPACE.page + SPACE.tight)
                .mb(SPACE.tight)
                .max_h(220)
                .overflow_y_scrollbar()
                .p(SPACE.normal)
                .gap(SPACE.close)
                .rounded(ROUND.item)
                .bg(t.chrome)
                .font_family(mono())
                .text_size(TEXT.small)
                .line_height("16px")
                .children(d.command ? [div().text_color(t.foreground).whitespace_normal().child(`$ ${d.command}`)] : [])
                .children(d.out ? [div().text_color(t.muted).whitespace_normal().child(d.out)] : []),
            ]
          : [],
      );
  }
  /** What it did between two messages: one line, that opens. What still runs, what failed and what changed a file shows without a click. */
  deeds(group, last, t) {
    const open = this.open.has(group.id),
      seen = open ? group.items : group.items.filter(d => d.kind === "edit" || d.state === "failed" || (last && d.state === "running")),
      rest = group.items.length - seen.length;
    return v_flex()
      .w_full()
      .gap(1)
      .children(
        rest || open
          ? [
              press(
                h_flex()
                  .id(group.id)
                  .h(HEIGHT.small)
                  .px(SPACE.close)
                  .gap(SPACE.close)
                  .items_center()
                  .rounded(ROUND.item)
                  .text_size(TEXT.body)
                  .text_color(t.dim)
                  .hover(s => s.bg(t.hover)),
                (_e, cx) => {
                  if (!this.open.delete(group.id)) this.open.add(group.id);
                  cx.notify();
                },
              )
                .child(icon(open ? "chevron-down" : "chevron-right", ICON.mini, t.dim))
                .child(summed(open ? group.items : group.items.filter(d => !seen.includes(d)))),
            ]
          : [],
      )
      .children(seen.map(d => this.deed(d, t)));
  }
  item(item, last, t) {
    if (item.k === "you") return this.you(item, t);
    if (item.k === "says")
      return div()
        .w_full()
        .child(this.markdown(`says-${item.id}`, item.text, t));
    if (item.k === "deeds") return this.deeds(item, last, t);
    if (item.k === "note")
      return h_flex()
        .w_full()
        .gap(SPACE.roomy)
        .items_center()
        .child(div().flex_1().h(1).bg(t.input))
        .child(div().flex_none().text_size(TEXT.small).text_color(t.dim).child(item.text))
        .child(div().flex_1().h(1).bg(t.input));
    if (item.k === "asked")
      return v_flex()
        .w_full()
        .gap(SPACE.hair)
        .children(
          item.pairs
            .filter(([, a]) => a)
            .map(([q, a]) =>
              h_flex()
                .px(SPACE.close)
                .gap(SPACE.normal)
                .items_start()
                .text_size(TEXT.body)
                .child(icon("check", ICON.small, t.positive))
                .child(div().min_w(0).text_color(t.dim).child(q))
                .child(div().flex_none().max_w("60%").font_medium().text_color(t.foreground).child(a)),
            ),
        );
    return this.plan(item.id, item.text, t).opacity(item.state === "running" ? 1 : 0.85);
  }
  plan(id, text, t) {
    return v_flex()
      .w_full()
      .rounded(ROUND.card)
      .border_1()
      .border_color(t.accent + TINT.line)
      .overflow_hidden()
      .child(
        h_flex()
          .h(HEIGHT.control)
          .px(SPACE.wide)
          .gap(SPACE.close)
          .items_center()
          .bg(t.accent + TINT.wash)
          .child(icon("layers", ICON.small, t.accent))
          .child(div().text_size(TEXT.body).font_semibold().text_color(t.foreground).child("The plan")),
      ) // prettier-ignore
      .child(
        div()
          .p(SPACE.wide)
          .child(this.markdown(`plan-${id}`, text, t)),
      );
  }

  // --- what it asks ---

  /** Its questions, each with its options. With one question that takes one answer, a click answers. */
  questions(ask, t) {
    const all = (ask.input.questions ?? []).filter(q => q?.question),
      quick = all.length === 1 && !all[0].multiSelect,
      own = this.other.value().trim(),
      ready = all.every(q => this.picked[q.question]?.length) || (all.length === 1 && own);
    const give = () =>
      this.reply(ask, {
        answers: Object.fromEntries(all.map(q => [q.question, [...(this.picked[q.question] ?? []), ...(q === all.at(-1) && own ? [own] : [])].join(", ")])),
      });
    const option = (q, o, i) => {
      const on = this.picked[q.question]?.includes(o.label);
      return press(
        h_flex()
          .id(`talk-option-${q.question}-${i}`)
          .flex_1()
          .min_w(170)
          .px(SPACE.wide)
          .py(SPACE.normal)
          .gap(SPACE.normal)
          .items_start()
          .rounded(ROUND.card)
          .border_1()
          .border_color(on ? t.accent : t.input)
          .bg(on ? t.accent + TINT.soft : t.raised)
          .hover(s => s.border_color(t.accent).bg(t.accent + TINT.wash)),
        (_e, cx) => {
          if (quick) return this.reply(ask, { answers: { [q.question]: o.label } });
          const now = this.picked[q.question] ?? [];
          this.picked[q.question] = !q.multiSelect ? [o.label] : on ? now.filter(l => l !== o.label) : [...now, o.label];
          cx.notify();
        },
      )
        .children(
          q.multiSelect
            ? [tick(on, t.accent, t)]
            : quick
              ? [
                  h_flex()
                    .flex_none()
                    .size(18)
                    .justify_center()
                    .rounded(ROUND.mark)
                    .bg(t.accent + TINT.soft)
                    .text_size(TEXT.small)
                    .font_semibold()
                    .text_color(legible(t.accent, t, t.accent + TINT.soft))
                    .child(String(i + 1)),
                ]
              : [],
        )
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(1)
            .child(div().text_size(TEXT.control).font_semibold().text_color(t.foreground).child(o.label))
            .children(o.description ? [div().text_size(TEXT.small).line_height("16px").text_color(t.muted).child(o.description)] : []),
        );
    };
    return v_flex()
      .w_full()
      .gap(SPACE.wide)
      .child(
        this.within(
          "talk-asked",
          all.map(q =>
            v_flex()
              .gap(SPACE.normal)
              .child(div().text_size(TEXT.lead).line_height("19px").font_semibold().text_color(t.foreground).child(q.question))
              .child(
                h_flex()
                  .flex_wrap()
                  .items_stretch()
                  .gap(SPACE.normal)
                  .children((q.options ?? []).filter(o => o?.label).map((o, i) => option(q, o, i))),
              ),
          ),
        ),
      )
      .child(
        h_flex()
          .gap(SPACE.normal)
          .items_center()
          .child(
            area("talk-other", this.other, this.saying, t)
              .flex_1()
              .h(HEIGHT.field + 4),
          )
          .child(button("talk-give", "Answer", "main", t, give, { on: Boolean(ready) })),
      );
  }
  /** What is asked may be longer than the island: then it scrolls, and the buttons below it stay. */
  within(id, inside) {
    return v_flex()
      .id(id)
      .w_full()
      .max_h(Math.max(120, (this.height ?? 600) - 130))
      .overflow_y_scrollbar()
      .gap(SPACE.wide)
      .children(inside);
  }
  /** Enter below a question: the number of an option, or an answer of your own. */
  typed() {
    const ask = askIn(this.terminal),
      own = this.other.value().trim(),
      all = ask?.input.questions ?? [];
    if (!own || all.length !== 1) return;
    const { question, options, multiSelect } = all[0],
      byNumber = !multiSelect && /^[1-9]$/.test(own) && options?.[own - 1]?.label;
    this.reply(ask, { answers: { [question]: byNumber || [...(this.picked[question] ?? []), own].join(", ") } });
  }
  /** A yes or a no, for a plan or for something that Claude Code may not do by itself. What you write goes along with a no. */
  permission(ask, t) {
    const planned = ask.tool === "ExitPlanMode",
      given = ask.input ?? {},
      always = !planned && alwaysOf(ask.suggestions),
      own = this.other.value().trim();
    const reply = more => () =>
      this.reply(ask, { ...more, ...(own ? { text: planned ? `The user wants to keep planning, and says: ${own}` : `The user said no: ${own}` } : {}) });
    return v_flex()
      .w_full()
      .gap(SPACE.wide)
      .child(
        planned
          ? this.within("talk-planned", [
              h_flex()
                .gap(SPACE.normal)
                .items_center()
                .child(icon("layers", ICON.normal, t.accent))
                .child(div().text_size(TEXT.lead).font_semibold().text_color(t.foreground).child(`${agentName()} has a plan`)),
              this.markdown(`plan-${ask.id}`, String(given.plan ?? ""), t),
              ...this.rest(ask, t),
            ])
          : this.within("talk-wanted", [
              div()
                .text_size(TEXT.lead)
                .font_semibold()
                .text_color(t.foreground)
                .child(`${ask.helper ? "A helper of Claude" : agentName()} ${wish(ask.tool)}`),
              ...this.wanted(ask, t),
              ...this.rest(ask, t),
              ...(ask.tool === "Bash" && given.description
                ? [
                    div()
                      .text_size(TEXT.body)
                      .text_color(t.muted)
                      .child(`Claude calls it: ${plainly(given.description)}`),
                  ]
                : []),
            ]),
      )
      .children(always ? [div().text_size(TEXT.small).line_height("16px").text_color(t.dim).child(`“${always[0]}” covers ${always[1]}`)] : [])
      .child(
        h_flex()
          .gap(SPACE.normal)
          .items_center()
          .child(
            button("talk-yes", planned ? "Go ahead" : "Allow", "main", t, reply({ yes: true }), {
              on: !own,
              tip: own ? "What you wrote goes with the other button" : undefined,
            }),
          )
          .children(always ? [button("talk-always", always[0], "quiet", t, reply({ yes: true, always: true }), { on: !own })] : [])
          .child(button("talk-no", planned ? "Keep planning" : "No", own ? "main" : "quiet", t, reply({ no: true })))
          .child(
            area("talk-other", this.other, this.saying, t)
              .flex_1()
              .min_w(120)
              .h(HEIGHT.field + 4),
          ),
      );
  }
  /** What it would do: the command, or the lines that change. You shouldn't have to say yes to something you can't see. */
  wanted(ask, t) {
    const given = ask.input ?? {},
      w = current(),
      said = { Bash: given.command, WebFetch: given.url }[ask.tool],
      file = given.file_path ?? given.notebook_path,
      own = WANTS[ask.tool]; // a tool that isn't known here shows with all that goes with it, see `rest`
    if (!own) return [];
    if (said !== undefined || !file) return [this.code("talk-what", [[" ", [plainly(said ?? "")]]], t)];
    const path = String(file).replaceAll("\\", "/"),
      lines = changesOf(given);
    return [
      div()
        .text_size(TEXT.body)
        .font_family(mono())
        .text_color(t.muted)
        .child(plainly(w && path.startsWith(`${w.path}/`) ? path.slice(w.path.length + 1) : path)),
      ...(lines.length ? [this.code("talk-what", lines.map(([sign, all]) => [sign, all.map(x => `${sign} ${plainly(x)}`)]), t)] : []), // prettier-ignore
    ];
  }
  /** Whatever else goes with it. Your yes counts for that too. */
  rest(ask, t) {
    return besides(ask).map(([name, value]) => {
      const risky = name === "dangerouslyDisableSandbox" && value === "true";
      return h_flex()
        .w_full()
        .gap(SPACE.normal)
        .items_start()
        .text_size(TEXT.body)
        .line_height("17px")
        .child(
          div()
            .flex_none()
            .text_color(risky ? t.negative : t.dim)
            .child(plainly(name)),
        )
        .child(
          div()
            .flex_1()
            .min_w(0)
            .whitespace_normal()
            .font_family(mono())
            .text_color(risky ? t.negative : t.foreground)
            .child(risky ? "true: it runs without the walls that Claude Code puts around a command" : plainly(value)),
        );
    });
  }
  /** Lines of code, those that go and come in their colors: [[sign, lines]]. All of them: the card scrolls. */
  code(id, parts, t) {
    return v_flex()
      .id(id)
      .flex_none()
      .py(SPACE.normal)
      .rounded(ROUND.item)
      .bg(t.chrome)
      .font_family(mono())
      .text_size(TEXT.body)
      .line_height("17px")
      .children(
        parts.map(([sign, lines]) => {
          const color = { "+": t.positive, "-": t.negative }[sign];
          return div()
            .w_full()
            .px(SPACE.roomy)
            .whitespace_normal()
            .text_color(color ?? t.foreground)
            .when(Boolean(color), el => el.bg(color + TINT.wash))
            .child(lines.join("\n"));
        }),
      );
  }
  asking(ask, t) {
    const more = asksIn(ask.terminal).length - 1;
    return v_flex()
      .flex_none()
      .w_full()
      .max_w(WIDTH)
      .p(SPACE.button)
      .rounded(ROUND.dialog)
      .border_2()
      .border_color(t.accent)
      .bg(t.popover)
      .shadow_lg()
      .child(ask.tool === "AskUserQuestion" ? this.questions(ask, t) : this.permission(ask, t))
      .children(
        more > 0
          ? [
              div()
                .pt(SPACE.normal)
                .text_size(TEXT.small)
                .text_color(t.dim)
                .child(`And ${many(more, "more question")} after this one`),
            ]
          : [],
      );
  }

  // --- the field to write in ---

  next(w, last, t) {
    const git = kept.git.get(),
      mine = git?.root === w.path ? git : null,
      pr = prOf(w),
      changed = mine?.files ?? [];
    return suggestions({
      last: last?.k === "says" ? last.text : "",
      changed: changed.length,
      tests: testsOf(w)?.state ?? null,
      comments: openOn(pr, [], t).count,
      ahead: mine?.own ?? 0,
      pull: Boolean(pr),
    });
  }
  /** An empty chat: what this branch is about, and good ways to begin. */
  begin(w, t) {
    const key = w.tickets?.[0],
      ticket = key && ticketOf(key),
      color = colorOf(w);
    return v_flex()
      .flex_1()
      .w_full()
      .max_w(WIDTH)
      .py(SPACE.page)
      .gap(SPACE.page)
      .justify_center()
      .child(
        h_flex()
          .gap(SPACE.wide)
          .items_center()
          .child(
            h_flex()
              .flex_none()
              .size(40)
              .justify_center()
              .rounded(ROUND.dialog)
              .bg(color + TINT.soft)
              .border_1()
              .border_color(color + TINT.line)
              .child(icon(agentOf().icon, 22, agentOf().color)),
          )
          .child(
            v_flex()
              .min_w(0)
              .gap(SPACE.hair)
              .child(
                div()
                  .truncate()
                  .text_size(TEXT.heading)
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(ticket?.summary ?? titleOf(w)),
              )
              .child(
                div()
                  .text_size(TEXT.body)
                  .text_color(t.muted)
                  .child(`${agentName()} knows ${key ? "the ticket and the branch" : "the branch"}. Where shall we begin?`),
              ),
          ),
      )
      .child(
        h_flex()
          .flex_wrap()
          .items_stretch()
          .gap(SPACE.normal)
          .children(
            this.next(w, null, t).map(([name, words], i) =>
              press(
                v_flex()
                  .id(`talk-begin-${i}`)
                  .flex_1()
                  .min_w(210)
                  .px(SPACE.wide)
                  .py(SPACE.roomy)
                  .gap(SPACE.hair)
                  .rounded(ROUND.card)
                  .border_1()
                  .border_color(t.input)
                  .bg(t.raised)
                  .hover(s => s.border_color(color).bg(color + TINT.wash)),
                () => this.suggest(words),
              )
                .child(div().text_size(TEXT.control).font_semibold().text_color(t.foreground).child(name))
                .child(div().text_size(TEXT.small).line_height("16px").text_color(t.muted).child(words)),
            ),
          ),
      );
  }
  suggested(w, last, t) {
    const list = this.next(w, last, t);
    return h_flex()
      .flex_none()
      .w_full()
      .max_w(WIDTH)
      .flex_wrap()
      .gap(SPACE.close)
      .children(
        list.map(([name, words], i) =>
          press(
            h_flex()
              .id(`talk-next-${i}`)
              .h(HEIGHT.small + 2)
              .px(SPACE.wide)
              .items_center()
              .rounded(circle(HEIGHT.small + 2))
              .border_1()
              .border_color(t.input)
              .text_size(TEXT.body)
              .text_color(t.muted)
              .hover(s => s.bg(t.hover).text_color(t.foreground).border_color(t.accent))
              .tooltip(words),
            () => this.suggest(words),
          ).child(name),
        ),
      );
  }
  composer(w, agent, t) {
    const works = agent?.status === "working",
      any = Boolean(this.words.value().trim()),
      lines = this.lines();
    return h_flex()
      .flex_none()
      .w_full()
      .max_w(WIDTH)
      .gap(SPACE.normal)
      .items_end()
      .p(SPACE.close)
      .rounded(ROUND.dialog)
      .bg(t.raised)
      .border_1()
      .border_color(this.writing ? t.accent : t.outline)
      .child(iconButton("talk-skills", "mods/canopy/skills.svg", `What ${agentName()} can run here`, t, () => openSkills(w), { size: 32 }))
      .child(iconButton("talk-past", "clock", "Undo a request, or open a past chat", t, () => openPast(w), { size: 32 }))
      .child(
        area("talk-words", this.words, false, t)
          .flex_1()
          .min_w(0)
          .border_color(INK.clear)
          .bg(INK.clear)
          .text_size(TEXT.lead)
          .h(lines * 20 + 18),
      )
      .children(works ? [iconButton("talk-stop", "square", "Stop it (nothing is undone)", t, () => this.stop(), { size: 32, color: t.negative })] : [])
      .child(
        any
          ? press(h_flex().id("talk-send").flex_none().size(32).items_center().justify_center().rounded(circle(32)).bg(t.solid).hover(s => s.opacity(0.85)).tooltip("Send (Enter). Shift + Enter starts a new line"), (_e, cx) => this.send(cx)).child(icon("mods/canopy/send.svg", ICON.normal, t.solid_foreground)) // prettier-ignore
          : h_flex().flex_none().size(32).items_center().justify_center().rounded(circle(32)).bg(t.input).child(icon("mods/canopy/send.svg", ICON.normal, t.dim)), // prettier-ignore
      );
  }

  render() {
    const t = theme(),
      w = current(),
      { items, more, read } = this,
      { terminal } = kept.messages.get() ?? {};
    if (!terminal || !w) return div().size_full();
    const space = spaces().find(s => s.active),
      agent = agents().find(a => a.tab === space?.tabs.find(x => x.active)?.id),
      ask = askIn(terminal),
      all = grouped(ask?.tool === "ExitPlanMode" ? items.filter(i => i.k !== "plan" || i.state !== "running") : items), // that one shows below, with buttons
      some = all.slice(-this.shown),
      works = agent?.status === "working" && !ask;
    const lost = agent?.status === "blocked" && !ask; // it asks something that only its terminal can show
    const wide = inside => div().w_full().max_w(WIDTH).child(inside);
    const earlier = (_e, cx) => {
      this.shown += SHOWN;
      cx.notify();
    };
    const rows = [
      ...(all.length > some.length
        ? [button("talk-earlier", "Earlier", "quiet", t, earlier, { size: "compact" })]
        : more && some.length
          ? [div().text_size(TEXT.small).text_color(t.dim).child("What came before is in the terminal")]
          : []),
      ...some.map((item, i) => wide(this.item(item, i === some.length - 1, t))),
      ...this.sending.map(m => wide(this.you(m, t, true))),
      ...(!read ? [looking("Reading the chat…", t)] : works ? [wide(looking(`${agentName()} is working…`, t, legible(INK.claude, t)))] : []),
      ...(read && !all.length && !this.sending.length && !ask ? [this.begin(w, t)] : []),
      div().h(1), // the end, to scroll to
    ];
    if (this.down) {
      if (Date.now() > this.down) this.down = 0;
      this.at.scroll_to_item?.(rows.length - 1);
    }
    return v_flex()
      .id("canopy-talk")
      .on_size_change((size, cx) => {
        const now = zoomed(size);
        this.height = now.h;
        this.wide = now.w;
        cx.notify();
      })
      .size_full()
      .bg(t.background)
      .child(
        div()
          .relative()
          .flex_1()
          .min_h(0)
          .w_full()
          .child(
            v_flex()
              .id("talk-messages")
              .size_full()
              .overflow_y_scrollbar()
              .track_scroll(this.at)
              .px(SPACE.page)
              .py(SPACE.button)
              .gap(SPACE.wide)
              .items_center()
              .children(rows),
          )
          .children(
            this.ended === false && !this.down
              ? [
                  press(
                    h_flex()
                      .id("talk-newest")
                      .absolute()
                      .bottom(SPACE.normal)
                      .right(SPACE.page)
                      .h(HEIGHT.compact)
                      .px(SPACE.roomy)
                      .gap(SPACE.close)
                      .items_center()
                      .rounded(circle(HEIGHT.compact))
                      .bg(t.popover)
                      .border_1()
                      .border_color(t.outline)
                      .shadow_md()
                      .text_size(TEXT.body)
                      .text_color(t.foreground)
                      .hover(s => s.border_color(t.accent)),
                    (_e, cx) => {
                      this.toEnd();
                      cx.notify();
                    },
                  )
                    .child(icon("chevron-down", ICON.mini, t.muted))
                    .child("Newest"),
                ]
              : [],
          ),
      )
      .child(
        v_flex()
          .flex_none()
          .w_full()
          .px(SPACE.page)
          .pb(SPACE.normal)
          .gap(SPACE.normal)
          .items_center()
          .children(
            ask
              ? [this.asking(ask, t)]
              : [
                  ...(lost
                    ? [
                        h_flex()
                          .w_full()
                          .max_w(WIDTH)
                          .px(SPACE.wide)
                          .py(SPACE.normal)
                          .gap(SPACE.normal)
                          .items_center()
                          .rounded(ROUND.card)
                          .bg(t.warning + TINT.soft)
                          .child(
                            div()
                              .flex_1()
                              .min_w(0)
                              .text_size(TEXT.body)
                              .text_color(t.foreground)
                              .child(`${agentName()} shows something that only its terminal can`),
                          )
                          .child(button("talk-terminal", "Show it", "quiet", t, () => showAs(terminal, "terminal"), { size: "compact" })),
                      ]
                    : works || !all.length || this.words.value().trim()
                      ? []
                      : [this.suggested(w, items.at(-1), t)]),
                  this.composer(w, agent, t),
                ],
          ),
      );
  }
}
