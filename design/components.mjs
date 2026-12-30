// Draws every shared component in every theme, and in a palette of your own, as one page: design/components.html. After a change to a component, a color or a
// size: node design/components.mjs
// tests/design.test.mjs fails while the page isn't up to date.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cx, state, themeFrom } from "./draw.mjs";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");
const { INK, ROLES, THEMES, TINT, wear } = await import("../mods/canopy/colors.js"),
  { contrast, dress, over, themeWith, worktreeColors } = await import("../mods/canopy/palette.js");
const { closeX, button, iconButton, option, otherOptions, tab } = await import("../mods/canopy/button.js"),
  { badge, chip, dot, strongChip } = await import("../mods/canopy/chip.js"),
  { area, field, labeled } = await import("../mods/canopy/field.js");
const { check, tick, toggle } = await import("../mods/canopy/toggle.js"),
  { locked, looking, nothing, wrong } = await import("../mods/canopy/notice.js"),
  { heading, item, tile } = await import("../mods/canopy/row.js"),
  { sheet } = await import("../mods/canopy/dialog.js");
const { steps } = await import("../mods/canopy/steps.js"),
  { logo } = await import("../mods/canopy/logo.js"),
  { theme } = await import("../mods/canopy/theme.js"),
  { ROUND, SPACE, TEXT } = await import("../mods/canopy/sizes.js"),
  { default: BranchCanopy } = await import("../mods/canopy/main.js");
const { div } = state.kit,
  { h_flex, v_flex, InputState, TextareaState } = state.base;

const OWN = { name: "A palette of your own", accent: "#E4572E", ground: "#10231C", colors: ["#E4572E", "#F3A712", "#A8C686", "#669BBC", "#C98BB9"] };
const LOOKS = [...Object.entries(THEMES).map(([id, { name }]) => [name, { theme: id }]), [OWN.name, { theme: "proton", palette: OWN }]];
const none = () => {},
  line = (...all) => h_flex().flex_wrap().gap(SPACE.normal).children(all),
  stack = (...all) => v_flex().gap(SPACE.normal).children(all);

/** Sample worktrees, so that the header and a menu have something to show. */
function sample(settings) {
  const now = 0,
    tree = (branch, more) => ({ path: `/shop/${branch}`, branch, tickets: [], active: now, dirty: 0, ...more }),
    worktrees = [tree("AB-12-one-menu", { tickets: ["AB-12"], dirty: 3 }), tree("AB-15-delete-item"), tree("AB-20-search"), tree("AB-9-old-export")];
  state.shared = new Map(
    Object.entries({
      "canopy.config": { repos: ["/shop"], tickets: "jira", jira: { site: "https://example.atlassian.net" }, ...settings },
      "canopy.local": { repos: [{ path: "/shop", name: "shop", default: "main", host: "github", worktrees }] },
      "canopy.remote": {
        prs: [
          {
            number: 41,
            title: "One menu",
            url: "https://example.com",
            repo: "/shop",
            branch: "AB-12-one-menu",
            base: "main",
            labels: [],
            needs: [],
            unresolved: [],
            tickets: [],
            checks: {},
            reviewers: [],
            threads: {},
            mine: true,
            conflict: true,
          },
        ],
        reviews: [{ repo: "/shop", branch: "a", author: "ann" }],
      },
      "canopy.colors": Object.fromEntries(worktrees.map((w, i) => [w.path, i])),
      "canopy.aside": { "/shop/AB-9-old-export": { branch: "AB-9-old-export", aside: true } },
      "canopy.tickets": { "AB-12": { status: "In progress", summary: "One menu for every document", needs: [] } },
      "canopy.notes": {
        "/shop/AB-12-one-menu": [
          { id: "1", color: "sun", text: "Try it with 0 accounts" },
          { id: "2", color: "sky", text: "Ask Ann" },
        ],
      },
      "canopy.stacks": { stacks: { "/shop/AB-12-one-menu": { set: true, running: true, url: "http://localhost:4100" } } },
      "canopy.tests": { "/shop/AB-12-one-menu": { state: "passed", passed: 24, failed: 0, failures: [], ran: [] } },
    }),
  );
  state.spaces = [{ id: "1", name: "AB-12", folder: "/shop/AB-12-one-menu", active: true, tabs: [] }];
}
function part(props, set = none) {
  state.props = props;
  const all = new BranchCanopy();
  all.init(null, cx);
  set(all.part);
  return all.render(cx);
}

