"""Opens a file in your own editor, at a line: ide.py open <settings> <worktree> <path> <line>. Prints {} once the editor was started."""
import json
import os
import re
import subprocess
import sys

import settings
import system

AT_LINE = ["$FILE:$LINE"]
GO_TO = ["$FOLDER", "--goto", "$FILE:$LINE"]  # with its folder, so that the file opens in the window of its own worktree
JETBRAINS = ["--line", "$LINE", "$FILE"]


def jetbrains(name, command, app):
    """One of JetBrains' editors. On a Mac, its program passes the file on to a running window only if `open` starts it."""
    return {"name": name, "command": command, "args": JETBRAINS, "bundle": app, "windows": [f"JetBrains/{app}/bin/{command}64", f"{app}/bin/{command}64"]}


# The editors in the settings (mods/canopy/defaults.js has the same). `command` is what it's called on the PATH, `inside` the same program inside its app, which is there
# even if you never installed the command. `windows`: where its installer puts it, within the folder for programs, without its ending.
EDITORS = {
    "vscode": {"name": "VS Code", "command": "code", "args": GO_TO, "inside": "Visual Studio Code.app/Contents/Resources/app/bin/code",
               "windows": ["Microsoft VS Code/Code"]},
    "cursor": {"name": "Cursor", "command": "cursor", "args": GO_TO, "inside": "Cursor.app/Contents/Resources/app/bin/cursor", "windows": ["cursor/Cursor"]},
    "zed": {"name": "Zed", "command": "zed", "args": ["$FOLDER", *AT_LINE], "inside": "Zed.app/Contents/MacOS/cli"},
    "sublime": {"name": "Sublime Text", "command": "subl", "args": AT_LINE, "inside": "Sublime Text.app/Contents/SharedSupport/bin/subl", "windows": ["Sublime Text/subl"]},
    "idea": jetbrains("IntelliJ IDEA", "idea", "IntelliJ IDEA*"),
    "pycharm": jetbrains("PyCharm", "pycharm", "PyCharm*"),
    "webstorm": jetbrains("WebStorm", "webstorm", "WebStorm*"),
    "xcode": {"name": "Xcode", "command": "xed", "args": JETBRAINS},
}


def starter(editor):
    """What starts an editor on this computer, as the start of a command, or None if it isn't here."""
    return system.app(editor["command"], editor.get("inside"), editor.get("bundle"), editor.get("windows", ()))


def here():
    """{editor: whether it's on this computer}, without those that were never made for it."""
    return {name: bool(starter(editor)) for name, editor in EDITORS.items() if name != "xcode" or system.HAS_XCODE}


def command(cfg, folder, file, line):
    """The whole command that opens a file."""
    chosen = cfg.get("editor", "vscode")
    if chosen == "other":
        try:
            start, args = [], system.words(cfg.get("editor_command") or "")
        except ValueError:
            raise SystemExit("A quote in your editor's command is never closed")
        if not args:
            raise SystemExit("Type your editor's command in the settings, under Look")
        if not any("$FILE" in a for a in args):
            args.append("$FILE")
    elif chosen in EDITORS:
        start, args = starter(EDITORS[chosen]), EDITORS[chosen]["args"]
        if not start:
            raise SystemExit(f"{EDITORS[chosen]['name']} wasn't found on this computer. You can choose another editor in the settings, under Look")
    else:
        raise SystemExit(f"The settings name an editor that BranchCanopy doesn't know: {chosen}")
    values = {"$FILE": file, "$FOLDER": folder, "$LINE": str(line)}
    return start + [re.sub(r"\$(FILE|FOLDER|LINE)\b", lambda found: values[found[0]], a) for a in args]


def open_file(cfg, folder, path, line):
    folder = os.path.realpath(folder)
    file = os.path.realpath(os.path.join(folder, path))
    if not file.startswith(os.path.join(folder, "")):
        raise SystemExit("That file is outside of its worktree")
    if not os.path.isfile(file):
        raise SystemExit("That file isn't there anymore")
    args = command(cfg, folder, file, max(1, int(line)))
    try:
        started = system.launch(args, folder)
    except (OSError, RuntimeError):
        raise SystemExit(f"{args[0]} couldn't be started")
    try:
        code = started.wait(3)
    except subprocess.TimeoutExpired:
        return {}  # some editors keep their command running for as long as they are open
    if code:
        raise SystemExit(f"{os.path.basename(args[0])} ended with an error ({code}) and may not have opened the file")
    return {}


def main():
    print(json.dumps(open_file(settings.config(sys.argv[2]), *sys.argv[3:])))


if __name__ == "__main__":
    main()
