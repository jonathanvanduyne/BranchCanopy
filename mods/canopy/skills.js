// The skills and commands that a worktree's chat can run: find one, read what it does, run it. Those you never use can be hidden.
import { div } from "gpui-kit";
import { InputState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props } from "herdr";
import { button, iconButton } from "./button.js";
import { agentName, argv, colorOf, icon, openFile, prefers, press, programName, showSetting, tool, worktrees } from "./data.js";
import { SKILL_GROUPS } from "./defaults.js";
import { backdrop, gone, sheet } from "./dialog.js";
import { holdKeys } from "./keys.js";
import { field } from "./field.js";
import { looking, nothing, wrong } from "./notice.js";
import { flip, sorted } from "./shown.js";
import { HEIGHT, ROUND, SPACE, TEXT } from "./sizes.js";
import { theme } from "./theme.js";
import { askAgent } from "./work.js";

const GROUPS = Object.entries(SKILL_GROUPS);
const HOME = { claude: ".claude/skills", gemini: ".gemini/skills" }; // where a new one goes. Any other tool: the folder they share

export class Skills {
  init(_props, cx) {
    holdKeys(this, cx);
    this.rows = null;
    this.more = [];
    this.error = null;
    this.looking = false;
    this.shown = null;
    this.query = "";
    this.typing = null;
    this.unfolded = false;
    this.saving = Promise.resolve();
    this.changed = {};
    this.search = this.input("search", "Find a skill by name or by what it does");
    this.search.on("change", (_e, cx) => {
      this.query = this.search.value().trim().toLowerCase();
      this.shown = null;
      cx.notify();
    });
    this.search.on("submit", (_e, cx) => {
      const { shown, hidden } = this.split(),
        first = [...shown, ...hidden][0];
      if (first) this.show(first, cx);
    });
    if (checking()) return;
    this.search.focus();
    this.look(cx);
  }
  /** Reads the list, again when you `asked` for it. What is there stays until the new one has come, and also when it can't be read. */
  look(cx, asked = false) {
    if (this.looking) return;
    this.looking = true;
    this.error = null;
    const read = args => tool("skills.py", args, 30000, { config: true, data: false });
    cx.spawn(async cx => {
      const folders = read(["list", props().path]).then(
        rows => {
          this.rows = rows;
          cx.notify(); // the other half takes a moment longer, and the list is of use without it
        },
        e => {
          this.rows ??= [];
          this.error = String(e.message ?? e);
          cx.notify();
        },
      );
      const others = read(["more"]).then(
        more => {
          this.more = more;
        },
        e => {
          if (asked) this.error ??= String(e.message ?? e);
          else console.warn(`skills: ${e.message ?? e}`);
        },
      );
      await Promise.all([folders, others]);
      this.looking = false;
      cx.notify();
    });
    cx.notify();
  }
  input(name, placeholder) {
    const field = InputState.new({ placeholder });
    field.on("focus", (_e, cx) => {
      this.typing = name;
      cx.notify();
    });
    field.on("blur", (_e, cx) => {
      if (this.typing === name) this.typing = null;
      cx.notify();
    });
    return field;
  }
  close() {
    closeOverlay(props().overlay);
  }

