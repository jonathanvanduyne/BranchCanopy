// The setup dialog: repositories, AI tool, code host and tickets, each with its own sign-in. The sign-ins run in a terminal window (setup.py),
// so nothing secret passes through here; this only shows what is done.
import { div } from "gpui-kit";
import { InputState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, notify, pickFiles, pickFolder, props, readTextFile } from "herdr";
import { button, closeX, iconButton, option, tab } from "./button.js";
import { INK, TINT } from "./colors.js";
import {
  AGENTS,
  CONFIG,
  HERE,
  HOSTS,
  argv,
  icon,
  keepFonts,
  keepTheme,
  lookAgain,
  mono,
  prefers,
  press,
  programName,
  setupColor,
  showSetting,
  takeSettings,
  tool,
  tracker,
} from "./data.js";
import { aboutFoot, aboutTab, askNow } from "./about.js";
import { backdrop, sheet } from "./dialog.js";
import { holdKeys } from "./keys.js";
import { field } from "./field.js";
import { kept } from "./kept.js";
import { legible, colorsIn, paletteOf } from "./palette.js";
import { lookTab, noticesTab, ownPalettes } from "./preferences.js";
import { wrong } from "./notice.js";
import { ROUND, SPACE, TEXT, circle } from "./sizes.js";
import { chosen as trackerChosen, claudeReads, progress, ticketMinutes, trackersFor } from "./start.js";
import { theme } from "./theme.js";
import { nobodyWaits, toldOf, versionNow } from "./updates.js";
import { tick } from "./toggle.js";

const TABS = [
  ["connect", "Connections"],
  ["look", "Look"],
  ["notices", "Notifications"],
  ["about", "Releases"],
];
const LOOK = 620; // as high as the dialog can get
const TRACKERS = { jira: "Jira", github: "GitHub Issues", azure: "Azure DevOps", none: "None" };

