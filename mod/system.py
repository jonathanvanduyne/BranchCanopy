"""Everything BranchCanopy does differently on macOS, Linux and Windows. The other files ask this one, and a test keeps it that way. Python 3.9 stdlib only.

It is imported by what runs every few seconds: what only some calls need is imported where it is used.
"""
import os
import re
import signal
import subprocess
import sys
import time
from pathlib import Path

WINDOWS, MAC = os.name == "nt", sys.platform == "darwin"
HAS_XCODE = MAC
KEEPS_WINDOW = MAC  # Terminal shows a window's text after its program ended; the others close it
PYTHON = [sys.executable, "-X", "utf8"]  # utf8: Windows would read and print in a code page of its own
PROJECT_PYTHON, VENV = ("python", ".venv/Scripts") if WINDOWS else ("python3", ".venv/bin")  # as a project's own commands name them
HANGUP = getattr(signal, "SIGHUP", None)  # what a closing terminal sends. Windows has no such thing: there BranchCanopy presses Ctrl+C first (close.js)


# --- how it looks ---------------------------------------------------------------------


def looks():
    """{dark, still}: whether the system is dark, and whether it is set to move as little as possible. What can't be told is None."""
    def said(*args):
        try:
            r = run(list(args), timeout=10)
            return r.stdout.strip() if r.returncode == 0 else None
        except (OSError, subprocess.TimeoutExpired):
            return None
    if MAC:
        return {"dark": said("defaults", "read", "-g", "AppleInterfaceStyle") == "Dark", "still": said("defaults", "read", "com.apple.universalaccess", "reduceMotion") == "1"}
    if WINDOWS:
        import ctypes
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as key:
                dark = winreg.QueryValueEx(key, "AppsUseLightTheme")[0] == 0
        except OSError:
            dark = None
        moves = ctypes.c_int(1)
        ctypes.windll.user32.SystemParametersInfoW(0x1042, 0, ctypes.byref(moves), 0)  # SPI_GETCLIENTAREAANIMATION
        return {"dark": dark, "still": not moves.value}
    scheme, animations = (said("gsettings", "get", "org.gnome.desktop.interface", k) for k in ("color-scheme", "enable-animations"))
    return {"dark": "dark" in scheme if scheme else None, "still": animations == "false"}


# --- programs -------------------------------------------------------------------------

found = {}


def find(name):
    """Where a program is, or None. Never the current folder, where Windows looks first: that may be a repository with a git.exe in it."""
    key = name, os.environ.get("PATH")
    if not found.get(key):  # only what is there gets remembered: the rest may be installed meanwhile
        found[key] = look_for(name)
    return found[key]


def look_for(name):
    if not WINDOWS or os.path.dirname(name):
        import shutil
        return shutil.which(name)
    names = [name] if name.lower().endswith((".exe", ".cmd", ".bat")) else [name + end for end in (".exe", ".cmd", ".bat")]
    folders = [f.strip('"') for f in os.environ.get("PATH", "").split(os.pathsep)]
    return next((at for f in folders if os.path.isabs(f) for at in (os.path.join(f, n) for n in names) if os.path.isfile(at)), None)


def program(args):
    """A command as this system can start it. On Windows, tools from npm and the Azure CLI are .cmd files: those need their full name, and cmd.exe would
    act on some characters in their arguments, so such arguments are refused."""
    if not WINDOWS:
        return list(args)
    at = find(args[0])
    if not at:
        raise FileNotFoundError(f"{args[0]} isn't installed")
    if at.lower().endswith((".cmd", ".bat")) and any(re.search(r'[&|<>^%!"\r\n]', a) for a in args[1:]):
        raise RuntimeError(f"{args[0]} can't be given this text, because it was installed through npm. Install it from its own page instead")
    return [at, *args[1:]]


def program_name(path):
    """What a command starts: "claude" for /usr/local/bin/claude and for C:\\Tools\\claude.exe."""
    return re.sub(r"\.(exe|cmd|bat)$", "", re.split(r"[\\/]", path)[-1], flags=re.I)


def words(command):
    """A command line that somebody typed, as its arguments. On Windows, \\ belongs to a path."""
    import shlex
    how = shlex.shlex(command, posix=True, punctuation_chars=False)
    how.whitespace_split, how.commenters = True, ""
    if WINDOWS:
        how.escape = ""
    return list(how)


