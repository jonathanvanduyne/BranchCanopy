// The island Checks: does it work? Types, lint, tests, the code host's checks and the app in one place, with what is broken at the top. What it says is in
// checks.js, what runs is in testing.py.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run } from "herdr";
import { button, iconButton, otherOptions } from "./button.js";
import { checksOpen, known } from "./checking.js";
import { NAMES, askAbout, gist, headOf, partsOf, readable, rowsOf } from "./checks.js";
import { dot } from "./chip.js";
import {
  agentName,
  agentOf,
  current,
  frameColor,
  hostName,
  icon,
  isHome,
  mono,
  openFile,
  openStack,
  openTests,
  openUrl,
  press,
  prs,
  readSettings,
  spaceOf,
  stackOf,
  tool,
  waitsForYou,
  whoseIs,
  worktrees,
  zoomed,
} from "./data.js";
import { grip } from "./grip.js";
import { kept } from "./kept.js";
import { isQuiet } from "./keys.js";
import { nothing, wrong } from "./notice.js";
import { legible } from "./palette.js";
import { tile } from "./row.js";
import { HEIGHT, ICON, ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { askStop, stackState, stackTab, startStack, stopOf } from "./stack.js";
import { againAll, ask, askAfter, saveChecks, suggest, testTool } from "./tests.js";
import { theme } from "./theme.js";
import { askAgent } from "./work.js";

const FLASK = "mods/canopy/flask.svg",
  LOGS = 3, // so many failed checks have their log read by themselves
  AGAIN = 60000; // when to look again at what may have changed, or didn't work
/** A tooltip has one line for each of the text, however long. */
const wrapped = text => text.replace(/(.{60,90}?)\s/g, "$1\n");
const words = (text, size, color) => div().min_w(0).truncate().text_size(size).text_color(color).child(text);

export class Checks {
  init(_props, cx) {
    this.width = 700;
    const had = kept.checked.get();
    this.found = new Map(Object.entries(had?.found ?? {})); // worktree -> { key, at, now, options } of what can be run there
    this.logs = { ...had?.logs }; // a failed check's page -> { text, error, busy, at }. `short`: only the lines that say why, from before the window loaded this again
    this.trouble = new Map(); // worktree -> what went wrong here, for the one it is about
    this.failed = new Map(); // worktree, branch and pull request -> { names: Map of the code host's checks that failed, stamp }, to show when one doesn't anymore
    this.asked = new Map(); // what was handed to the chat -> "busy" or "sent"
    let n = 0;
    cx?.timer?.every(500, cx => {
      const w = this.w;
      if (!w || !checksOpen()) return;
      this.look(w, cx);
      if (this.state?.r?.running || ++n % 2 === 0) cx.notify();
    });
  }
  get w() {
    const at = current();
    return at && !isHome(at) ? at : null;
  }

  /** What it was found out for: somebody may have changed the commands, have another branch there, or it turned out whose work it is. */
  keyOf = w => JSON.stringify([kept.config.get()?.tests ?? null, w.branch, waitsForYou(w)]);
  /** What is known about it that still holds. */
  have(w) {
    const have = this.found.get(w.path);
    return have?.key === this.keyOf(w) ? have : null;
  }
  /** Finds out what there is to check it with, now and then again, and reads why the code host's checks failed. Nothing of the project runs for that. */
  look(w, cx) {
    const { r, pr } = known(w),
      key = this.keyOf(w),
      have = this.found.get(w.path),
      failed = pr?.checks?.failed ?? [];
    if ((have?.key !== key || Date.now() - have.at > AGAIN) && !this.looking && Date.now() > (this.lookDue ?? 0)) {
      this.looking = true;
      cx.spawn(async cx => {
        try {
          this.found.set(w.path, { key, at: Date.now(), ...(await suggest(w)) });
          if (this.trouble.get(w.path)?.of === "look") this.trouble.delete(w.path);
        } catch (e) {
          this.fail(w, e, "look");
          this.lookDue = Date.now() + 10000;
        }
        this.looking = false;
        this.share();
        cx.notify();
      });
    }
    for (const c of failed.slice(0, LOGS)) {
      const log = this.logs[c.url];
      if (!c.url || (log && !log.short && !(log.error && Date.now() - log.at > AGAIN))) continue;
      this.logs[c.url] = log?.short ? { ...log, short: false } : { busy: true };
      cx.spawn(async cx => {
        try {
          this.logs[c.url] = await tool("checklog.py", ["show", w.path, c.url], 90000);
        } catch (e) {
          this.logs[c.url] = { error: String(e.message ?? e), at: Date.now() };
        }
        this.share();
        cx.notify();
      });
    }
    const result = `${w.path} ${r?.at} ${failed.map(c => c.url ?? c.name)}`;
    if (result !== this.askedAt) {
      this.askedAt = result; // another result: what was asked about the last one doesn't count
      for (const id of this.asked.keys()) if (this.asked.get(id) === "sent") this.asked.delete(id);
    }
  }
  /** For a copy of it, which doesn't look by itself, and for when the window loads its parts again. Of a log only what shows: this is written to a file. */
  share() {
    const there = new Set(worktrees().map(w => w.path)),
      fails = new Set(prs().flatMap(pr => (pr.checks?.failed ?? []).map(c => c.url)));
    for (const path of this.found.keys()) if (!there.has(path)) this.found.delete(path);
    for (const url of Object.keys(this.logs)) if (!fails.has(url)) delete this.logs[url];
    const logs = Object.entries(this.logs).filter(([, log]) => log.text);
    kept.checked.set({
      found: Object.fromEntries(this.found),
      logs: Object.fromEntries(logs.map(([url, log]) => [url, { text: gist(log.text), short: true }])),
    });
  }
  fail(w, e, of = null) {
    this.trouble.set(w.path, { words: String(e.message ?? e), of });
  }
  /** The code host's checks that failed before and don't anymore. They are told until you change something. */
  gone(w, pr) {
    const key = `${w.path}\n${w.branch}\n${pr?.number}`,
      failed = pr?.checks?.failed ?? [],
      was = this.failed.get(key),
      again = pr?.checks?.running > 0; // one that runs again isn't fixed yet
    if (failed.length) {
      this.failed.set(key, { names: new Map([...(was?.names ?? []), ...failed.map(c => [c.name, c])]), stamp: null });
      return again ? [] : [...(was?.names.values() ?? [])];
    }
    if (!was || again || pr?.ci !== "SUCCESS") return [];
    was.stamp ??= w.stamp ?? "";
    if (was.stamp !== (w.stamp ?? "")) {
      this.failed.delete(key);
      return [];
    }
    return [...was.names.values()];
  }

  /** Runs them. What was only found in the project's files is saved first: from now on it is what this project is checked with. */
  check(w, cx, { all = againAll(w), more = [] } = {}) {
    const have = this.have(w);
    if (this.busy || !have) return;
    this.trouble.delete(w.path);
    if (have.now.length && !more.length) return ask(w, all);
    this.busy = true;
    cx.spawn(async cx => {
      try {
        const fresh = { key: this.keyOf(w), at: Date.now(), ...(await suggest(w)) }, // they may have been saved somewhere else in the meantime
          shown = of => (of.now.length ? of.now : of.options),
          same = list => JSON.stringify(list.map(s => [s.folder, s.command])),
          list = [...shown(fresh), ...more];
        if (!this.have(w) || same(shown(fresh)) !== same(shown(have))) {
          this.found.set(w.path, fresh); // you pressed the button for what was there, and not for this
          throw new Error("What would run has just changed. Have a look, then press again");
        }
        if (list.length > fresh.now.length) await saveChecks(w, list);
        await readSettings();
        this.found.set(w.path, { ...fresh, key: this.keyOf(w), now: list }); // known already: what you see stays while it starts
        ask(w, all);
      } catch (e) {
        this.fail(w, e);
      }
      this.busy = false;
      cx.notify();
    });
  }
  /** Is there anything to check again by itself once the chat is done? In a teammate's worktree nothing runs by itself: it is their code. */
  follows(w) {
    return Boolean(this.have(w)?.now.length && known(w).r && !waitsForYou(w));
  }
  /** Hands some of the rows to the chat. Once it is done with them, they are checked again. */
  hand(w, rows, id, pr, cx) {
    const key = `${w.path} ${id}`;
    if (this.asked.get(key) || !rows.length) return;
    this.asked.set(key, "busy");
    const all = rows.length + (id === "all" ? (known(w).r?.more ?? 0) : 0);
    cx.spawn(async cx => {
      const sent = await askAgent(w, askAbout(rows, pr, this.found.get(w.path)?.now, { all, theirs: waitsForYou(w) }));
      if (sent) this.asked.set(key, "sent");
      else this.asked.delete(key);
      if (sent && this.follows(w) && rows.some(x => x.kind !== "note")) askAfter(w);
      cx.notify();
    });
  }
  open(w, x, cx) {
    if (x.file) openFile(w.path, x.file, "file", x.line);
    else if (x.url) openUrl(cx, x.url);
  }

  // --- drawing ---------------------------------------------------------------------------------

  /** A button that hands something to the AI tool, in its color. `key`: what `hand` remembers it by. */
  toAgent(id, key, text, t, fn, { size = "control", tip } = {}) {
    const state = this.asked.get(key);
    if (state === "sent")
      return h_flex()
        .flex_none()
        .gap(SPACE.tight)
        .items_center()
        .child(icon("check", ICON.mini, t.positive))
        .child(words("Sent", TEXT.small, legible(t.positive, t)));
    return button(id, text, "soft", t, fn, { size, color: agentOf().color, mark: size === "control" ? agentOf().icon : null, busy: state === "busy", tip });
  }
  head(w, h, rows, pr, t) {
    const color = legible(t[h.tone] ?? t.muted, t),
      slim = this.width < 520,
      broken = rows.filter(x => x.now === "broken"),
      running = this.state.r?.running;
    const mark =
      h.mark === "spinner"
        ? h_flex()
            .flex_none()
            .size(36)
            .items_center()
            .justify_center()
            .rounded(ROUND.card)
            .bg(t.raised)
            .child(icon("spinner", ICON.large, color).spin(900))
        : tile(h.mark === "flask" ? FLASK : h.mark, h.tone === "neutral" ? t.muted : t[h.tone], { size: 36 });
    const act = {
      fix: () =>
        this.toAgent(
          "checks-fix",
          `${w.path} all`,
          slim ? `Ask ${agentName()}` : broken.length === 1 ? `Ask ${agentName()} to fix it` : `Ask ${agentName()} to fix them`,
          t,
          (_e, cx) => this.hand(w, broken, "all", pr, cx),
          {
            tip: waitsForYou(w)
              ? null
              : `${agentName()} changes the code here, and posts or pushes nothing.${this.follows(w) ? " When it is done, all of it is checked again." : ""}`,
          },
        ),
      check: () => button("checks-run", this.state.r ? "Check again" : "Check now", "main", t, (_e, cx) => this.check(w, cx), { busy: this.busy }),
      everything: () => button("checks-all", "Check everything", "quiet", t, (_e, cx) => this.check(w, cx, { all: true })),
      "set-up": () => button("checks-set-up", "Add a command", "main", t, () => openTests(w, { show: "commands" })),
    }[h.act];
    return h_flex()
      .flex_none()
      .px(SPACE.page)
      .pt(SPACE.page)
      .pb(SPACE.wide)
      .gap(SPACE.wide)
      .items_center()
      .child(mark)
      .child(
        v_flex()
          .id("checks-title")
          .flex_1()
          .min_w(0)
          .gap(1)
          .child(words(h.title, TEXT.heading, t.foreground).font_semibold())
          .children(h.about ? [words(h.about, TEXT.body, t.muted)] : []),
      )
      .children(act ? [act()] : [])
      .children(
        running
          ? [iconButton("checks-stop", "x", "Stop", t, () => void testTool("stop", w.path), { size: HEIGHT.control, color: t.muted, over: t.hover })]
          : this.state.r && h.act !== "check"
            ? [
                iconButton("checks-again", "mods/canopy/refresh.svg", "Check again", t, (_e, cx) => this.check(w, cx), {
                  size: HEIGHT.control,
                  color: t.muted,
                  over: t.hover,
                }),
              ]
            : [],
      )
      .children(this.state.r?.state && !running ? [this.more(w, t)] : []);
  }
  /** What is seldom needed: the whole output, all of the project, other commands. */
  more(w, t) {
    return otherOptions(
      "checks-more",
      [
        { id: "checks-output", text: "Show the full output", fn: () => openTests(w, { show: "output" }) },
        againAll(w)
          ? { id: "checks-changed", text: "Check only your changes", fn: (_e, cx) => this.check(w, cx, { all: false }) }
          : { id: "checks-everything", text: "Check everything, not only your changes", fn: (_e, cx) => this.check(w, cx, { all: true }) },
        { id: "checks-commands", text: "Change the commands", fn: () => openTests(w, { show: "commands" }) },
      ],
      Boolean(this.menu),
      (open, cx) => {
        this.menu = open;
        cx.notify();
      },
      t,
      { dots: "More" },
    );
  }
  /** What was looked at, side by side. */
  parts(list, offers, w, t) {
    const all = [...list, ...(offers.length ? [{ id: "offer", name: offers.map(s => NAMES[s.kind]).join(" and "), says: "Add", bits: [["input", 1]] }] : [])];
    return h_flex()
      .flex_none()
      .px(SPACE.page)
      .pb(SPACE.wide)
      .gap(SPACE.wide)
      .children(
        all.map(({ id, name, says, bits }) => {
          const el = v_flex()
            .id(`checks-part-${id}`)
            .flex_1()
            .flex_basis(0)
            .min_w(0)
            .gap(SPACE.close)
            .child(
              h_flex()
                .gap(SPACE.hair)
                .children(bits.map(([tone, n]) => div().flex_basis(0).flex_grow(n).min_w(SPACE.close).h(4).rounded(circle(4)).bg(t[tone]))),
            )
            .child(
              (this.width < 520 ? v_flex() : h_flex().gap(SPACE.close))
                .text_size(TEXT.small)
                .child(words(name, TEXT.small, t.foreground).flex_none())
                .child(words(says, TEXT.small, legible(id === "offer" ? t.accent : t.dim, t))),
            );
          return id === "offer"
            ? press(el.tooltip(`Found in this project's files:\n${offers.map(s => s.command).join("\n")}\nClick to check with it from now on`), (_e, cx) =>
                this.check(w, cx, { more: offers }),
              )
            : el;
        }),
      );
  }
  row(x, i, w, pr, t) {
    const quiet = ["note", "fixed", "other"].includes(x.now),
      mark = {
        broken: () => icon("x", ICON.small, t.negative),
        checking: () => icon("spinner", ICON.small, t.accent).spin(900),
        waits: () => div().size(9).rounded(circle(9)).border_1().border_color(t.dim),
        fixed: () => icon("circle-check", ICON.small, t.positive),
        other: () => icon("x", ICON.small, t.dim),
        note: () => div().w(7).h(2).rounded(ROUND.hair).bg(t.dim),
      }[x.now](),
      [says, tone] = { checking: ["Checking again", t.accent], waits: ["Waits", t.muted], fixed: ["Fixed", t.positive] }[x.now] ?? [x.from, t.dim],
      place = x.file ? `${x.file.split("/").pop()}${x.line ? `:${x.line}` : ""}` : x.url ? "Open it" : (x.shows ?? null),
      can = x.now === "broken" || x.now === "other" || x.id === "alone",
      over = can && (this.over === x.id || this.asked.get(`${w.path} ${x.id}`));
    // As high as the words that it takes the place of, or the rows below would jump.
    const side = over
      ? h_flex().flex_none().h(HEIGHT.chip).items_center().child(this.toAgent(`checks-ask-${i}`,
          `${w.path} ${x.id}`, x.id === "alone" ? "Ask for one" : this.width < 520 ? "Ask" : `Ask ${agentName()}`, t, (_e, cx) => {
          cx.stop_propagation?.();
          this.hand(w, [x], x.id, pr, cx);
        }, { size: "inset" })) // prettier-ignore
      : says
        ? words(says, TEXT.small, legible(tone, t)).flex_none().line_height(`${HEIGHT.chip}px`)
        : null;
    const el = h_flex()
      .id(`checks-row-${i}`)
      .flex_none()
      .px(SPACE.roomy)
      .py(SPACE.normal)
      .gap(SPACE.roomy)
      .items_start()
      .rounded(ROUND.control)
      .hover(s => s.bg(t.hover))
      .on_hover((over, cx) => {
        this.over = over ? x.id : this.over === x.id ? null : this.over;
        cx.notify();
      })
      .child(h_flex().flex_none().w(ICON.small).h(HEIGHT.chip).items_center().justify_center().child(mark))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(3)
          .child(
            h_flex()
              .min_h(HEIGHT.chip)
              .gap(SPACE.normal)
              .items_start()
              .child(
                // The end of a type error is often what matters, so there is room for two lines.
                quiet
                  ? words(x.title, TEXT.control, t.muted).flex_1().line_height(`${HEIGHT.chip}px`)
                  : div()
                      .flex_1()
                      .min_w(0)
                      .max_h(2 * HEIGHT.chip)
                      .overflow_hidden()
                      .text_size(TEXT.control)
                      .line_height(`${HEIGHT.chip}px`)
                      .font_medium()
                      .text_color(t.foreground)
                      .child(x.title),
              )
              .children(side ? [side] : [])
              .children(
                place
                  ? [
                      words(place, TEXT.small, quiet && !x.shows ? legible(t.dim, t) : legible(t.accent, t))
                        .flex_none()
                        .line_height(`${HEIGHT.chip}px`),
                    ]
                  : [],
              ),
          )
          .children(
            x.why && !quiet
              ? [
                  div()
                    .max_h(48)
                    .overflow_hidden()
                    .font_family(mono())
                    .text_size(TEXT.note)
                    .line_height("16px")
                    .text_color(x.now === "broken" ? t.muted : legible(t.dim, t))
                    .child(x.why),
                ]
              : [],
          )
          .children(
            x.hint && !quiet
              ? [
                  h_flex()
                    .gap(SPACE.close)
                    .items_center()
                    .child(icon("mods/canopy/alert.svg", ICON.mini, legible(t.warning, t)))
                    .child(words(x.hint, TEXT.small, legible(t.warning, t))),
                ]
              : [],
          ),
      );
    const tip = [x.title.length > 60 && wrapped(x.title), x.rule, x.file && `${x.file}${x.line ? `:${x.line}` : ""}`, x.files?.join("\n")]
      .filter(Boolean)
      .join("\n");
    if (x.shows) return press(el, () => (this.others = x.shows === "Show" ? w.path : null));
    const told = tip ? el.tooltip(tip) : el;
    return x.file || x.url ? press(told, (_e, cx) => this.open(w, x, cx)) : told;
  }
  /** Before anything ran: what would. */
  plan(w, have, t) {
    const list = have.now.length ? have.now : have.options,
      host = this.state.pr?.checks && !this.state.pr.checks.failed?.length, // else it is in the list above already
      says = [
        have.now.length ? "This is how you check this project." : "Found in this project's files.",
        host && `${hostName(w.repo)} checks it when you push.`,
      ];
    return v_flex()
      .flex_none()
      .px(SPACE.roomy)
      .gap(SPACE.close)
      .child(
        h_flex()
          .gap(SPACE.normal)
          .items_center()
          .child(words(says.filter(Boolean).join(" "), TEXT.small, legible(t.muted, t)).flex_1())
          .child(button("checks-change", "Change", "quiet", t, () => openTests(w, { show: "commands" }), { size: "inset" })),
      )
      .children(
        list.map(s =>
          h_flex()
            .gap(SPACE.wide)
            .items_center()
            .child(div().flex_none().w(40).text_size(TEXT.body).text_color(t.foreground).child(NAMES[s.kind]))
            .child(
              h_flex()
                .id(`checks-command-${s.folder}-${s.kind}`)
                .flex_1()
                .min_w(0)
                .h(HEIGHT.small)
                .px(SPACE.normal)
                .items_center()
                .rounded(ROUND.item)
                .bg(t.raised)
                .tooltip(s.command)
                .child(words(s.folder ? `${s.folder}: ${readable(s.command)}` : readable(s.command), TEXT.small, t.muted).font_family(mono())),
            ),
        ),
      );
  }
  /** The app: does it run, and what starts, shows and stops it. */
  app(w, t) {
    const s = stackOf(w);
    if (!s) return null;
    const tab = stackTab(w),
      stopped = stopOf(w)?.error,
      [state, tone] = stackState(s, tab);
    const act = (id, text, fn, more) => button(`checks-app-${id}`, text, "quiet", t, fn, { size: "inset", ...more }),
      log = tab ? [act("log", "Log", () => run("tab.select", { id: tab.id }), { tip: "Its terminal, in the chat" })] : [],
      begin = act("start", "Start", (_e, cx) => this.start(w, cx), { busy: this.starting, on: Boolean(spaceOf(w)) });
    const says = !s.set
      ? "Your app isn't set up yet"
      : s.running
        ? `Your app runs${s.url ? ` on ${s.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}` : ""}`
        : s.stopping
          ? "Your app is stopping"
          : s.alive
            ? "Your app is starting"
            : tab
              ? "Your app ended by itself"
              : s.taken
                ? state
                : "Your app isn't running";
    const buttons = !s.set
      ? [act("set-up", "Set it up", () => openStack(w))]
      : s.running
        ? [
            ...(s.url ? [act("open", "Open", (_e, cx) => openUrl(cx, s.url), { after: "mods/canopy/external.svg" })] : []),
            ...log,
            act("stop", "Stop", () => askStop(w), { on: !s.stopping }),
          ]
        : s.stopping || s.alive
          ? log
          : [...log, begin];
    return v_flex()
      .flex_none()
      .border_t(1)
      .border_color(t.input)
      .children(stopped ? [div().px(SPACE.page).pt(SPACE.normal).child(wrong(stopped, t))] : [])
      .child(
        h_flex()
          .h(44)
          .px(SPACE.page)
          .gap(SPACE.normal)
          .items_center()
          .child(
            h_flex()
              .flex_none()
              .w(ICON.small)
              .justify_center()
              .child(dot(tone === "neutral" ? t.dim : t[tone], 8)),
          )
          .child(words(says, TEXT.body, t.foreground).flex_1())
          .children(buttons)
          .children(
            s.set
              ? [
                  iconButton("checks-app-more", "mods/canopy/more.svg", "More about your app: sign in, fresh data, its commands", t, () => openStack(w), {
                    size: HEIGHT.small,
                    color: t.muted,
                    over: t.hover,
                  }),
                ]
              : [],
          ),
      );
  }
  start(w, cx) {
    if (this.starting) return;
    this.starting = true;
    this.trouble.delete(w.path);
    cx.spawn(async cx => {
      try {
        await startStack(w, cx, false);
      } catch (e) {
        this.fail(w, e);
      }
      this.starting = false;
      cx.notify();
    });
  }

  render() {
    const t = theme();
    if (!checksOpen() && !isQuiet()) return div(); // put away: nothing has to be worked out
    const w = this.w,
      root = v_flex()
        .id("canopy-checks")
        .relative()
        .size_full()
        .overflow_hidden()
        .rounded(ROUND.card)
        .border_2()
        .border_color(frameColor(t))
        .bg(t.background)
        .on_size_change((size, cx) => {
          this.width = zoomed(size).w;
          cx.notify();
        });
    if (!w)
      return root
        .child(
          v_flex()
            .flex_1()
            .gap(SPACE.wide)
            .items_center()
            .justify_center()
            .child(icon(FLASK, ICON.large, t.dim))
            .child(nothing("Open a worktree to see if it works", t)),
        )
        .child(grip(this, "checks", t));
    const now = known(w),
      have = this.have(w),
      commands = have && (have.now.length || have.options.length),
      rows = rowsOf({ ...now, logs: this.logs, gone: this.gone(w, now.pr), others: this.others === w.path }),
      waits = rows.some(x => x.now === "waits");
    this.state = now;
    const ran = Boolean(now.r?.state || now.r?.running),
      h = headOf({
        rows,
        r: now.r,
        pr: now.pr,
        commands,
        fixing: now.fixing && { name: agentName(), asks: now.fixing === "asks" },
        host: hostName(w.repo),
        owner: whoseIs(w),
      }),
      kinds = (have?.now ?? []).map(s => s.kind),
      offers = ran && !now.r.running && have?.now.length ? have.options.filter(s => ["types", "lint"].includes(s.kind) && !kinds.includes(s.kind)) : [];
    const foot = this.app(w, t),
      error = this.trouble.get(w.path)?.words;
    return root
      .child(this.head(w, h, rows, now.pr, t))
      .children(ran || rows.length ? [this.parts(partsOf({ ...now, kinds, waits }), offers, w, t)] : [])
      .children(error ? [div().flex_none().px(SPACE.page).pb(SPACE.normal).child(wrong(error, t))] : [])
      .child(
        v_flex()
          .id("checks-rows")
          .flex_1()
          .min_h(0)
          .overflow_y_scroll()
          .px(SPACE.close)
          .pb(SPACE.normal)
          .children(rows.map((x, i) => this.row(x, i, w, now.pr, t)))
          .children(!ran && have && commands ? [this.plan(w, have, t).pt(rows.length ? SPACE.normal : 0)] : []),
      )
      .children(foot ? [foot] : [])
      .child(grip(this, "checks", t));
  }
}
