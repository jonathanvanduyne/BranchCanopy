// The dialog that opens a pull request: its title and text drafted from the commits, the ticket and the repo's template.
import { div } from "gpui-kit";
import { Input, InputState, Textarea, TextareaState, h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, notify, props, setShared, theme } from "herdr";
import { icon, press, ticketOf, worktrees } from "./data.js";
import { branchTool } from "./work.js";

export class Pull {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.title = InputState.new({ placeholder: "Title" });
    this.body = TextareaState.new({ placeholder: "What it does and why", rows: 14 });
    this.asDraft = false; this.draft = null; this.error = null; this.working = false;
    for (const [field, flag] of [[this.title, "titling"], [this.body, "writing"]]) {
      field.on("focus", (_e, cx) => { this[flag] = true; cx.notify(); });
      field.on("blur", (_e, cx) => { this[flag] = false; cx.notify(); });
      field.on("change", (_e, cx) => cx.notify());
    }
    if (checking()) return;
    this.handle.focus();
    const { path } = props(), w = worktrees().find(w => w.path === path);
    const titles = Object.fromEntries((w?.tickets ?? []).map(k => [k, ticketOf(k)?.summary ?? ""]));
    cx.spawn(async cx => {
      try {
        this.draft = await branchTool("draft", path, JSON.stringify(titles));
        this.title.set_value(this.draft.title); this.body.set_value(this.draft.body);
      } catch (e) { this.error = String(e.message ?? e); }
      cx.notify();
    });
  }
  close() { if (!this.working) closeOverlay(props().overlay); }
  get ready() { return Boolean(this.draft && this.draft.commits && this.title.value().trim() && !this.working); }

  create(cx) {
    if (!this.ready) return;
    this.working = true; this.error = null;
    cx.spawn(async cx => {
      try {
        const r = await branchTool("pr", props().path, this.draft.base, this.title.value().trim(), this.body.value(), this.asDraft ? "1" : "0");
        setShared("canopy.refresh", Date.now());
        notify({ title: "Pull request opened", body: r.url, level: "success", timeout: 9000 });
        this.working = false;
        this.close();
      } catch (e) { this.working = false; this.error = String(e.message ?? e); cx.notify(); }
    });
  }

  render() {
    const t = theme(), d = this.draft, ready = this.ready;
    const field = (id, on, el, input) => el.id(id).px(10).rounded(8).bg(t.background).border_1().border_color(on ? t.accent : t.input).text_size(12.5).text_color(t.foreground).cursor_text().child(input);
    const button = (id, text, main, on, fn) => press(h_flex().id(id).flex_none().h(30).px(14).gap(7).items_center().rounded(8).text_size(12.5).font_medium().bg(main ? on ? t.solid : t.raised : t.popover)
      .text_color(main ? on ? t.solid_foreground : t.dim : t.muted).hover(s => s.opacity(0.85)).child(text), fn);
    const say = !d ? null : !d.commits ? `This branch has no commits that ${d.base} doesn't have.` : d.dirty ? `${d.dirty} uncommitted ${d.dirty === 1 ? "file" : "files"} won't be in it. Commit first if they belong.` : null;
    return v_flex().id("canopy-pr").track_focus(this.handle).size_full().p(18).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, _cx) => { if (e.key === "escape") this.close(); })
      .child(h_flex().flex_none().gap(8).items_center().child(icon("mods/canopy/pull-request.svg", 16, t.accent)).child(div().flex_none().text_size(14).font_semibold().child("Open a pull request")).child(div().flex_1())
        .when(Boolean(d), el => el.child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(`${d.branch} into ${d.base}`))))
      .when(!d && !this.error, el => el.child(h_flex().gap(8).items_center().text_size(12.5).text_color(t.dim).child(icon("spinner", 14, t.accent).spin(900)).child("Reading the commits and the template…")))
      .when(Boolean(d), el => el
        .child(field("pr-title", this.titling, div().flex_none().h(34), Input.new(this.title).h_full()))
        .child(field("pr-body", this.writing, div().flex_1().min_h(0).py(8), Textarea.new(this.body).size_full())))
      .when(Boolean(say), el => el.child(div().flex_none().text_size(12).text_color(t.working).child(say)))
      .when(Boolean(this.error), el => el.child(div().flex_none().max_h(54).overflow_hidden().text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(press(h_flex().id("pr-draft").gap(8).items_center().text_size(12.5).text_color(t.muted), () => { this.asDraft = !this.asDraft; })
          .child(h_flex().w(16).h(16).items_center().justify_center().rounded(4).border_1().border_color(this.asDraft ? t.accent : t.dim).when(this.asDraft, el => el.bg(t.accent).child(icon("check", 11, t.chrome)))).child("As a draft"))
        .child(div().flex_1())
        .child(button("pr-cancel", "Cancel", false, true, () => this.close()))
        .child(button("pr-create", this.working ? "Pushing and opening…" : "Push and open", true, ready, (_e, cx) => this.create(cx))));
  }
}