def run(args, **more):
    """subprocess.run with what every call here wants: its output as text, and nothing to read unless `input` is given."""
    args, how = program(args), {"stdout": subprocess.PIPE, "stderr": subprocess.PIPE, "encoding": "utf-8", "errors": "replace", **({} if "input" in more else {"stdin": subprocess.DEVNULL}), **more}
    if not WINDOWS or not how.get("timeout"):
        return subprocess.run(args, **how)
    # There a timeout would only end the program itself, and go on waiting for the ones it started: tools from npm are a cmd.exe that starts another.
    seconds, given = how.pop("timeout"), how.pop("input", None)
    with subprocess.Popen(args, **how, **({} if given is None else {"stdin": subprocess.PIPE})) as p:
        try:
            out, err = p.communicate(given, seconds)
        except subprocess.TimeoutExpired:
            end_tree(p)
            raise
    return subprocess.CompletedProcess(args, p.returncode, out, err)


def end_group(process):
    """Ends a program started `apart`, and everything it started: asked first, then for good. False on Windows: there it is `end_tree`."""
    if WINDOWS:
        return False
    import signal
    for how, seconds in ((signal.SIGTERM, 3), (signal.SIGKILL, 3)):
        try:
            os.killpg(process.pid, how)
            process.wait(seconds)
        except (ProcessLookupError, PermissionError):
            break
        except subprocess.TimeoutExpired:
            continue
    return True


def start_apart(args, **more):
    """Starts a program `apart`. Returns it, and what ends it with everything that it started, also what goes on after it."""
    how = {**apart(), **more}
    if WINDOWS:
        how["creationflags"] |= 0x4  # CREATE_SUSPENDED: nothing it starts may get away before it is in the job
    p = subprocess.Popen(args, **how)
    job = Job(p) if WINDOWS else None

    def end():
        if job:
            job.end()
        if not end_group(p) and p.poll() is None:
            end_tree(p)
    return p, end


class Stopped(Exception):
    """You didn't want to wait for it any longer."""


def run_until(args, stop, cwd, timeout):
    """`run` for something slow: as soon as `stop()` is True it is ended, with everything that it started, and Stopped is raised."""
    if stop():
        raise Stopped
    until, args = time.monotonic() + timeout, program(args)
    p, end = start_apart(args, cwd=cwd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, encoding="utf-8", errors="replace")
    try:
        while True:
            try:
                out, err = p.communicate(timeout=0.2)
                return subprocess.CompletedProcess(args, p.returncode, out, err)
            except subprocess.TimeoutExpired:
                if stop():
                    raise Stopped
                if time.monotonic() > until:
                    raise subprocess.TimeoutExpired(args, timeout)
    except BaseException:
        end()
        try:
            p.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            pass
        raise


class Job:
    """Everything that a program on Windows starts, to end it together. `end_tree` can't find all of it: what Git's own shell runs has no parent there. Takes a
    program that was started suspended, and lets it go."""
    def __init__(self, process):
        import ctypes
        from ctypes import wintypes as w
        self.api = ctypes.WinDLL("kernel32", use_last_error=True)
        self.api.CreateJobObjectW.restype, self.api.CreateJobObjectW.argtypes = w.HANDLE, [w.LPVOID, w.LPCWSTR]
        self.api.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
        self.api.TerminateJobObject.argtypes = [w.HANDLE, w.UINT]
        ntdll = ctypes.WinDLL("ntdll")
        ntdll.NtResumeProcess.argtypes = [w.HANDLE]
        handle = int(process._handle)
        try:
            self.handle = self.api.CreateJobObjectW(None, None)
            if self.handle:
                self.api.AssignProcessToJobObject(self.handle, handle)
        finally:
            ntdll.NtResumeProcess(handle)

    def end(self):
        if self.handle:
            self.api.TerminateJobObject(self.handle, 1)


def end_tree(process):
    """Ends a program on Windows and everything it started."""
    subprocess.run([os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "taskkill.exe"), "/F", "/T", "/PID", str(process.pid)], stdin=subprocess.DEVNULL, capture_output=True)
    process.kill()


def call(args, **more):
    """Runs a program that talks to the terminal itself. Returns its exit code."""
    return subprocess.call(program(args), **more)


def works(args, timeout=20):
    """Whether a command says yes, by its exit code."""
    try:
        return run(args, timeout=timeout).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def wait(child):
    """Waits for a program to end. On Windows, Ctrl+C is only noticed between two steps."""
    while WINDOWS and child.poll() is None:
        time.sleep(0.1)
    return child.wait()