export class Setup {
  init(_props, cx) {
    holdKeys(this, cx);
    this.tab = "connect";
    this.state = null;
    this.error = null;
    this.busy = null;
    this.changes = 0;
    this.queue = [];
    this.preferred = {}; // what was just clicked, until the file has it
    this.site = InputState.new({ placeholder: "yourcompany.atlassian.net", value: "" });
    this.own = InputState.new({ placeholder: "othercompany.atlassian.net", value: "" });
    this.project = InputState.new({ placeholder: "dev.azure.com/organization/project", value: "" });
    this.other = InputState.new({ placeholder: "The command that starts it", value: "" });
    this.opener = InputState.new({ placeholder: "myeditor --line $LINE $FILE", value: "" });
    this.find = InputState.new({ placeholder: "Find a setting" });
    this.find.on("change", (_e, cx) => cx.notify());
    this.find.on("focus", (_e, cx) => {
      this.finding = true;
      cx.notify();
    });
    this.find.on("blur", (_e, cx) => {
      this.finding = false;
      cx.notify();
    });
    this.path = InputState.new({ placeholder: "~/code/my-project", value: "" });
    this.path.on("focus", (_e, cx) => {
      this.pathing = true;
      cx.notify();
    });
    this.path.on("blur", (_e, cx) => {
      this.pathing = false;
      cx.notify();
    });
    this.path.on("submit", (_e, cx) => this.addTyped(cx));
    for (const [field, flag, save] of [
      [this.site, "siting", cx => this.saveSite(cx)],
      [this.own, "owning", cx => this.saveOwn(cx)],
      [this.project, "placing", cx => this.saveProject(cx)],
      [this.other, "naming", cx => this.saveOther(cx)],
      [this.opener, "opening", cx => this.saveOpener(cx)],
    ]) {
      field.on("focus", (_e, cx) => {
        this[flag] = true;
        cx.notify();
      });
      field.on("blur", (_e, cx) => {
        this[flag] = false;
        save(cx);
        cx.notify();
      });
      field.on("submit", (_e, cx) => save(cx));
    }
    this.marked = new Set(); // the repositories that you want to take off the list, until you say so
    this.dropping = []; // those that are being taken off
    if (checking()) return;
    this.custom = !AGENTS[programName(argv()[0])];
    if (this.custom) this.other.set_value(argv().join(" "));
    this.opener.set_value(prefers("editor_command"));
    this.site.set_value((kept.config.get()?.jira?.site ?? "").replace(/^https:\/\//, ""));
    this.project.set_value(kept.config.get()?.azure?.project ?? "");
    this.start = props()?.start ?? null;
    const { going } = versionNow() ?? {};
    if (going && Date.now() / 1000 - (going.at ?? 0) < 30) this.start ??= "about"; // this window was just updated from there
    if (this.start === "about") {
      this.start = null;
      this.tab = "about";
      askNow(this, cx);
    }
    if (this.start === "repos") {
      this.start = null;
      cx.timer.after(200, cx => this.choose(cx));
    }
    this.look(cx);
    this.told = toldOf();
    cx.timer.every(300, () => toldOf() !== this.told && this.close()); // What's new takes its place
    cx.timer.every(3000, cx => this.look(cx)); // a sign-in in the terminal shows here by itself
  }
  /** What was changed last is saved first. */
  close() {
    if (this.busy && this.queue.length) {
      this.closing = true;
      return;
    }
    lookAgain();
    nobodyWaits();
    closeOverlay(props().overlay);
  }

  tool(...args) {
    return tool("setup.py", args, 600000, { config: true });
  }

  look(cx) {
    if (this.looking || this.busy) return;
    this.looking = true;
    const before = this.changes;
    cx.spawn(async cx => {
      try {
        const state = await this.tool("state");
        await this.reread();
        if (before === this.changes) this.take(state);
        this.begin(cx);
      } catch (e) {
        if (!this.error) this.error = String(e.message ?? e);
      } finally {
        this.looking = false;
        cx.notify();
      }
    });
  }
  /** The button that led here named a step: that one begins at once, once it is known what it needs. */
  begin(cx) {
    const { start, state: s } = this;
    if (!start || !s) return;
    this.start = null;
    const name = programName(argv()[0]),
      what =
        start === "agent"
          ? s.agents?.[name] && !(s.agents[name].installed && s.agents[name].signed) && name
          : s.host === "github"
            ? !s.github?.signed && "github"
            : s.host === "azure" && Object.values(s.azure ?? {}).some(a => a.ok === false) && "azure";
    if (what) this.act(cx, what, "open", what);
  }
  /** The guide in the main window shows the same steps. Only what is done goes there, no account names. */
  take(state) {
    this.state = state;
    if (state.own_sites?.some(o => o.path === this.owner)) {
      this.owner = null;
      this.adding = false;
      this.own.set_value("");
    } // it is on the list now
    const done = progress(state, kept.config.get());
    if (JSON.stringify(done) !== JSON.stringify(kept.setup.get())) kept.setup.set(done);
  }
  /** The other islands read the settings from here. */
  async reread() {
    const text = await readTextFile(CONFIG());
    if (text === null || text === this.text) return;
    this.text = text;
    const settings = { ...JSON.parse(text), ...this.preferred };
    takeSettings(settings);
    await keepTheme(settings);
  }

  /** Changes a setting, or opens a sign-in. `busy` names what it waits for. One at a time: what is asked meanwhile comes after it. */
  act(cx, busy, mode, ...args) {
    const step = [busy, mode, ...args],
      same = other => other.join("\0") === step.join("\0");
    if (!this.busy) {
      this.error = null;
      return this.work(cx, step);
    }
    if (mode === "set" || mode === "prefer") this.queue = this.queue.filter(q => !(q[1] === mode && q[2] === args[0])); // only its last value counts
    if (!same(this.running) && !this.queue.some(same)) this.queue.push(step);
  }
  work(cx, step) {
    const [busy, mode, ...args] = step;
    this.busy = busy;
    this.running = step;
    this.changes++;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const state = await this.tool(mode, ...args);
        if (mode === "prefer" && !this.queue.some(q => q[2] === args[0])) delete this.preferred[args[0]];
        await this.reread();
        if (mode === "drop" && this.state) this.take({ ...this.state, repos: this.state.repos.filter(r => !args.includes(r.path)) });
        if (state) this.take(state);
        if (["leave", "add", "drop"].includes(mode)) lookAgain(); // Esc closes the dialog without `close`
        if (mode === "open")
          notify({ title: "Continue in the terminal window", body: "BranchCanopy notices by itself when you are signed in.", timeout: 8000 });
      } catch (e) {
        this.error = String(e.message ?? e);
        if (mode === "prefer") {
          delete this.preferred[args[0]];
          this.text = null;
        } // the next look shows what the file still says
      } finally {
        if (mode === "drop") this.dropping = [];
        const next = this.queue.shift();
        this.busy = null;
        if (next) this.work(cx, next);
        else if (this.closing && !this.error) this.close();
        else this.closing = false;
        if (mode === "drop" && !next) this.look(cx); // what else depended on them
        cx.notify();
      }
    });
  }
  /** Changes a preference. The window shows it at once, before it is saved. */
  prefer(cx, key, value) {
    this.preferred[key] = value;
    const settings = showSetting(key, value);
    if (key === "palette" || key === "theme") cx.spawn(() => keepTheme(settings));
    if (["font", "code_font", "chat_size"].includes(key)) cx.spawn(() => keepFonts(settings));
    this.act(cx, key, "prefer", key, JSON.stringify(value));
  }
  /** Changes several at once, for a whole look: only those that aren't so yet. */
  preferAll(cx, wanted) {
    for (const [key, value] of Object.entries(wanted)) if (JSON.stringify(prefers(key)) !== JSON.stringify(value)) this.prefer(cx, key, value);
  }
  /** Changes to a theme as it is, without a palette of yours on top. */
  wear(cx, theme) {
    if (kept.config.get()?.palette) this.prefer(cx, "palette", null);
    this.prefer(cx, "theme", theme);
  }
  /** The system's own folder picker. The folder may be anywhere in a repository, or hold several: then you say which. */
  choose(cx, typed = null) {
    if (this.choosing) return;
    this.choosing = true;
    cx.spawn(async cx => {
      try {
        const asked = Date.now(),
          path = typed ?? (await pickFolder({ prompt: "Add" }));
        if (!path) {
          // Nobody closes a folder picker that fast: this computer has none.
          if (Date.now() - asked < 400) this.type(cx, "The folder picker of this computer didn't open. Type or paste the folder's path instead.");
          return;
        }
        this.finding = true;
        this.error = null;
        cx.notify();
        const found = await this.tool("find", path);
        this.typing = false;
        if (found.repos.length > 1) this.found = { ...found, off: new Set() };
        else if (found.repos.length) this.act(cx, "repos", "add", found.repos[0].path);
        else notify({ title: `Nothing new in ${found.folder}`, body: "Its repositories are on the list already.", timeout: 6000 });
      } catch (e) {
        this.error = String(e.message ?? e);
      } finally {
        this.choosing = this.finding = false;
        cx.notify();
      }
    });
  }
  /** A field for the path, in place of the picker. */
  type(cx, why = null) {
    this.typing = true;
    this.error = why;
    this.path.focus();
    cx.notify();
  }
  addFound(cx) {
    const paths = this.found.repos.map(r => r.path).filter(p => !this.found.off.has(p));
    if (!paths.length) return;
    this.found = null;
    this.act(cx, "repos", "add", ...paths);
  }
  addTyped(cx) {
    const path = this.path.value().trim();
    if (path) this.choose(cx, path);
  }
  /** Brings in a palette, from a file or from what was copied. */
  chooseColors(cx) {
    if (this.choosing) return;
    this.choosing = true;
    cx.spawn(async cx => {
      try {
        const [path] = (await pickFiles({ prompt: "Use these colors" })) ?? [];
        if (path) await this.bring(cx, await readTextFile(path), path.split(/[\\/]/).pop());
      } catch (e) {
        this.error = `That file can't be read as text: ${e.message ?? e}`;
      } finally {
        this.choosing = false;
        cx.notify();
      }
    });
  }
  keepPalettes(all) {
    kept.palettes.set(all);
  }
  /** Takes one of your palettes off the list. The theme below it stays. */
  dropPalette(cx, name) {
    this.keepPalettes(ownPalettes().filter(p => p.name !== name));
    if (kept.config.get()?.palette?.name === name) this.prefer(cx, "palette", null);
  }
  async bring(cx, text, name) {
    const base = JSON.parse(await readTextFile(`${HERE()}/theme.json`)),
      found = paletteOf(colorsIn(text ?? ""), base.colors.background);
    if (found) {
      this.error = null;
      this.keepPalettes([...ownPalettes().filter(p => p.name !== name), { name, ...found }]);
      this.prefer(cx, "palette", { name, ...found });
    } else {
      this.error = `No colors found${name === "Pasted colors" ? " in what you copied" : ` in ${name}`}. A list like #0B5FFF, #FF6B35 is enough.`;
      cx.notify();
    }
  }
  saveSite(cx) {
    const text = this.site.value().trim(),
      was = (kept.config.get()?.jira?.site ?? "").replace(/^https:\/\//, "");
    if (text.replace(/^https:\/\//, "").replace(/\/$/, "") !== was) this.act(cx, "site", "set", "jira.site", JSON.stringify(text));
  }
  /** `owner`: the repository that gets a site of its own. */
  saveOwn(cx) {
    const text = this.own.value().trim();
    if (this.owner && text) this.act(cx, "own", "set", `jira.site:${this.owner}`, JSON.stringify(text));
  }
  saveProject(cx) {
    const text = this.project.value().trim();
    if (text !== (kept.config.get()?.azure?.project ?? "")) this.act(cx, "project", "set", "azure.project", JSON.stringify(text));
  }
  saveOther(cx) {
    const text = this.other.value().trim();
    if (this.custom && text && text !== argv().join(" ")) this.act(cx, "agent", "set", "agent", JSON.stringify(text));
  }
  saveOpener(cx) {
    const text = this.opener.value().trim();
    if (text !== prefers("editor_command")) this.prefer(cx, "editor_command", text);
  }

  // --- the pieces ---

  /** One step: a tick once it's done, its name, and what belongs to it. */
  step(n, done, title, t, ...inside) {
    return h_flex()
      .flex_none()
      .items_start()
      .gap(12)
      .child(
        done
          ? h_flex()
              .flex_none()
              .w(22)
              .h(22)
              .items_center()
              .justify_center()
              .rounded(circle(22))
              .bg(t.positive + TINT.soft)
              .child(icon("check", 13, t.positive))
          : h_flex()
              .flex_none()
              .w(22)
              .h(22)
              .items_center()
              .justify_center()
              .rounded(circle(22))
              .bg(setupColor(t) + TINT.soft)
              .text_size(TEXT.body)
              .font_semibold()
              .text_color(legible(setupColor(t), t, setupColor(t) + TINT.soft))
              .child(String(n)),
      )
      .child(v_flex().flex_1().min_w(0).gap(8).child(h_flex().h(22).items_center().font_semibold().child(title)).children(inside.filter(Boolean)));
  }
  pick(id, words, mark, color, on, t, fn) {
    return option(`pick-${id}`, words, on, color, t, fn, mark);
  }
  /** What is signed in, with the one button that is needed: to sign in, or, given `out` = {what, note}, to sign out. That asks once more, in the same place. */
  line(id, good, words, action, t, what, out) {
    if (out && this.busy === `leave ${out.what}`) return this.line(id, undefined, "Signing out…", null, t);
    if (out && this.leaving === id) return this.confirm(id, out, t);
    return h_flex()
      .id(id)
      .min_h(30)
      .gap(8)
      .items_center()
      .text_size(TEXT.control)
      .child(good === undefined ? icon("spinner", 13, t.dim).spin(900) : icon(good ? "circle-check" : "clock", 14, good ? t.positive : t.warning))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .line_height("17px")
          .text_color(good ? t.foreground : t.muted)
          .child(words),
      )
      .when(Boolean(action), el => el.child(this.go(id, action, good === false, t, what)))
      .when(Boolean(out), el =>
        el.child(
          press(
            h_flex()
              .id(`${id}-out`)
              .flex_none()
              .h(28)
              .px(10)
              .items_center()
              .rounded(ROUND.control)
              .text_size(TEXT.body)
              .text_color(t.muted)
              .hover(s => s.bg(t.raised).text_color(t.foreground))
              .tooltip("To sign in with another account")
              .child("Sign out"),
            () => {
              this.leaving = id;
            },
          ),
        ),
      );
  }
  /** The button that opens a sign-in. `strong`: nothing works without it. */
  go(id, words, strong, t, what) {
    return button(`${id}-go`, words, strong ? "main" : "quiet", t, (_e, cx) => this.act(cx, what, "open", what), {
      size: "compact",
      after: "mods/canopy/external.svg",
    });
  }
  /** One of several settings of a step, with its name in front. */
  row(name, t, ...inside) {
    return h_flex()
      .items_start()
      .gap(10)
      .child(h_flex().flex_none().w(74).h(30).items_center().text_size(TEXT.body).text_color(t.dim).child(name))
      .child(v_flex().flex_1().min_w(0).min_h(30).justify_center().gap(6).children(inside.filter(Boolean)));
  }
  /** One way to sign in: what it is, and in a few words what to know about it. */
  way(mark, title, note, color, t, button) {
    return h_flex()
      .min_h(44)
      .py(6)
      .pl(10)
      .pr(6)
      .gap(10)
      .items_center()
      .child(mark)
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(div().text_size(TEXT.control).line_height("17px").child(title))
          .child(div().text_size(TEXT.small).line_height("16px").text_color(color).child(note)),
      )
      .when(Boolean(button), el => el.child(button));
  }
  confirm(id, out, t) {
    return h_flex()
      .id(id)
      .p(10)
      .gap(8)
      .items_center()
      .rounded(ROUND.control)
      .border_1()
      .border_color(t.negative + TINT.line)
      .text_size(TEXT.control)
      .child(div().flex_1().min_w(0).line_height("17px").child(out.note))
      .child(
        button(
          `${id}-keep`,
          "Cancel",
          "quiet",
          t,
          () => {
            this.leaving = null;
          },
          { size: "compact" },
        ),
      )
      .child(
        button(
          `${id}-leave`,
          "Sign out",
          "danger",
          t,
          (_e, cx) => {
            this.leaving = null;
            this.act(cx, `leave ${out.what}`, "leave", out.what);
          },
          { size: "compact" },
        ),
      );
  }
  signIn(id, name, tool, t) {
    if (!tool) return this.line(id, undefined, "Checking…", null, t);
    if (!tool.installed) return this.line(id, false, `${name} isn't installed yet`, "Install", t, id);
    if (tool.signed === null) return this.line(id, true, `${name} is installed. It asks you to sign in when it first starts.`, "Sign in now", t, id);
    const as = tool.who ? ` as ${tool.who}` : "";
    return tool.signed
      ? this.line(id, true, `Signed in to ${name}${as}`, null, t, null, {
          what: id,
          note: `Sign out of ${name}${tool.who ? ` (${tool.who})` : ""}? Every program on this computer that uses this sign-in is signed out too.`,
        })
      : this.line(id, false, `Not signed in to ${name}`, "Sign in", t, id);
  }
  /** The repositories of a folder that holds several, each with a tick. */
  several(t) {
    const { folder, repos, off, all } = this.found,
      n = repos.length - off.size;
    return v_flex()
      .gap(8)
      .p(10)
      .rounded(ROUND.control)
      .border_1()
      .border_color(setupColor(t) + TINT.line)
      .child(div().text_size(TEXT.control).child(`${repos.length} repositories in ${folder}`))
      .child(
        v_flex()
          .gap(2)
          .children(
            repos.map(r => {
              const on = !off.has(r.path);
              return press(
                h_flex()
                  .id(`found-${r.path}`)
                  .h(28)
                  .px(6)
                  .gap(8)
                  .items_center()
                  .rounded(ROUND.item)
                  .text_size(TEXT.control)
                  .hover(s => s.bg(t.raised))
                  .child(tick(on, setupColor(t), t))
                  .child(
                    div()
                      .flex_none()
                      .max_w(300)
                      .truncate()
                      .font_medium()
                      .text_color(on ? t.foreground : t.muted)
                      .child(r.name),
                  )
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .truncate()
                      .text_size(TEXT.small)
                      .text_color(t.dim)
                      .child(r.host ? `${HOSTS[r.host]}  ${r.slug}` : "Not on GitHub or Azure DevOps"),
                  ),
                (_e, cx) => {
                  if (on) off.add(r.path);
                  else off.delete(r.path);
                  cx.notify();
                },
              );
            }),
          ),
      )
      .when(!all, el =>
        el.child(
          div()
            .text_size(TEXT.small)
            .line_height("16px")
            .text_color(t.warning)
            .child("That folder is too big to look through all of it. Choose a smaller one if a repository is missing."),
        ),
      )
      .child(
        h_flex()
          .gap(8)
          .child(button("found-add", n ? `Add ${n}` : "Tick at least one", n > 0 ? "main" : "quiet", t, (_e, cx) => this.addFound(cx), { on: n > 0 }))
          .child(
            button("found-cancel", "Cancel", "quiet", t, (_e, cx) => {
              this.found = null;
              cx.notify();
            }),
          ),
      );
  }

  repos(s, t) {
    const busy = this.busy === "repos" || this.dropping.length > 0,
      list = s?.repos ?? (kept.config.get()?.repos ?? []).map(path => ({ path, name: path.split("/").pop() })); // until the first answer: the names, so that nothing jumps
    return this.step(
      1,
      this.done.repos,
      "Repositories",
      t,
      list.length > 0 &&
        v_flex()
          .gap(4)
          .children(
            list.map(r =>
              h_flex()
                .id(`repo-${r.path}`)
                .h(32)
                .pl(10)
                .pr(4)
                .gap(8)
                .items_center()
                .rounded(ROUND.control)
                .bg(t.background)
                .text_size(TEXT.control)
                .opacity(this.marked.has(r.path) || this.dropping.includes(r.path) ? 0.5 : 1)
                .child(icon("folder", 14, r.error ? t.negative : setupColor(t)))
                .child(div().flex_none().font_medium().child(r.name))
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .truncate()
                    .text_size(TEXT.small)
                    .text_color(r.error ? t.negative : t.dim)
                    .child(
                      (this.dropping.includes(r.path) ? "Taking it off…" : this.marked.has(r.path) ? "To be taken off" : r.error) ??
                        (r.host ? `${HOSTS[r.host]}  ${r.slug}` : !s ? "" : "Its remote isn't on GitHub or Azure DevOps, so no pull requests show"),
                    ),
                )
                .child(
                  this.dropping.includes(r.path)
                    ? h_flex()
                        .w(22)
                        .justify_center()
                        .child(icon("spinner", 12, t.dim).spin(900))
                    : this.marked.has(r.path)
                      ? iconButton(`keep-${r.path}`, "mods/canopy/back.svg", "Keep it", t, () => this.marked.delete(r.path))
                      : busy
                        ? div().w(22)
                        : closeX(`drop-${r.path}`, 22, "Take it off the list…", t, () => this.marked.add(r.path)),
                ),
            ),
          ),
      this.found
        ? this.several(t)
        : this.marked.size > 0
          ? this.takeOff(list, t)
          : this.typing
            ? h_flex()
                .gap(8)
                .items_center()
                .child(field("repo-path", this.path, this.pathing, t).flex_1())
                .child(
                  button("repo-typed", "Add", "main", t, (_e, cx) => this.addTyped(cx), { on: !busy && !this.finding, busy: busy || Boolean(this.finding) }),
                )
                .child(
                  button("repo-pick", "Cancel", "quiet", t, () => {
                    this.typing = false;
                    this.error = null;
                  }),
                )
            : h_flex()
                .gap(10)
                .items_center()
                .child(
                  button("repo-add", list.length ? "Add another" : "Choose a folder", list.length || !s ? "quiet" : "main", t, (_e, cx) => this.choose(cx), {
                    mark: "folder-plus",
                    on: !busy && !this.finding,
                    busy: busy || Boolean(this.finding),
                  }),
                )
                .when(s && !list.length, el =>
                  el.child(div().flex_1().min_w(0).text_size(TEXT.body).text_color(t.dim).child("A repository, or a workspace that holds several")),
                )
                .child(button("repo-type", "Type a path", "quiet", t, (_e, cx) => this.type(cx), { on: !busy && !this.finding })),
    );
  }

  drop(cx) {
    this.dropping = [...this.marked];
    this.marked.clear();
    this.act(cx, "repos", "drop", ...this.dropping);
  }
  /** One question for all that are marked, however many. It takes the place of the buttons under the list, as high as they are: so no row moves away from
   * under the pointer. */
  takeOff(list, t) {
    const some = list.filter(r => this.marked.has(r.path)),
      one = some.length === 1;
    return h_flex()
      .id("drop")
      .gap(8)
      .items_center()
      .tooltip("Their cards go away. What is on hold comes back when you add them again.")
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(TEXT.control)
          .child(`Take ${one ? some[0].name : `these ${some.length}`} off the list? Nothing on disk changes.`),
      )
      .child(button("drop-keep", "Cancel", "quiet", t, () => this.marked.clear()))
      .child(button("drop-leave", one ? "Take it off" : `Take ${some.length} off`, "danger", t, (_e, cx) => this.drop(cx)));
  }

  agent(s, t) {
    const now = this.custom ? null : programName(argv()[0]),
      a = AGENTS[now],
      tool = s?.agents?.[now];
    return this.step(
      2,
      this.custom ? Boolean(this.other.value().trim()) : this.done.agent,
      "AI tool",
      t,
      h_flex()
        .flex_wrap()
        .gap(6)
        .children(
          Object.entries(AGENTS).map(([id, x]) =>
            this.pick(id, x.title, x.icon, x.color, now === id, t, (_e, cx) => {
              this.custom = false;
              this.act(cx, "agent", "set", "agent", JSON.stringify(id));
            }),
          ),
        )
        .child(
          this.pick("other", "Other", "terminal", setupColor(t), this.custom, t, (_e, cx) => {
            this.custom = true;
            this.other.focus();
            cx.notify();
          }),
        ),
      this.custom ? field("agent-other", this.other, this.naming, t) : a && this.signIn(now, a.title, tool, t),
      now === "gemini" &&
        tool?.installed &&
        div().text_size(TEXT.small).line_height("16px").text_color(t.dim).child("To use another account, type /auth in Gemini."),
      now === "gemini" &&
        div()
          .text_size(TEXT.small)
          .line_height("16px")
          .text_color(t.dim)
          .child("With a free Google account, Google has replaced Gemini CLI by Antigravity CLI. Choose Other and type its command."),
    );
  }

  /** The one host in use. Repositories on both: you choose. */
  hosts(s, t) {
    if (!s && kept.config.get()?.repos?.length) return this.step(3, false, "Code host", t, this.line("hosts", undefined, "Checking…", null, t));
    const both = new Set((s?.repos ?? []).map(r => r.host).filter(Boolean)).size > 1,
      lines =
        s?.host === "github"
          ? [this.signIn("github", "GitHub", s.github, t)]
          : Object.entries(s?.azure ?? {}).map(([org, { ok, who }]) =>
              ok === null
                ? this.offline(`azure-${org}`, org, t)
                : this.line(
                    `azure-${org}`,
                    ok,
                    ok ? `Signed in to Azure DevOps (${org}) as ${who}` : `Not signed in to Azure DevOps (${org})`,
                    ok ? null : "Sign in",
                    t,
                    "azure",
                    ok ? this.leaveAzure(org) : null,
                  ),
            );
    return this.step(
      3,
      this.done.host,
      "Code host",
      t,
      both &&
        h_flex()
          .gap(6)
          .children(
            Object.entries(HOSTS).map(([id, words]) =>
              this.pick(`host-${id}`, words, null, setupColor(t), s.host === id, t, (_e, cx) => this.act(cx, "host", "set", "host", JSON.stringify(id))),
            ),
          ),
      both &&
        div()
          .text_size(TEXT.small)
          .line_height("16px")
          .text_color(t.dim)
          .child(`You use one at a time. Pull requests show for your repositories on ${HOSTS[s.host]}.`),
      ...(lines.length
        ? lines
        : [
            div()
              .text_size(TEXT.control)
              .text_color(t.dim)
              .child(
                s?.repos?.length
                  ? "None of your repositories is on GitHub or Azure DevOps"
                  : "Found by itself once a repository is added: GitHub or Azure DevOps",
              ),
          ]),
    );
  }

  offline(id, org, t) {
    return this.line(id, false, `Azure DevOps (${org}) can't be reached. Are you online?`, null, t);
  }
  /** A token was saved for this organization alone; the Azure CLI's sign-in is one for all of them. */
  leaveAzure(org) {
    return {
      what: `azure:${org}`,
      note: this.state.tokens?.includes(org)
        ? `Sign out of ${org}? The token saved on this computer is deleted.`
        : "Sign out of the Azure CLI? That covers all your organizations, and every program on this computer that uses it.",
    };
  }

  /** How Claude's last look at Jira went. With several sites it isn't known which of them it was. */
  claudeReads() {
    if (this.state?.own_sites?.length) return "unknown";
    return claudeReads(kept.jira.get(), kept.remote.get()?.ask, kept.tickets.get());
  }
  /** The sign-in of one Jira site. `what`: "jira", or "jira:<host>" for a repository's own. */
  jiraLine(s, what, name, token, t) {
    if (!s) return this.line(what, undefined, "Checking…", null, t);
    if (token)
      return this.line(what, true, `Signed in to ${name}${typeof token === "string" ? ` as ${token}` : ""}`, null, t, null, {
        what,
        note: `Sign out of ${name}? The token in ${s.store} is deleted.`,
      });
    const add = this.way(
      icon("plus", 14, t.dim),
      s.by_agent ? "With an Atlassian API token (recommended)" : "Add an Atlassian API token to see your tickets",
      "For Jira and the Confluence pages linked to tickets. Quicker updates, and no AI usage.",
      t.dim,
      t,
      this.go(what, "Add token", !s.by_agent, t, what),
    );
    return v_flex()
      .rounded(ROUND.control)
      .border_1()
      .border_color(t.input)
      .bg(t.background)
      .when(Boolean(s.refused?.[what]), el => el.child(div().p(6).child(wrong(s.refused[what], t))))
      .child(add)
      .when(Boolean(s.by_agent), el => el.child(div().h(1).bg(t.input)).child(this.throughClaude(t)));
  }
  /** Claude Code is the only AI tool that can read tickets without a token. */
  throughClaude(t) {
    const cost = `Uses some Claude usage every ${ticketMinutes(kept.config.get())} minutes, even when you don't chat`;
    const [mark, note, color] = {
      works: [icon("circle-check", 14, t.positive), `Works. ${cost}.`, t.dim],
      reading: [icon("spinner", 13, t.dim).spin(900), "Reading your tickets…", t.dim],
      failed: [icon("clock", 14, t.warning), kept.jira.get()?.error ?? "Couldn't read Jira", t.warning],
      unknown: [icon(AGENTS.claude.icon, 14, INK.claude), `Needs Claude's Atlassian connector. ${cost}.`, t.dim],
    }[this.claudeReads()];
    return this.way(mark, "Through Claude", note, color, t);
  }
  /** The repositories with a Jira site of their own, for who works for more than one company. */
  ownSites(s, t) {
    const own = s?.own_sites ?? [],
      name = path => s.repos.find(r => r.path === path)?.name ?? path.split(/[\\/]/).pop(),
      free = (s?.repos ?? []).filter(r => !own.some(o => o.path === r.path));
    if (!own.length && free.length < 2) return [];
    const quiet = (id, sign, words, fn) =>
      press(
        h_flex()
          .id(id)
          .flex_none()
          .h(24)
          .items_center()
          .gap(6)
          .text_size(TEXT.body)
          .text_color(t.muted)
          .hover(st => st.text_color(t.foreground))
          .child(sign && icon(sign, 12, t.dim))
          .child(words),
        fn,
      );
    return [
      ...own.map((o, i) =>
        v_flex()
          .gap(2)
          .pl(10)
          .pr(4)
          .py(4)
          .rounded(ROUND.control)
          .bg(t.background)
          .child(
            h_flex()
              .h(26)
              .gap(8)
              .items_center()
              .text_size(TEXT.control)
              .child(icon("folder", 14, INK.ticket))
              .child(div().flex_none().font_medium().child(name(o.path)))
              .child(div().flex_1().min_w(0).truncate().text_size(TEXT.small).text_color(t.dim).child(o.host))
              .child(
                closeX(`own-drop-${o.path}`, 22, "Use the same site as the others again", t, (_e, cx) =>
                  this.act(cx, "own", "set", `jira.site:${o.path}`, JSON.stringify("")),
                ),
              ),
          )
          .child(own.findIndex(x => x.host === o.host) === i ? this.jiraLine(s, `jira:${o.host}`, o.host, o.token, t) : null),
      ), // one sign-in for a site that two of them use
      this.adding
        ? v_flex()
            .gap(8)
            .p(10)
            .rounded(ROUND.control)
            .border_1()
            .border_color(INK.ticket + TINT.line)
            .child(div().text_size(TEXT.control).child("Which repository has its tickets on another site?"))
            .child(
              h_flex()
                .flex_wrap()
                .gap(6)
                .children(
                  free.map(r =>
                    this.pick(`own-${r.path}`, r.name, "folder", INK.ticket, this.owner === r.path, t, (_e, cx) => {
                      this.owner = r.path;
                      this.own.focus();
                      cx.notify();
                    }),
                  ),
                ),
            )
            .child(this.owner ? field("jira-own", this.own, this.owning, t) : null)
            .child(
              quiet("own-cancel", null, "Cancel", (_e, cx) => {
                this.adding = false;
                this.owner = null;
                this.own.set_value("");
                cx.notify();
              }),
            )
        : free.length > 0 &&
          quiet("own-add", "plus", "Another site for one repository", (_e, cx) => {
            this.adding = true;
            cx.notify();
          }),
    ];
  }

  /** An organization or an account that step 3 already shows isn't shown again. */
  tickets(s, t) {
    const set = kept.config.get() ?? {},
      chosen = trackerChosen(set),
      kind = chosen ? tracker() : null,
      jira = kind === "jira",
      azure = kind === "azure",
      items = Object.entries(s?.boards ?? {});
    return this.step(
      4,
      this.done.tickets && !(jira && s?.by_agent && !s.jira_token && this.claudeReads() === "failed"),
      "Tickets",
      t,
      h_flex()
        .flex_wrap()
        .gap(6)
        .children(
          trackersFor(s?.repos?.length ? (s.host ?? "none") : s?.host, set).map(id =>
            this.pick(id, TRACKERS[id], null, INK.ticket, kind === id, t, (_e, cx) => this.act(cx, "tickets", "set", "tickets", JSON.stringify(id))),
          ),
        ),
      ...(jira
        ? this.jiraRows(s, t)
        : azure
          ? this.azureRows(s, items, t)
          : kind === "github"
            ? [
                this.row(
                  "Sign-in",
                  t,
                  s?.host !== "github"
                    ? this.signIn("github", "GitHub", s?.github, t)
                    : this.line("issues", Boolean(s.github?.signed), s.github?.signed ? "Same as your code host" : "Sign in to your code host first", null, t),
                ),
              ]
            : []),
      chosen &&
        kind !== "none" &&
        this.row(
          "Branches",
          t,
          this.example(
            jira ? "ABC-123" : "123",
            jira ? "The key links a branch to its ticket" : `The ${azure ? "work item" : "issue"} number links a branch to it`,
            t,
          ),
        ),
    );
  }
  jiraRows(s, t) {
    const own = this.ownSites(s, t);
    return [
      this.row("Site", t, field("jira-site", this.site, this.siting, t)),
      this.row("Sign-in", t, this.jiraLine(s, "jira", "Jira", s?.jira_token, t)),
      own.length > 0 && this.row("Other sites", t, ...own),
    ];
  }
  azureRows(s, items, t) {
    const lines = items
      .filter(([org, ok]) => ok || !s.azure?.[org])
      .map(([org, ok]) =>
        ok === null
          ? this.offline(`boards-${org}`, org, t)
          : this.line(
              `boards-${org}`,
              ok === true,
              ok === true
                ? `Work items of ${org} can be read`
                : ok
                  ? `Your token for ${org} can't read work items. Make one that can.`
                  : `Not signed in to Azure DevOps (${org})`,
              ok === true ? null : "Sign in",
              t,
              "azure",
              ok === true && !s.azure?.[org] ? this.leaveAzure(org) : null,
            ),
      );
    return [
      this.row(
        "Project",
        t,
        field("azure-project", this.project, this.placing, t),
        div()
          .text_size(TEXT.small)
          .line_height("16px")
          .text_color(s?.unplaced?.length ? t.warning : t.dim)
          .child(
            s?.unplaced?.length
              ? `Which project are the work items of ${s.unplaced.join(", ")} in? Paste its address above.`
              : "The same project as your code, unless you paste another.",
          ),
      ),
      lines.length > 0 && this.row("Sign-in", t, ...lines),
    ];
  }
  /** What a branch is called, so that its ticket is found. */
  example(key, note, t) {
    return h_flex()
      .gap(10)
      .items_center()
      .child(
        h_flex()
          .flex_none()
          .h(22)
          .px(7)
          .items_center()
          .rounded(ROUND.chip)
          .bg(t.raised)
          .font_family(mono())
          .text_size(TEXT.small)
          .child(div().text_color(INK.ticket).child(key))
          .child(div().text_color(t.dim).child("-fix-login")),
      )
      .child(div().flex_1().min_w(0).text_size(TEXT.small).text_color(t.dim).child(note));
  }

  /** The names of the tabs, in the title bar. */
  tabs(t) {
    return h_flex()
      .flex_none()
      .gap(SPACE.hair)
      .children(
        TABS.map(([id, words]) =>
          tab(`setup-${id}`, words, this.tab === id, null, t, (_e, cx) => {
            this.tab = id;
            this.error = null;
            if (id === "about") askNow(this, cx);
          }),
        ),
      );
  }
  render(cx) {
    const t = theme(),
      s = this.state;
    this.done = s ? progress(s, kept.config.get()) : {};
    // The frame is grey: any other color could be a worktree's.
    return backdrop(this, "canopy-setup", t).child(
      sheet(
        this,
        {
          id: "setup",
          mark: "settings",
          title: "Settings",
          color: t.dim,
          fill: t.chrome,
          line: t.input,
          tip: null,
          beside: this.tabs(t),
          bar: true,
          rows: v_flex()
            .gap(20)
            .when(this.tab === "look" || this.tab === "about", el => el.min_h(LOOK)) // or the pages' names would move from under the pointer
            .children(
              this.tab === "look"
                ? lookTab(this, t)
                : this.tab === "notices"
                  ? noticesTab(this, t)
                  : this.tab === "about"
                    ? aboutTab(this, t, cx)
                    : [this.repos(s, t), this.agent(s, t), this.hosts(s, t), this.tickets(s, t)],
            ),
          foot: h_flex()
            .items_center()
            .child(
              div()
                .flex_1()
                .min_w(0)
                .text_size(TEXT.small)
                .line_height("16px")
                .text_color(this.error ? t.negative : t.dim)
                .child(
                  this.error ??
                    (this.tab === "connect"
                      ? "Sign-ins happen in a terminal window. BranchCanopy never sees your passwords."
                      : this.tab === "about"
                        ? aboutFoot(this, t)
                        : "Changes show and save right away."),
                ),
            )
            .child(
              this.marked.size
                ? button("setup-done", `Take ${this.marked.size === 1 ? "it" : this.marked.size} off, and done`, "main", t, (_e, cx) => {
                    this.drop(cx);
                    this.closing = true; // once that is saved
                  })
                : button("setup-done", "Done", "main", t, () => this.close(), { busy: Boolean(this.closing) }),
            ),
        },
        t,
      ),
    );
  }
}