  /** What fits the search, in the order it is shown. Every word has to be in the name or the description. */
  matches() {
    const names = new Set((this.rows ?? []).map(s => s.name)),
      words = this.query.split(/\s+/);
    const all = [...(this.rows ?? []), ...this.more.filter(s => !names.has(s.name))]; // Claude Code names those from the folders too
    return all.filter(s => {
      const text = `${s.name} ${s.about}`.toLowerCase();
      return words.every(word => text.includes(word));
    });
  }
  /** The matches you want to see, and the hidden ones. A search finds both: those you hid come last. */
  split() {
    return sorted(this.matches(), this.kept("skills_hidden"), this.kept("skill_groups_hidden"));
  }
  /** What is hidden. Not from the settings once you changed it here: they may be read again between two clicks, before the last one is saved. */
  kept(key) {
    return this.changed[key] ?? prefers(key);
  }
  /** Hides a skill or a whole group, or brings it back. The window shows it at once; canopy.json has it a moment later. */
  hide(key, id, cx) {
    const value = (this.changed[key] = flip(this.kept(key), id));
    this.error = null;
    showSetting(key, value);
    // One after the other: two at once would each write the file without the other's change.
    this.saving = this.saving
      .then(() => tool("setup.py", ["prefer", key, JSON.stringify(value)], 30000, { config: true }))
      .catch(e => {
        this.changed = {};
        this.error = `That wasn't saved: ${e.message ?? e}`;
      });
    cx.spawn(async cx => {
      await this.saving;
      cx.notify();
    });
    cx.notify();
  }
  /** Opens a skill to read it, ready to run, or folds it away. */
  show(s, cx) {
    if (this.shown?.say === s.say) {
      this.shown = null;
      return;
    }
    this.shown = s;
    this.extra?.release();
    this.extra = this.input("extra", s.hint ? `Add details, if you like: ${s.hint}` : "Add details, if you like");
    this.extra.on("submit", () => this.run());
    this.extra.focus();
    cx.notify();
  }
  run() {
    const w = worktrees().find(w => w.path === props().path),
      more = this.extra.value().trim();
    if (!w || !this.shown) return;
    askAgent(w, more ? `${this.shown.say} ${more}` : this.shown.say); // it tells you itself when that fails
    this.close();
  }

