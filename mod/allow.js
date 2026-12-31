// The AI tool in a teammate's worktree: it starts when you say so. A branch can bring settings, hooks and instructions of its own for it, and Claude Code and
// Codex ask about
// trust once for a project: every worktree of it then counts as trusted, whoever wrote the branch. Gemini CLI doesn't ask at all unless that is turned on.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, openOverlay, props, run } from "herdr";
import { button } from "./button.js";
import { INK } from "./colors.js";
import { EYE, agentName, busy, icon, openFile, ownerOf, press, tool, unsafe, waitsForYou, warnUnsafe, worktrees } from "./data.js";
import { backdrop, sheet } from "./dialog.js";
import { holdKeys } from "./keys.js";
import { kept } from "./kept.js";
import { looking, wrong } from "./notice.js";
import { legible } from "./palette.js";
import { heading, item } from "./row.js";
import { ICON, ROUND, SPACE, TEXT } from "./sizes.js";
import { heard } from "./talks.js";
import { theme } from "./theme.js";

/** What the files are for, by their path. The rest are texts that the AI tool follows. */
const RUNS =
    /(^|\/)(\.claude\/settings[^/]*\.json|\.claude\/hooks\/.*|\.codex\/(config\.toml|hooks.*|rules\/.*)|\.gemini\/(settings\.json|hooks\/.*|extensions\/.*)|\.env)$/i,
  SERVERS = /(^|\/)\.mcp\.json$/i;
export const what = path =>
  SERVERS.test(path) ? "Starts other programs for it" : RUNS.test(path) ? "Settings: they can run commands by themselves" : "Instructions it follows";

const start = ({ space, folder, name, argv }) =>
  run("tab.new", { ...(space ? { space } : {}), ...(folder ? { folder } : {}), name, argv: heard(argv), focus: true });
const bring = w => tool("worktree.py", ["brings", w.repo, w.path], 60000, { config: true, data: false });

/** Starts the AI tool in a new tab: `spec` is { space, folder, name, argv }. In a teammate's worktree it asks first, once for what the branch brings along.
 * Returns whether it started. */
export async function startIn(w, spec) {
  if (unsafe(w)) {
    warnUnsafe(w);
    return false;
  }
  if (waitsForYou(w)) {
    const found = await bring(w).catch(e => ({ error: String(e.message ?? e) }));
    if (found.error || kept.allowed.get()?.[w.path] !== found.mark) {
      openOverlay({ mod: "canopy", kind: "dialog", frame: "none", width: 500, height: 600, props: { part: "allow", path: w.path, spec, found } });
      return false;
    }
  }
  await start(spec);
  return true;
}

const SHOWN = 6;
export class Allow {
  init(_props, cx) {
    holdKeys(this, cx);
    this.found = props()?.found;
    this.busy = false;
  }
  close() {
    closeOverlay(props().overlay);
  }

  /** Looks once more before it starts: your yes is for the files that you saw, and somebody may have pulled meanwhile. */
  go(w, cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async cx => {
      const now = await bring(w).catch(e => ({ error: String(e.message ?? e) })),
        same = now.mark === this.found.mark; // without a mark both times: it can't be checked, and you were told
      this.busy = false;
      if (same) return this.start(w);
      this.changed = true;
      this.found = now;
      cx.notify();
    });
  }
  /** Only worktrees that are still there are remembered. */
  start(w) {
    const { spec } = props(),
      { found } = this,
      here = new Set(worktrees().map(w => w.path));
    if (found.mark)
      kept.allowed.set({ ...Object.fromEntries(Object.entries(kept.allowed.get() ?? {}).filter(([path]) => here.has(path))), [w.path]: found.mark });
    start(spec);
    this.close();
  }

  file({ path, gone }, w, t) {
    const name = div().flex_1().min_w(0).truncate().text_size(TEXT.control).font_medium().text_color(t.foreground).child(path);
    const row = h_flex()
      .id(`allow-${path}`)
      .px(SPACE.normal)
      .py(SPACE.close)
      .gap(SPACE.roomy)
      .items_center()
      .rounded(ROUND.control)
      .child(icon("file-text", ICON.normal, gone ? t.dim : t.warning))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(1)
          .child(name)
          .child(
            div()
              .text_size(TEXT.small)
              .line_height("16px")
              .text_color(t.dim)
              .child(gone ? "The branch deletes it" : what(path)),
          ),
      );
    return gone
      ? row
      : press(row.hover(s => s.bg(t.hover)).tooltip("Read it in the editor"), () => {
          openFile(w.path, path);
          this.close();
        });
  }

  render() {
    const t = theme(),
      { path = "" } = props() ?? {},
      { found } = this,
      w = worktrees().find(w => w.path === path),
      owner = w && ownerOf(w),
      agent = agentName(),
      files = found?.files ?? [];
    if (!w)
      return backdrop(this, "canopy-allow", t).child(
        sheet(
          this,
          { id: "allow", mark: EYE, title: "This worktree is gone", color: t.dim, rows: div().text_color(t.muted).child("It was removed in the meantime.") },
          t,
        ),
      );
    return backdrop(this, "canopy-allow", t).child(
      sheet(
        this,
        {
          id: "allow",
          mark: EYE,
          title: `Start ${agent} in`,
          w,
          color: INK.review,
          dashed: true,
          rows: v_flex()
            .gap(SPACE.wide)
            .child(
              div()
                .text_size(TEXT.control)
                .line_height("19px")
                .text_color(t.foreground)
                .child(
                  `${owner ? `This branch is ${owner}'s.` : w.branch ? "This branch is a teammate's." : "This worktree is on no branch, so whose work it is can't be told."} ${agent} reads what is in it, and may run it. It may not ask you first: a project you trusted once counts as trusted in all its worktrees.`,
                ),
            )
            .when(!found, el => el.child(looking("Looking at what the branch brings along…", t)))
            .when(Boolean(found?.error), el => el.child(wrong(`Couldn't check what the branch brings along: ${found?.error}`, t)))
            .when(Boolean(this.changed), el =>
              el.child(div().text_size(TEXT.control).text_color(legible(t.warning, t)).child("The branch changed since this opened. Look at the list again.")),
            )
            .when(files.length > 0, el =>
              el.child(
                v_flex()
                  .gap(SPACE.tight)
                  .child(heading(`Read ${files.length === 1 ? "this file" : `these ${files.length} files`} first`, t.warning))
                  .children(files.slice(0, SHOWN).map(f => this.file(f, w, t)))
                  .when(files.length > SHOWN, el =>
                    el.child(
                      div()
                        .px(SPACE.normal)
                        .text_size(TEXT.small)
                        .text_color(t.dim)
                        .child(
                          `and ${files.length - SHOWN} more: ${files
                            .slice(SHOWN, SHOWN + 3)
                            .map(f => f.path)
                            .join(", ")}${files.length > SHOWN + 3 ? "…" : ""}`,
                        ),
                    ),
                  ),
              ),
            )
            .when(Boolean(found) && !found?.error && !files.length, el =>
              el.child(
                item(
                  "check",
                  t.positive,
                  `It changes none of ${agent}'s settings or instructions`,
                  "Other code in it can still be run, for example by the project's own hooks and scripts",
                  t,
                ),
              ),
            ),
          foot: h_flex()
            .child(div().flex_1())
            .child(button("allow-cancel", "Not now", "quiet", t, () => this.close()))
            .child(button("allow-start", `Start ${agent}`, "main", t, (_e, cx) => this.go(w, cx), { on: !busy() && !this.busy })),
        },
        t,
      ),
    );
  }
}