class Late(Exception):
    """It wasn't done in time."""


def together(calls, seconds=None, most=8):
    """Runs functions side by side. For each, in their order: what it returned, or the exception it raised. What isn't done after `seconds` is given up, with
    Late as its answer: these threads don't keep the program from ending. (concurrent.futures would, and takes longer to load than git takes to answer.)"""
    import threading
    calls, end = list(calls), None if seconds is None else time.monotonic() + seconds
    out, left = [Late()] * len(calls), iter(range(len(calls)))

    def work():
        for i in left:
            if end and time.monotonic() > end:
                return
            try:
                out[i] = calls[i]()
            except Exception as e:
                out[i] = e
    threads = [threading.Thread(target=work, daemon=True) for _ in range(min(most, len(calls)))]
    for t in threads:
        t.start()
    for t in threads:
        t.join(end and max(0, end - time.monotonic()))
    return list(out)


def impostor(folder, name):
    """A file in this folder that would run in place of Node.js if the tool `name` were started there, or None. Tools from npm are .cmd files on Windows, and
    cmd.exe looks for the `node` they need in the current folder first: a branch somebody else wrote could bring its own."""
    at = find(name) if WINDOWS else None
    if not at or not at.lower().endswith((".cmd", ".bat")) or os.path.isfile(os.path.join(os.path.dirname(at), "node.exe")):  # beside the tool wins
        return None
    ends = os.environ.get("PATHEXT", ".COM;.EXE;.BAT;.CMD;.JS").lower().split(";")
    try:
        return next((f for f in os.listdir(folder) if f.lower().startswith("node.") and f.lower()[4:] in ends), None)
    except OSError:
        return None


def git_shell(name="bash"):
    """Git for Windows' own bash or sh. Not the one on the PATH: System32's bash.exe is WSL, another computer as far as your files are concerned."""
    git = find("git")
    for folder in Path(git).parents if git else ():
        if (folder / "bin" / f"{name}.exe").is_file():
            return str(folder / "bin" / f"{name}.exe")
    if git:  # a shim, somewhere else entirely
        for folder in Path(run([git, "--exec-path"]).stdout.strip()).parents:
            if (folder / "bin" / f"{name}.exe").is_file():
                return str(folder / "bin" / f"{name}.exe")
    raise RuntimeError("Git Bash wasn't found. Install Git for Windows: https://git-scm.com/download/win")


def script_shell():
    """What runs the few lines of shell in the .js files."""
    return git_shell("sh") if WINDOWS else "/bin/sh"


def login_shell():
    return os.environ.get("SHELL") or ("/bin/zsh" if MAC else "/bin/sh")


def shell(command):
    """Runs a command line the way your own terminal would. The same syntax everywhere: on Windows it is Git Bash."""
    if not WINDOWS:
        return [login_shell(), "-lc", command]
    # The space makes Windows quote it: Git Bash would take an unquoted * for the names of files. And it makes \ of \\, except before a " (as in pulls.js).
    return [git_shell(), "-lc", " " + re.sub(r'\\+(?![\\"])', lambda m: 2 * m[0], command)]


def apart():
    """For subprocess: a program that Ctrl+C in this terminal, or closing it, doesn't end."""
    return {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW} if WINDOWS else {"start_new_session": True}


def launch(args, folder):
    """Starts a program with a window of its own, which stays when this one ends."""
    return subprocess.Popen(program(args), cwd=folder, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **apart())


# --- where programs are ---------------------------------------------------------------

def python():
    """The Python that BranchCanopy keeps using (install.py). Apple's on a Mac: Homebrew's moves with every update. Never one of a virtual environment."""
    return "/usr/bin/python3" if MAC else getattr(sys, "_base_executable", None) or sys.executable


def herdr():
    """The Herdr app's command, or None. Its installer may have put it where only new terminals look."""
    folder = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Programs", "herdr-app") if WINDOWS else os.path.expanduser("~/.local/bin")
    usual = os.path.join(folder, "herdr-app.exe" if WINDOWS else "herdr-app")
    return find("herdr-app") or (usual if os.path.isfile(usual) else None)


def lacking():
    """What this system has to offer for everything to work, and doesn't. In words, or None."""
    if not WINDOWS and not MAC and not find("secret-tool"):
        return "To save a Jira or Azure DevOps token, BranchCanopy needs secret-tool (Debian and Ubuntu: libsecret-tools, Fedora and Arch: libsecret)."
    return None