/** [name, where it is, when to use it, what it looks like]. */
const PARTS = (t, color) => {
  const text = (words, tone) => div().text_size(TEXT.control).text_color(tone).child(words),
    typed = InputState.new({ value: "AB-12-one-menu" }),
    empty = InputState.new({ placeholder: "Branch name" });
  const job = { kind: "create", state: "running", steps: ["Getting the latest", "Checking out the files"], times: [1000, 4000] };
  return [
    ["Logo", "logo.js", "In the top left corner; without its name in a narrow window", line(logo(28.8, t, true), logo(28.8, t), logo(48, t))],
    [
      "Colors that mean something",
      "colors.js",
      "By role, never by hue",
      line(
        ...Object.keys(ROLES).map(role => chip(role, t[role], t)),
        h_flex()
          .h(18)
          .px(SPACE.close)
          .rounded(ROUND.chip)
          .bg(INK.holdFill)
          .border_1()
          .border_color(INK.holdLine)
          .text_size(TEXT.badge)
          .text_color(INK.hold)
          .child("hold"),
      ),
    ],
    [
      "Colors of worktrees",
      "colors.js",
      "To tell worktrees apart, nothing else",
      line(...worktreeColors(state.shared.get("canopy.config")).map(c => dot(c, 18))),
    ],
    [
      "Text",
      "sizes.js",
      "body for sentences, control for what you press",
      stack(...Object.entries(TEXT).map(([name, size]) => div().text_size(size).text_color(t.foreground).child(`${name} ${size}`))),
    ],
    [
      "Button",
      "button.js",
      "One main button in a dialog",
      stack(
        line(
          button("a", "Create worktree", "main", t, none),
          button("b", "Cancel", "quiet", t, none),
          button("c", "Stop", "danger", t, none),
          button("d", "Remove worktree", "destroy", t, none),
          button("e", "Ask Claude to fix", "soft", t, none, { color: INK.claude }),
          button("hold", "Put on hold", "hold", t, none),
        ),
        line(
          button("f", "Not yet", "main", t, none, { on: false, tip: "Why not" }),
          button("g", "Pushing…", "main", t, none, { busy: true }),
          button("h", "Compact", "quiet", t, none, { size: "compact" }),
          button("i", "Sign in", "main", t, none, { size: "compact", after: "mods/canopy/external.svg" }),
        ),
      ),
    ],
    [
      "Icon button, ×, Other options",
      "button.js",
      "Always with a tooltip",
      line(
        iconButton("j", "mods/canopy/eye.svg", "Show it again", t, none),
        closeX("k", 26, "Close", t, none),
        otherOptions(
          "l",
          [
            { id: "m", text: "Run all tests", fn: none },
            { id: "n", text: "Stop", fn: none, danger: true },
          ],
          false,
          none,
          t,
        ),
      ),
    ],
    [
      "Option, tab",
      "button.js",
      "One of several",
      stack(
        line(option("o", "Jira", true, t.accent, t, none), option("p", "GitHub Issues", false, t.accent, t, none)),
        line(tab("q", "Undo a request", true, color, t, none), tab("r", "Past chats", false, color, t, none)),
      ),
    ],
    [
      "Chip, badge, dot",
      "chip.js",
      "Says something, can't be pressed",
      line(
        chip("Checks pass", t.positive, t),
        chip("Draft", t.muted, t),
        strongChip("Assigned to you", t),
        h_flex()
          .relative()
          .w(40)
          .h(32)
          .rounded(ROUND.card)
          .border_1()
          .border_color(t.input)
          .child(badge(3, t.warning, t.popover, t)),
        dot(color),
        dot(t.positive),
      ),
    ],
    [
      "Text field",
      "field.js",
      "Blue while you type in it",
      stack(
        labeled("Branch", field("s", typed, true, t), t, "It starts from the latest main branch"),
        field("u", empty, false, t),
        area("v", TextareaState.new({ placeholder: "What it does and why" }), false, t).h(64),
      ),
    ],
    [
      "Switch, tick",
      "toggle.js",
      "A switch counts at once, a tick with the dialog's button",
      stack(
        line(toggle(true, t), toggle(false, t), tick(true, t.accent, t), tick(false, t.accent, t)),
        check("w", true, "Discard 2 uncommitted files", "There is no other copy, and this can't be undone", t.negative, t, none),
      ),
    ],
    [
      "Row, tile, heading",
      "row.js",
      "A thing, and a line about it",
      stack(
        heading("Stays", t.positive),
        item("git-branch", t.positive, "The local branch", "With 2 commits that aren't on GitHub", t),
        line(tile("folder", t.negative), tile("mods/canopy/hand.svg", INK.hold, { size: 36, fill: INK.holdFill, line: INK.holdLine })),
      ),
    ],
    [
      "Notices",
      "notice.js",
      "Looking, empty, wrong, locked",
      stack(looking("Reading the ticket…", t), nothing("Nobody waits for your review", t), wrong("GitHub didn't answer. Try it again.", t), locked(t)),
    ],
    ["Timeline", "steps.js", "What takes more than a moment", steps(job, t)],
    [
      "Dialog",
      "dialog.js",
      "In the color of the worktree it is about",
      sheet(
        { close: none },
        {
          id: "x",
          mark: "mods/canopy/flask.svg",
          title: "Tests",
          w: { branch: "AB-12-one-menu" },
          color,
          rows: text("What it is about", t.muted),
          foot: h_flex()
            .justify_end()
            .child(button("y", "Cancel", "quiet", t, none))
            .child(button("z", "Run tests", "main", t, none)),
        },
        t,
      ),
    ],
    [
      "Menu",
      "menu.js",
      "Drops out from under the header",
      div()
        .relative()
        .h(440)
        .overflow_hidden()
        .child(
          div()
            .absolute()
            .left(0)
            .right(0)
            .top(-49)
            .h(500)
            .child(
              part({ part: "menu", path: "/shop/AB-12-one-menu", x: 0 }, m => {
                m.down = true;
                m.shown = 9;
                m.at = 1;
              }),
            ),
        ),
    ],
  ];
};