  detail(s, w, t) {
    return v_flex()
      .pl(32)
      .pr(10)
      .pb(10)
      .gap(10)
      .child(
        div()
          .text_size(TEXT.control)
          .line_height("18px")
          .text_color(t.muted)
          .child(s.about || "It doesn't say what it does."),
      )
      .child(
        h_flex()
          .gap(8)
          .child(
            div()
              .flex_1()
              .min_w(0)
              .child(field("skill-extra", this.extra, this.typing === "extra", t)),
          )
          .child(button("skill-run", "Run in the chat", "main", t, () => this.run())),
      )
      .when(Boolean(s.file), el =>
        el.child(
          s.origin === "own"
            ? div().truncate().text_size(TEXT.small).text_color(t.dim).child(s.file)
            : press(
                h_flex()
                  .id("skill-file")
                  .gap(6)
                  .items_center()
                  .text_size(TEXT.small)
                  .text_color(t.dim)
                  .hover(x => x.text_color(t.foreground))
                  .tooltip("Open it")
                  .child(icon("file-text", 12, t.dim))
                  .child(div().min_w(0).truncate().child(s.file)),
                () => {
                  openFile(w.path, s.file);
                  this.close();
                },
              ),
        ),
      );
  }
  /** The small button that hides something, or brings it back. */
  eye(id, hidden, tip, t, fn) {
    return iconButton(id, hidden ? "mods/canopy/eye.svg" : "mods/canopy/hide.svg", tip, t, (_e, cx) => fn(cx));
  }
  row(s, i, w, t, hidden = false) {
    const open = this.shown?.say === s.say;
    const head = h_flex()
      .id(`skill-${s.say}`)
      .px(10)
      .py(7)
      .gap(10)
      .items_center()
      .rounded(ROUND.control)
      .child(icon(open ? "chevron-down" : "chevron-right", 12, t.dim))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(1)
          .child(div().truncate().text_size(TEXT.lead).font_medium().child(s.name))
          .when(!open && Boolean(s.about), el => el.child(div().truncate().text_size(TEXT.small).text_color(t.dim).child(s.about))),
      )
      .children(
        this.kept("skill_groups_hidden").includes(s.origin)
          ? []
          : [
              this.eye(`skill-hide-${s.say}`, hidden, hidden ? "Show it in the list again" : "Hide it from this list", t, cx =>
                this.hide("skills_hidden", s.say, cx),
              ),
            ],
      );
    return v_flex()
      .when(i > 0, el => el.border_t(1).border_color(t.input))
      .when(open, el => el.bg(t.raised))
      .child(
        press(
          head.hover(x => x.bg(t.hover)),
          (_e, cx) => this.show(s, cx),
        ),
      )
      .when(open, el => el.child(this.detail(s, w, t)));
  }
  list(w, t) {
    if (!this.rows) return [looking("Looking…", t)];
    const { shown, hidden } = this.split(),
      off = this.kept("skill_groups_hidden");
    if (!shown.length && !hidden.length && (this.query || !off.length))
      return [
        nothing(
          this.query
            ? "No skill like that."
            : `No skills yet. A skill is a folder with a SKILL.md that tells ${agentName()} how to do something. Put one in ${HOME[programName(argv()[0])] ?? ".agents/skills"} to have it here for everyone who works on this repository.`,
          t,
        ),
      ];
    const out = this.groups(
      shown,
      t,
      (s, i) => this.row(s, i, w, t),
      origin => this.eye(`skills-hide-${origin}`, false, "Hide this whole group", t, cx => this.hide("skill_groups_hidden", origin, cx)),
    );
    if (!hidden.length && !off.length) return out;
    const open = this.unfolded || Boolean(this.query);
    out.push(
      press(
        h_flex()
          .id("skills-hidden")
          .gap(8)
          .items_center()
          .text_size(TEXT.body)
          .text_color(t.dim)
          .hover(x => x.text_color(t.foreground))
          .tooltip(open ? "Fold them away" : "See them, and bring them back"),
        () => {
          this.unfolded = !this.unfolded;
        },
      )
        .child(icon(open ? "chevron-down" : "chevron-right", 12, t.dim))
        .child(div().font_semibold().child("Hidden"))
        .child(String(hidden.length)),
    );
    if (!open) return out;
    // A hidden group without a skill here is listed too, or it could only be brought back where it has one.
    const back = origin =>
      off.includes(origin)
        ? this.eye(`skills-show-${origin}`, true, "Show this whole group again", t, cx => this.hide("skill_groups_hidden", origin, cx))
        : null;
    return [...out, ...this.groups(hidden, t, (s, i) => this.row(s, i, w, t, true), back, this.query ? [] : off)];
  }
  /** The skills by where they come from. `also`: the groups to list when they are empty. */
  groups(some, t, row, end, also = []) {
    return GROUPS.map(([origin, title]) => [origin, title, some.filter(s => s.origin === origin)])
      .filter(([origin, , mine]) => mine.length || also.includes(origin))
      .map(([origin, title, mine]) =>
        v_flex()
          .gap(6)
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .text_size(TEXT.body)
              .child(div().font_semibold().child(title))
              .child(div().text_color(t.dim).child(String(mine.length)))
              .child(div().flex_1())
              .children([end(origin)].filter(Boolean)),
          )
          .when(mine.length > 0, el =>
            el.child(v_flex().rounded(ROUND.control).overflow_hidden().bg(t.background).border_1().border_color(t.input).children(mine.map(row))),
          ),
      );
  }

  render() {
    const t = theme(),
      w = worktrees().find(w => w.path === props()?.path),
      root = backdrop(this, "canopy-skills", t);
    if (!w) return root.child(gone("This worktree is gone.", t));
    return root.child(
      sheet(
        this,
        {
          id: "skills",
          mark: "mods/canopy/skills.svg",
          title: "Skills",
          w,
          color: colorOf(w),
          rows: v_flex()
            .gap(14)
            .child(
              h_flex()
                .gap(SPACE.normal)
                .items_center()
                .child(
                  div()
                    .flex_1()
                    .min_w(0)
                    .child(field("skills-search", this.search, this.typing === "search", t)),
                )
                .child(
                  button("skills-refresh", "Refresh", "quiet", t, (_e, cx) => this.look(cx, true), {
                    mark: "mods/canopy/refresh.svg",
                    busy: this.looking,
                    tip: "Look for new skills",
                  }).h(HEIGHT.field),
                ),
            )
            .when(Boolean(this.error), el => el.child(wrong(this.error, t)))
            .children(this.list(w, t)),
        },
        t,
      ),
    );
  }
}