def usual_path():
    """Folders that an app started from the desktop may not have on its PATH."""
    toolbox = r"%LOCALAPPDATA%\JetBrains\Toolbox\scripts" if WINDOWS else "~/.local/share/JetBrains/Toolbox/scripts"
    here = [os.path.expanduser(os.path.join("~", ".local", "bin")), os.path.expandvars(os.path.expanduser(toolbox))]
    return (["/opt/homebrew/bin", "/usr/local/bin"] if MAC else registry_path() if WINDOWS else []) + here


def app(command, inside=None, bundle=None, windows=()):
    """What starts an app that you installed, as the start of a command, or None. Most aren't on the PATH. On a Mac, `inside` is its command within the app, and
    a `bundle` is an app that passes a file on to its running window only if `open` starts it. `windows`: where its installer puts it, within Windows' folders for programs, without `.exe`."""
    import glob
    def first(*patterns):
        return next((found[-1] for found in (sorted(glob.glob(os.path.expandvars(os.path.expanduser(p)))) for p in patterns) if found), None)
    if MAC and bundle:
        at = first(f"/Applications/{bundle}.app", f"~/Applications/{bundle}.app")
        if at:
            return ["open", "-na", at, "--args"]
    at = (first(f"/Applications/{inside}", f"~/Applications/{inside}") if MAC and inside else first(*(f"{folder}/{at}.exe" for at in windows for folder in (r"%LOCALAPPDATA%\Programs", "%ProgramFiles%"))) if WINDOWS else None) or find(command)
    return [at] if at else None


