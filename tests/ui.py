"""Opens the real Herdr with BranchCanopy in it, and uses it by mouse and keyboard: `ui.py <folder for the pictures>`. Linux only.

The other tests draw the window without Herdr. What they can't see is what this one is for: a click that does nothing because its dialog closed too early, a key
that goes to the wrong place, a part that doesn't come up. It says what happened from what BranchCanopy keeps, from the AI tool that was started, and from
whether the picture changed. The pictures are kept, to look at.

It needs Xvfb, openbox, xdotool and ImageMagick, and Herdr as get_herdr.py brings it: CANOPY_HERDR and CANOPY_HC.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
WIDE, HIGH, TITLE = 1600, 940, 40  # the window, and how much of the screen's top its title bar may take
SHOWN = ":87"


def until(what, look, seconds=40):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        found = look()
        if found:
            return found
        time.sleep(0.3)
    raise SystemExit(f"FAILED: {what}")


class Window:
    def __init__(self, home, pictures):
        self.home, self.pictures, self.running, self.shots = home, pictures, [], 0
        self.app = home / "app"
        given = {k: v for k, v in os.environ.items() if not k.startswith(("GIT_", "GITHUB_", "WAYLAND"))}
        self.env = {**given, "HOME": str(home), "HERDR_APP_HOME": str(self.app), "HERDR_APP_NO_UPDATE": "1", "XDG_RUNTIME_DIR": str(home / "run"), "DISPLAY": SHOWN, "SHELL": "/bin/bash",
                    "PATH": f"{home / 'bin'}:{given['PATH']}", "GIT_CONFIG_NOSYSTEM": "1", "LIBGL_ALWAYS_SOFTWARE": "1", "LANG": "C.UTF-8"}

    def do(self, *args, **more):
        return subprocess.run([str(a) for a in args], env=self.env, check=True, capture_output=True, text=True, **more).stdout.strip()

    def start(self, *args):
        with open(self.home / "herdr.log", "a") as log:
            self.running.append(subprocess.Popen([str(a) for a in args], env=self.env, stdout=log, stderr=log, start_new_session=True))

    def stop(self):
        for p in reversed(self.running):
            p.terminate()
        for p in self.running:
            try:
                p.wait(10)
            except subprocess.TimeoutExpired:
                p.kill()

    # --- a made-up project ---

    def project(self):
        """Three worktrees: one is on hold."""
        code, remote = self.home / "code" / "moon-zoo", self.home / "remote.git"
        git = lambda *a, cwd=code: self.do("git", *a, cwd=cwd)
        for folder in (self.home / "code", self.home / "bin", self.app / "mods"):
            folder.mkdir(parents=True)
        (self.home / "run").mkdir(mode=0o700)
        (self.home / ".gitconfig").write_text("[user]\n name = Robin Vega\n email = robin@example.com\n[init]\n defaultBranch = main\n")
        git("init", "-q", "--bare", remote, cwd=self.home)
        git("clone", "-q", remote, code, cwd=self.home)
        (code / "README.md").write_text("# Moon Zoo\n")
        git("add", "-A"), git("commit", "-qm", "Open the zoo"), git("push", "-q", "-u", "origin", "main"), git("remote", "set-head", "origin", "main")
        for name in (".bashrc", ".bash_profile"):  # the terminals in the window begin with these, and may set a PATH of their own
            (self.home / name).write_text(f'export PATH="{self.home}/bin:$PATH"\n')
        self.trees = {}
        for name in ("penguin-disco", "sloth-express", "whale-karaoke"):
            self.trees[name] = self.home / ".herdr" / "worktrees" / "moon-zoo" / name
            git("worktree", "add", "-q", "-b", name, self.trees[name], "main")
            (self.trees[name] / "notes.md").write_text(name)
        self.tool("gh", "exit 1")
        # It notes where it was started, and then waits like a chat does.
        self.tool("claude", f'case "$*" in *--version*) echo "2.1.0 (Claude Code)"; exit;; *status*) echo "{{}}"; exit;; esac\n[ -t 1 ] || exit 0\npwd >> "{self.home}/started"\necho "Moon Zoo"; exec sleep 600')
        self.tool("hc", f'exec "{os.environ["CANOPY_HC"]}" "$@"')
        self.app.joinpath("canopy.json").write_text(json.dumps({"repos": [str(code)], "agent": ["claude"], "tickets": "none", "host": "github",
            "tests": {str(code): [{"folder": "", "command": "echo 'notes.md:1:1: error: too quiet for a zoo'; exit 1"}]}}))
        held = str(self.trees["whale-karaoke"])
        self.app.joinpath("shared.json").write_text(json.dumps({"frame.welcomed": "skipped", "canopy.aside": {held: {"branch": "whale-karaoke", "aside": True}}}))

    def tool(self, name, lines):
        file = self.home / "bin" / name
        file.write_text(f"#!/bin/bash\n{lines}\n")
        file.chmod(0o755)

    # --- the window ---

    def open(self):
        self.start("Xvfb", SHOWN, "-screen", "0", f"{WIDE}x{HIGH + TITLE}x24")
        until("a screen", lambda: Path(f"/tmp/.X11-unix/X{SHOWN[1:]}").exists())
        self.start("openbox")
        self.do(sys.executable, "install.py", cwd=HERE)
        self.start(os.environ["CANOPY_HERDR"])
        found = lambda: subprocess.run(["xdotool", "search", "--name", "^Herdr$"], env=self.env, capture_output=True, text=True).stdout.split()
        self.id = until("Herdr's window", found, 90)[0]
        self.do("xdotool", "windowsize", "--sync", self.id, WIDE, HIGH, "windowmove", self.id, 0, 0)
        self.do(os.environ["CANOPY_HERDR"], "do", "layout.switch", "--name", "BranchCanopy")
        until("the worktrees", lambda: self.kept("canopy.local"), 60)
        time.sleep(4)

    def kept(self, key):
        """What BranchCanopy keeps under this name. Herdr may be writing the file right now."""
        try:
            return json.loads((self.app / "shared.json").read_text()).get(key)
        except (OSError, ValueError):
            return None

    def click(self, x, y):
        """From the window's left, or from its right when x is negative."""
        self.do("xdotool", "mousemove", "--window", self.id, x if x >= 0 else WIDE + x, y)
        time.sleep(0.3)
        self.do("xdotool", "click", 1)

    def drag(self, start, end, name):
        """With the mouse, as a hand would: it goes there in steps, and rests before it lets go."""
        move = lambda x, y: self.do("xdotool", "mousemove", "--window", self.id, int(x), int(y))
        move(*start)
        time.sleep(0.5)
        self.do("xdotool", "mousedown", 1)
        for i in range(1, 21):
            move(*(a + (b - a) * i / 20 for a, b in zip(start, end)))
            time.sleep(0.03)
        time.sleep(1)
        self.look(name)
        self.do("xdotool", "mouseup", 1)

    def key(self, *keys):
        for key in keys:
            self.do("xdotool", "key", key)
            time.sleep(0.2)

    def look(self, name):
        """A picture of the window, once it stands still."""
        self.shots += 1
        file = self.pictures / f"{self.shots}-{name}.png"
        before = None
        for _ in range(20):
            self.do("import", "-window", "root", file)
            now = self.do("convert", file, "-crop", f"{WIDE}x{HIGH - 60}+0+60", "-depth", "8", "gray:-", errors="replace")
            if now == before:
                break
            before = now
            time.sleep(0.4)
        return file

    def differ(self, a, b):
        """How many of the picture's points are clearly others."""
        r = subprocess.run(["compare", "-metric", "AE", "-fuzz", "4%", str(a), str(b), "null:"], env=self.env, capture_output=True, text=True)
        return float(r.stderr.split()[0])


    def closed(self, dialog, name, else_):
        """Waits until the dialog in this picture is gone. Behind a dialog everything is dimmed, so nearly the whole window changes then. A look at how the
        window was before wouldn't do: something in it may have been loading still."""
        for _ in range(12):
            changed = self.differ(dialog, now := self.look(name))
            if changed > WIDE * HIGH / 2:
                return
            time.sleep(0.5)
        raise SystemExit(f"FAILED: {else_}. Only {changed:.0f} points of {now.name} are others than in {dialog.name}")


