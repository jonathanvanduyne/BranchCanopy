#!/bin/sh
# Claude Code runs this before each command (see settings.json beside this folder). It stops `gh pr create` until the pr-ready skill has gone over
# exactly this commit. A reminder, not a lock: GitHub's website and other tools go past it.
grep -Eq '("|[;&|(]|\\n)[[:space:]]*([A-Za-z_]+=[^[:space:]]*[[:space:]]+)*gh[[:space:]]+pr[[:space:]]+create' || exit 0
here=$(git rev-parse HEAD 2>/dev/null) || exit 0 # no repository: gh says so itself
mark=$(git rev-parse --git-dir)/pr-ready
[ "$(cat "$mark" 2>/dev/null)" = "$here" ] && exit 0
cat >&2 <<'WHY'
This commit wasn't made ready for a pull request yet. Run the pr-ready skill, then open it again.
No such skill here? Then do its steps: if the UI changed, look at it on screen and improve it once. Review the code for mistakes, for what could be simpler, and for security, and fix what you find. Run the tests.
When that is done for the newest commit, mark it: git rev-parse HEAD > "$(git rev-parse --git-dir)/pr-ready"
WHY
exit 2