/** The header, and then every part, as they are in PARTS. */
export const everything = (settings, t) => [
  [
    "Header",
    "strip.js",
    "",
    part({ part: "strip" }, s => {
      s.width = 1200;
    }),
  ],
  ...PARTS(t, worktreeColors(settings)[0]),
];

/** What has to be read on what, and how well that goes: at least 4.5 for text, 3 for icons and for the edge of what you type in. */
export function contrasts(t) {
  const grounds = ["popover", "background", "chrome", "raised", "selected"],
    least = ink => Math.min(...grounds.map(ground => contrast(t[ink], t[ground])));
  return [
    ...["foreground", "muted", "dim"].map(ink => [ink, "every ground", least(ink), 4.5]),
    ...Object.keys(ROLES)
      .filter(r => r !== "neutral")
      .map(r => [r, "a dialog", contrast(t[r], t.popover), 4.5]),
    ["solid_foreground", "the main button", contrast(t.solid_foreground, t.solid), 4.5],
    ["chrome", "the last yes", contrast(t.chrome, t.negative), 4.5],
    ["outline", "a dialog", contrast(t.outline, t.popover), 3],
    ["hold", "its yellow", contrast(INK.hold, over(INK.holdFill, t.chrome)), 4.5],
  ].map(([ink, ground, ratio, needs]) => ({ ink, ground, ratio, needs }));
}
/** [name, settings, theme] of every look, and calls `each` while it is worn. */
export function looks(each) {
  return LOOKS.map(([name, settings]) => {
    const file = JSON.parse(read(`../mods/canopy/${THEMES[settings.theme].file}`));
    state.theme = themeFrom(settings.palette ? themeWith(file, settings.palette) : file);
    sample(settings);
    wear(settings);
    dress(theme());
    return each(name, settings, theme());
  });
}

const css =
  "*{box-sizing:border-box;border:0 solid}body{margin:0;font-family:Inter,system-ui,sans-serif;background:#101216;color:#D7DAE0}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(460px,1fr))}header{padding:24px;font-size:14px;line-height:1.5}h1{font-size:20px;margin:0 0 4px}section{padding:24px}section>h2{font-size:18px;margin:0 0 16px}h3{font-size:12px;margin:24px 0 8px;font-weight:600}h3 span{font-weight:400;opacity:.75}table{font-size:12px;border-spacing:0 2px}td{padding-right:16px}.strip{overflow-x:auto}";
export function page() {
  const all = looks((name, settings, t) => {
    const [strip, ...drawn] = everything(settings, t),
      parts = drawn.map(([title, file, use, drawn]) => `<h3>${title} <span>${file} · ${use}</span></h3>\n${drawn.html()}`).join("\n");
    const rows = contrasts(t)
      .map(({ ink, ground, ratio, needs }) => `<tr><td>${ink} on ${ground}</td><td>${ratio.toFixed(1)}</td><td>needs ${needs}</td></tr>`)
      .join("");
    return `<section style="background:${t.popover};color:${t.foreground}"><h2>${name}</h2>\n<div class="strip"><div style="width:1200px;height:49px">${strip[3].html()}</div></div>\n${parts}\n<h3>Contrast</h3>\n<table>${rows}</table></section>`;
  });
  wear(undefined);
  return `<!doctype html>\n<!-- Written by design/components.mjs from the code in mods/canopy/. Don't edit it: change the component, and run that again. -->\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>BranchCanopy's components</title><style>${css}</style></head><body>\n<header><h1>BranchCanopy's components</h1>Drawn from the code in <code>mods/canopy/</code>, in every theme and in a palette of your own. When to use which is in <code>design/README.md</code>.</header>\n<main>${all.join("\n")}</main></body></html>\n`;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(new URL("components.html", import.meta.url), page());
