// When a worktree is opened that has an earlier chat: go on with that one, or begin a new one.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, props } from "herdr";
import { startIn } from "./allow.js";
import { button } from "./button.js";
import { AGENTS, ago, argv, agentName, colorOf, icon, resume, showSetting, startOpening, tool, worktrees } from "./data.js";
import { backdrop, gone, sheet } from "./dialog.js";
import { ROUND, SPACE, TEXT } from "./sizes.js";
import { theme } from "./theme.js";
import { check } from "./toggle.js";

export class Again {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.always = false;
    if (!checking()) this.handle.focus();
  }
  close() {
    closeOverlay(props().overlay);
  }
  /** `on`: go on with the earlier chat. In a space that is open already it gets a tab, else the worktree is opened with it. */
  go(w, on, cx) {
    const { chat, space } = props(),
      command = on ? resume(chat) : argv();
    if (this.always) {
      const value = on ? "last" : "new";
      showSetting("open_chat", value);
      cx.spawn(() =>
        tool("setup.py", ["prefer", "open_chat", JSON.stringify(value)], 30000, { config: true }).catch(e => console.warn(`open_chat: ${e.message ?? e}`)),
      );
    }
    this.close();
    if (space) startIn(w, { space, folder: w.path, name: on ? AGENTS[chat.agent].name : agentName(), argv: command });
    else startOpening(w, command);
  }

  render() {
    const t = theme(),
      { path, chat } = props() ?? {},
      w = worktrees().find(w => w.path === path),
      root = backdrop(this, "canopy-again", t).on_key_down((e, cx) => {
        // the same as its main button; Escape is the backdrop's
        if (e.key === "enter" && w && chat) this.go(w, true, cx);
        else if (e.key === "escape") {
          this.close();
          cx.stop_propagation();
        }
      });
    if (!w || !chat) return root.child(gone("This worktree is gone.", t));
    const look = AGENTS[chat.agent];
    return root.child(
      sheet(
        this,
        {
          id: "again",
          mark: "clock",
          title: "Welcome back to",
          w,
          color: colorOf(w),
          tip: "Close, without a chat",
          rows: v_flex()
            .gap(SPACE.wide)
            .child(div().text_size(TEXT.control).text_color(t.muted).child("Pick up where you left off?"))
            .child(
              h_flex()
                .px(SPACE.wide)
                .py(SPACE.roomy)
                .gap(SPACE.roomy)
                .items_center()
                .rounded(ROUND.control)
                .bg(t.background)
                .border_1()
                .border_color(t.input)
                .child(icon(look.icon, 16, look.color))
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(1)
                    .child(div().truncate().text_size(TEXT.lead).font_medium().child(chat.title))
                    .when(Boolean(chat.last) && chat.last !== chat.title, el =>
                      el.child(
                        div()
                          .truncate()
                          .text_size(TEXT.small)
                          .text_color(t.muted)
                          .child(`You last said: ${chat.last.replace(/\s+/g, " ")}`),
                      ),
                    ),
                )
                .child(
                  div()
                    .flex_none()
                    .text_size(TEXT.small)
                    .text_color(t.muted)
                    .child(ago(chat.at * 1000)),
                ),
            )
            .child(
              check(
                "again-always",
                this.always,
                "Don't ask again",
                "What you choose now counts for every worktree. The settings can change it back.",
                t.accent,
                t,
                () => {
                  this.always = !this.always;
                },
              ),
            ),
          foot: h_flex()
            .child(div().flex_1())
            .child(button("again-new", "New chat", "quiet", t, (_e, cx) => this.go(w, false, cx)))
            .child(button("again-go", "Continue the last chat", "main", t, (_e, cx) => this.go(w, true, cx))),
        },
        t,
      ),
    );
  }
}