def used(w):
    """Everything that is tried, in the order that a person might."""
    said = lambda what: print("ok", what, flush=True)
    colors = int(w.do("identify", "-format", "%k", first := w.look("open")))
    if colors < 50:
        raise SystemExit(f"FAILED: the window is empty, with {colors} colors in it")
    said("the window draws")

    w.click(-24, 24)
    settings = w.look("settings")
    if w.differ(first, settings) < 50000:
        raise SystemExit("FAILED: the settings don't open")
    said("the settings open")
    w.key("Escape")
    w.closed(settings, "settings-closed", "Escape doesn't close the settings")

    w.click(-94, 24)
    held = w.look("on-hold")
    if w.differ(first, held) < 50000:
        raise SystemExit("FAILED: the list of worktrees on hold doesn't open")
    w.key("Tab", "Tab", "Tab")  # it has two buttons, the × and Return to header: one step further would be outside
    w.key("Escape")
    w.closed(held, "on-hold-closed", "Tab leaves a dialog, and then Escape doesn't close it")
    said("Tab stays in a dialog, and Escape closes it")

    w.click(-94, 24)
    w.look("on-hold-again")
    w.key("Tab", "Tab", "Return")  # the ×, then Return to header
    until("Return to header, by keyboard", lambda: w.kept("canopy.aside") == {})
    said("a button does what it says when Enter presses it")
    w.key("Escape")

    started = lambda name: lambda: str(w.trees[name]) in (w.home / "started").read_text().split("\n") if (w.home / "started").exists() else False
    time.sleep(1)
    w.click(FIRST_CARD, 24)
    until("a click on a card starts the AI tool in its worktree", started("penguin-disco"))
    until("the worktree is open", lambda: w.kept("canopy.job") is None, 60)
    w.look("worktree")
    said("a click on a card opens its worktree")

    chats = (w.home / "started").read_text()
    top = 10 + (WIDE - 30) // 5  # the middle of the left column, which has two fifths
    w.drag((top, 65), (WIDE - 300, 150), "dragging")
    places = lambda: [[n["id"] for p in c["children"] if p["id"].startswith("place-") for n in p["children"]] for c in next(d for d in next(d for d in json.loads(
        (w.app / "layouts" / "BranchCanopy.json").read_text())["children"] if d["id"] == "desk")["children"] if d["id"] == "islands")["children"] if c["id"].startswith("col-")]
    until("the summary is above the files", lambda: places() == [["chat-column"], ["updates-island", "code-island"]])
    w.look("dragged")
    time.sleep(3)
    if (w.home / "started").read_text() != chats:
        raise SystemExit("FAILED: the chat started again when an island moved")
    said("an island goes where you drag it, and the chat goes on")

    command = lambda words: (w.key("ctrl+shift+p"), time.sleep(1), w.do("xdotool", "type", words), time.sleep(1), w.key("Return"))
    command("Show or hide Checks")
    until("the checks are below the files", lambda: places() == [["chat-column"], ["updates-island", "code-island", "checks"]])
    command("Check this worktree")
    ran = lambda: (w.kept("canopy.tests") or {}).get(str(w.trees["penguin-disco"])) or {}
    until("the checks ran", lambda: ran().get("state") == "failed")
    if [(f["file"], f["line"]) for f in ran()["failures"]] != [("notes.md", 1)]:
        raise SystemExit(f"FAILED: the checks found {ran()['failures']}")
    w.look("checks")
    said("the checks say what is wrong, and where")

    wrong = w.kept("canopy.errors")
    if wrong:
        raise SystemExit(f"FAILED: BranchCanopy reported {json.dumps(wrong)[:2000]}")
    said("nothing went wrong on the way")


FIRST_CARD = 490

if __name__ == "__main__":
    pictures = Path(sys.argv[1]).resolve()
    pictures.mkdir(parents=True, exist_ok=True)
    home = Path(tempfile.mkdtemp(prefix="canopy-ui-"))
    window = Window(home, pictures)
    try:
        window.project()
        window.open()
        used(window)
    finally:
        try:
            window.look("last")
        except Exception:
            pass
        window.stop()
        subprocess.run(["pkill", "-f", str(home)])
        shutil.copy(home / "herdr.log", pictures / "herdr.log") if (home / "herdr.log").exists() else None
        shutil.rmtree(home, ignore_errors=True)
