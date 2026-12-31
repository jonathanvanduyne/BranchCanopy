// The dialog that opens a pull request: its title and text drafted from the commits, the ticket and the repo's template.
import { div } from "gpui-kit";
import { InputState, TextareaState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, notify, props } from "herdr";
import { button } from "./button.js";
import { icon, keepUnsent, lookAgain, press, ticketOf, unsent, wordsOf, worktrees } from "./data.js";
import { area, field } from "./field.js";
import { looking, wrongAndNow } from "./notice.js";
import { TEXT } from "./sizes.js";
import { theme } from "./theme.js";
import { tick } from "./toggle.js";
import { many } from "./words.js";
import { branchTool } from "./work.js";

export class Pull {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.title = InputState.new({ placeholder: "Title" });
    this.body = TextareaState.new({ placeholder: "What it does and why", rows: 14 });
    this.asDraft = false;
    this.draft = null;
    this.error = null;
    this.working = false;
    for (const [field, flag] of [
      [this.title, "titling"],
      [this.body, "writing"],
    ]) {
      field.on("focus", (_e, cx) => {
        this[flag] = true;
        cx.notify();
      });
      field.on("blur", (_e, cx) => {
        this[flag] = false;
        cx.notify();
      });
      field.on("change", (_e, cx) => cx.notify());
    }
    if (checking()) return;
    this.handle.focus();
    cx.timer.every(500, () => this.keep()); // Herdr can close it too
    const { path } = props(),
      w = worktrees().find(w => w.path === path);
    const titles = Object.fromEntries((w?.tickets ?? []).map(k => [k, ticketOf(k)?.summary ?? ""]));
    if (wordsOf(w)) titles[""] = wordsOf(w).split("\n")[0];
    cx.spawn(async cx => {
      try {
        this.draft = await branchTool("draft", path, JSON.stringify(titles));
        const mine = unsent(`pr ${path}`);
        this.fill(mine ?? this.draft);
        this.back = Boolean(mine);
      } catch (e) {
        [this.error, this.fix] = [String(e.message ?? e), e.fix];
      }
      cx.notify();
    });
  }
  fill({ title, body, asDraft = false }) {
    this.title.set_value(title);
    this.body.set_value(body);
    this.asDraft = asDraft;
  }
  /** Remembers what you wrote, for when you come back. What was only suggested isn't yours. */
  keep() {
    if (!this.draft || this.over) return;
    const now = { title: this.title.value(), body: this.body.value(), asDraft: this.asDraft };
    keepUnsent(`pr ${props().path}`, now.title === this.draft.title && now.body === this.draft.body ? null : now);
  }
  close() {
    if (this.working) return;
    this.keep();
    closeOverlay(props().overlay);
  }
  get ready() {
    return Boolean(this.draft && this.draft.commits && this.title.value().trim() && !this.working);
  }

  create(cx) {
    if (!this.ready) return;
    this.working = true;
    this.error = null;
    cx.spawn(async cx => {
      try {
        const r = await branchTool("pr", props().path, this.draft.base, this.title.value().trim(), this.body.value(), this.asDraft ? "1" : "0");
        this.over = true;
        keepUnsent(`pr ${props().path}`, null);
        lookAgain();
        notify({ title: "Pull request opened", body: r.url, level: "success", timeout: 9000 });
        this.working = false;
        this.close();
      } catch (e) {
        this.working = false;
        [this.error, this.fix] = [String(e.message ?? e), e.fix];
        cx.notify();
      }
    });
  }

  render() {
    const t = theme(),
      d = this.draft,
      ready = this.ready;
    const say = !d
      ? null
      : !d.commits
        ? `This branch has no commits that ${d.base} doesn't have.`
        : d.dirty
          ? `${many(d.dirty, "uncommitted file")} won't be in it. Commit first if they belong.`
          : null;
    return v_flex()
      .id("canopy-pr")
      .track_focus(this.handle)
      .size_full()
      .p(18)
      .gap(10)
      .bg(t.popover)
      .text_size(TEXT.lead)
      .text_color(t.foreground)
      .on_key_down((e, _cx) => {
        if (e.key === "escape") this.close();
      })
      .child(
        h_flex()
          .flex_none()
          .gap(8)
          .items_center()
          .child(icon("mods/canopy/pull-request.svg", 16, t.accent))
          .child(div().flex_none().text_size(TEXT.title).font_semibold().child("Open a pull request"))
          .child(div().flex_1())
          .when(Boolean(d), el => el.child(div().min_w(0).truncate().text_size(TEXT.small).text_color(t.dim).child(`${d.branch} into ${d.base}`))),
      )
      .when(!d && !this.error, el => el.child(looking("Reading the commits and the template…", t)))
      .when(Boolean(d), el => el.child(field("pr-title", this.title, this.titling, t)).child(area("pr-body", this.body, this.writing, t).flex_1().min_h(0)))
      .when(Boolean(say), el => el.child(div().flex_none().text_size(TEXT.body).text_color(t.warning).child(say)))
      .when(Boolean(this.error), el => el.child(wrongAndNow("pr", this.error ?? "", this.fix, t)))
      .child(
        h_flex()
          .flex_none()
          .gap(8)
          .items_center()
          .child(
            press(h_flex().id("pr-draft").gap(8).items_center().text_size(TEXT.control).text_color(t.muted), () => {
              this.asDraft = !this.asDraft;
            })
              .child(tick(this.asDraft, t.accent, t))
              .child("As a draft"),
          )
          .child(div().flex_1())
          .when(Boolean(this.back), el =>
            el.child(
              button(
                "pr-anew",
                "Start over",
                "quiet",
                t,
                () => {
                  this.fill(this.draft);
                  this.back = false;
                },
                { tip: "This is what you wrote before. Start again with the suggested text" },
              ),
            ),
          )
          .child(button("pr-cancel", "Cancel", "quiet", t, () => this.close()))
          .child(
            button("pr-create", this.working ? "Pushing and opening…" : "Push and open", "main", t, (_e, cx) => this.create(cx), {
              on: ready,
              busy: this.working,
            }),
          ),
      );
  }
}