def registry_path():
    """The PATH new programs get. Herdr may have been started before a tool was installed, and wouldn't know."""
    import winreg
    out = []
    for root, key in ((winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"), (winreg.HKEY_CURRENT_USER, "Environment")):
        try:
            with winreg.OpenKey(root, key) as k:
                out += [f for f in os.path.expandvars(winreg.QueryValueEx(k, "Path")[0]).split(";") if f]
        except OSError:
            pass
    return out


def add_path(folders):
    have = os.environ.get("PATH", "").split(os.pathsep)
    os.environ["PATH"] = os.pathsep.join(have + [f for f in dict.fromkeys(folders) if f not in have])


def login_path():
    """Your login shell's PATH: tools from nvm and the like are only there. Slow. Windows has no such thing: `usual_path` knows all of it."""
    if WINDOWS:
        return []
    try:
        out = run([login_shell(), "-lic", 'echo "PATH<$PATH>"'], timeout=10).stdout
    except (OSError, subprocess.TimeoutExpired):
        return []
    said = re.search(r"PATH<(.*)>", out)
    return said.group(1).split(os.pathsep) if said else []


# --- files ----------------------------------------------------------------------------

def tidy(path):
    """A path as git prints it, which is how BranchCanopy keeps them all: with /, on Windows too."""
    return path.replace("\\", "/") if WINDOWS else path


def shell_hint(line):
    """What a text for people or AI tools says below this command, whose shell may be any: PowerShell takes a quoted word at the start as text."""
    return "\nIn PowerShell, put `& ` in front of it, because it begins with a quote.\n" if line.startswith('"') else ""


def patiently(do, *waits, error=OSError):
    """Tries again after each of these waits. The last try raises what is wrong."""
    for seconds in waits:
        try:
            return do()
        except error:
            time.sleep(seconds)
    return do()


def write_whole(path, text):
    """Writes a file in one go: who reads it meanwhile gets the old one or the new one."""
    new = f"{path}.{os.getpid()}"  # its own name: another program may be writing the same file
    with open(new, "w", encoding="utf-8", newline="", opener=lambda file, flags: os.open(file, flags, 0o600)) as f:  # only yours, unless it was open to others already
        f.write(text)
    if os.path.exists(path):
        os.chmod(new, os.stat(path).st_mode & 0o777)
    # Windows refuses it for the moment that another program has the file open.
    patiently(lambda: os.replace(new, path), *((0.02, 0.05, 0.1, 0.2, 0.4) if WINDOWS else ()), error=PermissionError)


def hold(path, seconds=3):
    """Marks something as running: returns a handle to keep, or None if another program holds it. The system lets go of it when this program ends, however
    it ends."""
    os.makedirs(os.path.dirname(path), exist_ok=True, mode=0o700)
    handle, end = os.open(path, os.O_RDWR | os.O_CREAT), time.monotonic() + seconds
    while True:  # somebody may just be looking (see `held`)
        try:
            if WINDOWS:
                import msvcrt
                if not os.fstat(handle).st_size:
                    os.write(handle, b"1")  # `held` needs something to read
                os.lseek(handle, 0, os.SEEK_SET)
                msvcrt.locking(handle, msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return handle
        except OSError:
            if time.monotonic() > end:
                os.close(handle)
                return None
            time.sleep(0.05)


def held(path):
    """Whether a program has `hold` of it right now. Looking never gets in the way of another look."""
    try:
        handle = os.open(path, os.O_RDONLY)
    except OSError:
        return False
    try:
        if WINDOWS:
            os.read(handle, 1)  # refused while it is locked
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_SH | fcntl.LOCK_NB)
        return False
    except OSError:
        return True
    finally:
        os.close(handle)


def programs():
    """{pid: (parent, its program's path or name)}, on macOS and Linux."""
    out = run(["ps", "-axo", "pid=,ppid=,comm="], timeout=10).stdout
    rows = (line.split(None, 2) for line in out.splitlines())
    return {int(r[0]): (int(r[1]), r[2].strip()) for r in rows if len(r) == 3}


def working_in(folder):
    """The pids of your programs whose working folder is this one, or below it."""
    root = os.path.realpath(folder)
    inside = lambda at: at == root or at.startswith(root + os.sep)
    if MAC:
        found, pid = set(), None
        for line in run(["lsof", "-w", "-a", "-u", str(os.getuid()), "-d", "cwd", "-F", "pn"], timeout=10).stdout.splitlines():
            if line[:1] == "p":
                pid = int(line[1:])
            elif line[:1] == "n" and inside(line[1:]):
                found.add(pid)
        return found
    found = set()
    for entry in os.scandir("/proc"):
        try:
            if entry.name.isdigit() and inside(os.readlink(f"/proc/{entry.name}/cwd")):
                found.add(int(entry.name))
        except OSError:
            pass  # somebody else's, or it ended
    return found


def using(folder):
    """What still works in a folder besides what runs in Herdr, which closes its own terminals: names like "Terminal (zsh)". Empty on Windows, which tells
    nobody; there `check_free` finds out before anything is deleted."""
    if WINDOWS:
        return []
    try:
        pids, all_ = working_in(folder), programs()
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return []
    names = []
    for pid in sorted(pids - {os.getpid(), os.getppid()}):
        line, at = [], pid
        while at in all_ and at > 1 and len(line) < 50:
            line.append(all_[at][1])
            at = all_[at][0]
        if not line or any("herdr" in os.path.basename(p).lower() for p in line):
            continue
        own = os.path.basename(line[0]).lstrip("-")
        host = next((m.group(1) for m in (re.search(r"/([^/]+)\.app/", p) for p in line) if m), None)
        names.append(f"{host} ({own})" if host and host != own else own)
    return sorted(set(names))


def check_free(folder):
    """Fails if a program still uses something in a folder that is about to be deleted. Windows would stop halfway, with half of the files gone. Renaming it
    needs the same rights, and does all or nothing."""
    if not WINDOWS:
        return
    aside = f"{folder}.canopy-{os.getpid()}"
    try:
        patiently(lambda: os.rename(folder, aside), 0.1, 0.2, 0.4, 0.8, 1.5)  # a program that just ended, or a virus scanner, lets go in a moment
    except OSError:
        raise RuntimeError("A program still uses a file or folder in it. Close it there (an editor, a terminal, an app), then try again. Nothing was removed.")
    try:
        patiently(lambda: os.rename(aside, folder), 0.05, 0.1, 0.2, 0.5, 1, 2, 4, 8, 8)
    except OSError:
        raise RuntimeError(f"A program got hold of its files. Nothing was removed, but the folder is called {tidy(aside)} now. Rename it back to {os.path.basename(folder)}.")


def delete_rest(folder):
    """What git left of a folder it was deleting. Read-only files, like git's own, need that taken off first."""
    import shutil
    import stat
    at = "\\\\?\\" + os.path.abspath(folder) if WINDOWS and os.path.splitdrive(os.path.abspath(folder))[0][1:] == ":" else folder  # else paths over 260 characters fail there

    def again(what, path, why):
        try:
            if not os.path.islink(path):  # else what it points to would change
                os.chmod(path, stat.S_IRWXU)
            if what not in (os.unlink, os.rmdir):
                raise why[1]  # it couldn't look into a folder: the next round can
            what(path)
        except FileNotFoundError:
            pass  # that one is gone, which says nothing about the others

    def go():
        shutil.rmtree(at, onerror=again)
        if os.path.lexists(at):
            raise OSError(None, "they are still there")
    try:
        patiently(go, 0.2, 0.5, 1)
    except OSError as e:
        raise RuntimeError(f"Some of its files couldn't be deleted ({e.strerror}). Delete the folder {folder} yourself.")


# --- terminals ------------------------------------------------------------------------

def colors():
    """Lets a Windows console understand the color codes that are printed to it."""
    if WINDOWS:
        os.system("")  # nothing is run: starting cmd.exe is what switches them on. The text is fixed, and has to stay empty


TERMINALS = (("xdg-terminal-exec",), ("x-terminal-emulator", "-e"), ("gnome-terminal", "--"), ("ptyxis", "--"), ("konsole", "-e"), ("xfce4-terminal", "-x"), ("kitty",),
             ("ghostty", "-e"), ("alacritty", "-e"), ("foot",), ("wezterm", "start", "--"), ("xterm", "-e"))


def open_terminal(args, file):
    """Runs a command in a terminal window of its own. `file`: where a script for it may be put."""
    import shlex
    if WINDOWS:
        subprocess.Popen(args, creationflags=subprocess.CREATE_NEW_CONSOLE)
        return
    line = " ".join(shlex.quote(a) for a in args)
    if MAC:
        file = Path(f"{file}.command")
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(f"#!/bin/zsh -l\nclear\nexec {line}\n", encoding="utf-8")
        file.chmod(0o700)
        r = run(["/usr/bin/open", "-a", "Terminal", str(file)])
        if r.returncode:
            raise RuntimeError(r.stderr.strip() or "Terminal didn't open")
        return
    own = os.environ.get("TERMINAL")
    for how in ([(own, "-e")] if own else []) + list(TERMINALS):
        if not find(how[0]):
            continue
        p = subprocess.Popen([*how, *shell(line)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **apart())
        try:
            if p.wait(1) == 0:  # it handed the window to a program that runs already
                return
        except subprocess.TimeoutExpired:
            return
    raise RuntimeError(f"No terminal was found to open. Run this in one: {line}")


def banner(title, body):
    """Shows a notification of the system's own. False where that takes Herdr (see strip.js)."""
    if MAC:
        lines = ("on run argv", "display notification (item 2 of argv) with title (item 1 of argv)", "end run")
        return run(["/usr/bin/osascript", *(a for line in lines for a in ("-e", line)), "--", title, body], timeout=15).returncode == 0
    if WINDOWS or not find("notify-send"):
        return False
    import html  # many Linux desktops read the text as markup, and it comes from other people
    return run(["notify-send", "--app-name=Herdr", "--", title, html.escape(body, quote=False)], timeout=15).returncode == 0


# --- secrets --------------------------------------------------------------------------
# In the system's own password store: the login keychain, the desktop's keyring (through libsecret), or Windows' Credential Manager. Never in a file.

STORE = "your keychain" if MAC else "Windows Credential Manager" if WINDOWS else "your keyring"


class Locked(RuntimeError):
    """There is a secret, but its keyring is locked. Asking you to unlock it is left to you: this looks every minute."""

    def __init__(self):
        super().__init__("your keyring is locked. Unlock it, by signing in to your desktop again or in its passwords app")


def secret(service, account=None):
    """(account, secret), of any account if none is given, or None. Raises Locked."""
    try:
        if WINDOWS:
            return credential(service, account)
        if MAC:
            named = ["/usr/bin/security", "find-generic-password", "-s", service] + (["-a", account] if account else [])
            about, value = run(named, timeout=45), run([*named, "-w"], timeout=45)
            whose = re.search(r'"acct"<blob>="([^"]+)"', about.stdout)
            return (whose.group(1), value.stdout.strip()) if value.returncode == 0 and whose and value.stdout.strip() else None
        r = run(["secret-tool", "search", "service", service] + (["account", account] if account else []), timeout=45)
        said = r.stdout + "\n" + r.stderr  # the attributes are on one, the secret on the other
        whose, value = re.search(r"^attribute\.account = (.+)$", said, re.M), re.search(r"^secret = (.+)$", said, re.M)
        if whose and not value:
            raise Locked
        return (whose.group(1), value.group(1)) if whose else None
    except (OSError, subprocess.TimeoutExpired):
        return None


def keep_secret(service, account, value, label):
    """Whether it is saved. By way of the program's standard input: arguments can be seen by other programs."""
    if WINDOWS:
        write_credential(service, account, value, label)
    elif MAC:
        if re.search(r'["\\\n]', service + account + value + label):
            return False  # it would end the quotes below
        run(["/usr/bin/security", "-i"], input=f'add-generic-password -U -s {service} -a "{account}" -l "{label}" -w "{value}"\n')
    else:
        if not find("secret-tool"):
            raise RuntimeError("there is no secret-tool to save it with. Install it (Debian and Ubuntu: libsecret-tools, Fedora and Arch: libsecret), then try again")
        run(["secret-tool", "store", f"--label={label}", "service", service, "account", account], input=value)
    return secret(service, account) == (account, value)


def forget_secret(service, account):
    if WINDOWS:
        credentials().CredDeleteW(entry_name(service, account), 1, 0)
    elif MAC:
        run(["/usr/bin/security", "delete-generic-password", "-s", service, "-a", account])
    elif find("secret-tool"):
        run(["secret-tool", "clear", "service", service, "account", account])


def credentials():
    """Windows' Credential Manager, with CREDENTIAL as the shape of an entry."""
    import ctypes
    from ctypes import wintypes as w

    class CREDENTIAL(ctypes.Structure):
        _fields_ = [("Flags", w.DWORD), ("Type", w.DWORD), ("TargetName", w.LPWSTR), ("Comment", w.LPWSTR), ("LastWritten", w.FILETIME), ("CredentialBlobSize", w.DWORD),
                    ("CredentialBlob", ctypes.c_void_p), ("Persist", w.DWORD), ("AttributeCount", w.DWORD), ("Attributes", ctypes.c_void_p), ("TargetAlias", w.LPWSTR), ("UserName", w.LPWSTR)]
    api, entry = ctypes.WinDLL("advapi32", use_last_error=True), ctypes.POINTER(CREDENTIAL)
    api.CredWriteW.argtypes = [entry, w.DWORD]
    api.CredEnumerateW.argtypes = [w.LPCWSTR, w.DWORD, ctypes.POINTER(w.DWORD), ctypes.POINTER(ctypes.POINTER(entry))]
    api.CredDeleteW.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD]
    api.CredFree.argtypes, api.CredFree.restype = [ctypes.c_void_p], None
    api.CREDENTIAL = CREDENTIAL
    return api


def entry_name(service, account):
    """In small letters: Windows keeps names that differ in capitals apart, but finds and deletes either one by both."""
    return f"{service}:{account}".lower()


def credential(service, account=None):
    import ctypes
    from ctypes import wintypes as w
    api = credentials()
    count, found = w.DWORD(), ctypes.POINTER(ctypes.POINTER(api.CREDENTIAL))()
    if not api.CredEnumerateW(f"{service}:*", 0, ctypes.byref(count), ctypes.byref(found)):
        return None
    try:
        for i in range(count.value):
            c = found[i].contents
            if c.Type == 1 and c.CredentialBlobSize and (account is None or (c.UserName or "").lower() == account.lower()):
                return c.UserName, ctypes.string_at(c.CredentialBlob, c.CredentialBlobSize).decode()
        return None
    finally:
        api.CredFree(found)


def write_credential(service, account, value, label):
    import ctypes
    api, blob = credentials(), value.encode()
    kept = ctypes.create_string_buffer(blob, len(blob))
    entry = api.CREDENTIAL(Type=1, TargetName=entry_name(service, account), Comment=label, CredentialBlobSize=len(blob), CredentialBlob=ctypes.cast(kept, ctypes.c_void_p).value,
                           Persist=2, UserName=account)  # a generic credential, kept on this computer
    if not api.CredWriteW(ctypes.byref(entry), 0):
        raise RuntimeError(f"Windows didn't save it ({ctypes.FormatError(ctypes.get_last_error()).strip()})")


if __name__ == "__main__":  # system.py banner <title> <text>, or system.py looks
    import json
    print(json.dumps(looks() if sys.argv[1] == "looks" else bool(banner(*sys.argv[2:4]))))
