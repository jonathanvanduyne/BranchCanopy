"""The chat with Claude Code as messages, and its questions with buttons. Claude Code itself runs in its terminal as always, signed in as you are.

hook             what Claude Code runs when a chat begins, asks you something, shows a plan or needs a yes (see `prepare`). It reads the question from stdin,
                 gives it to the window and waits for your click. Unless the window listens it says nothing, and then Claude Code asks in its terminal
prepare          writes the settings file that a chat is started with, which names that hook. Your own settings stay as they are, and count too
look <json>      {listen: [terminals], show: terminal or null}
                 prints {chats: {terminal: its chat's id}, asks: [...], stamp}: `stamp` is another one when the messages of `show` changed
said <terminal>  prints {stamp, items, more}: the messages
answer <id> <json>   gives a question its answer, or fails if nobody waits for it anymore

Everything is in talk/ in BranchCanopy's data folder. The messages are only read, from the file that Claude Code writes for each chat."""
import json
import os
import re
import sys
import time
import uuid
from pathlib import Path

import system
from base import load, save
from sessions import text_of, title

HOME = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # Herdr's folder: this file is in its mods/canopy
TALK = os.path.join(HOME, "canopy-data", "talk")
STALE = 9  # seconds without a word from the window: it is closed, or shows the terminal again
PART, MOST, LONG, OUT = 1536 * 1024, 160, 24000, 3000  # bytes read of a chat, things shown, characters of a message and of what a command printed
NAME = re.compile(r"[\w.-]{1,80}")  # a terminal's name goes into a file's
ASKS = {"PreToolUse": ("AskUserQuestion", "ExitPlanMode"), "PermissionRequest": None}
DAY = 86400


# --- the hook ------------------------------------------------------------------------


def listens(terminal):
    """Does the window show this chat as messages right now? Then it can ask."""
    file = os.path.join(TALK, "listening.json")
    for _ in range(10):
        now = load(file, None)
        if now is not None or not os.path.exists(file):
            break
        time.sleep(0.05)  # Windows can't read it in the moment that the window writes it: that isn't a no
    now = now or {}
    return time.time() - now.get("at", 0) < STALE and terminal in now.get("terminals", [])


def decision(event, asked, answer):
    """What Claude Code gets for your answer, or None: then it asks in its terminal."""
    if event == "PermissionRequest":
        if answer.get("yes"):
            how = {"behavior": "allow", **({"updatedPermissions": asked["suggestions"]} if answer.get("always") and asked.get("suggestions") else {})}
        elif answer.get("no"):
            how = {"behavior": "deny", "message": answer.get("text") or "The user said no. Ask what they want instead."}
        else:
            return None
        return {"hookEventName": event, "decision": how}
    if answer.get("answers"):
        return {"hookEventName": event, "permissionDecision": "allow", "updatedInput": {**asked["input"], "answers": answer["answers"]}}
    if answer.get("yes"):
        return {"hookEventName": event, "permissionDecision": "allow", "updatedInput": asked["input"]}
    if answer.get("no"):
        return {"hookEventName": event, "permissionDecision": "deny", "permissionDecisionReason": answer.get("text") or "The user wants to keep planning. Ask what to change."}
    return None


def hook(said, terminal):
    if not terminal or not NAME.fullmatch(terminal) or not isinstance(said, dict):
        return None
    event, tool = said.get("hook_event_name"), said.get("tool_name")
    file = said.get("transcript_path")
    if isinstance(file, str):
        mine, kept = {"file": file, "session": said.get("session_id")}, os.path.join(TALK, f"chat-{terminal}.json")
        if event == "SessionEnd":  # you quit it, or began another one: that one says so itself
            if load(kept, {}).get("session") == mine["session"]:
                Path(kept).unlink(missing_ok=True)
        elif load(kept, None) != mine:
            save(kept, mine)
    if event not in ASKS or ASKS[event] and tool not in ASKS[event] or event == "PermissionRequest" and tool in ASKS["PreToolUse"] or not listens(terminal):
        return None
    if tool == "ExitPlanMode" and not str((said.get("tool_input") or {}).get("plan") or "").strip():
        return None  # without the plan there is nothing to say yes to: the terminal may have it
    id = uuid.uuid4().hex
    holding = system.hold(os.path.join(TALK, f"ask-{id}.lock"))  # it lets go when this ends, however it ends
    asked = {"id": id, "terminal": terminal, "tool": tool, "input": said.get("tool_input") or {}, "suggestions": said.get("permission_suggestions") or [],
             "helper": said.get("agent_type"), "at": int(time.time() * 1000)}
    try:
        save(os.path.join(TALK, f"ask-{id}.json"), asked)
        while listens(terminal):
            answer = load(os.path.join(TALK, f"answer-{id}.json"), None)
            if answer is not None:
                return decision(event, asked, answer)
            time.sleep(0.15)
        return None
    finally:
        os.close(holding)
        for name in ("ask", "answer"):
            Path(TALK, f"{name}-{id}.json").unlink(missing_ok=True)
        try:
            os.unlink(os.path.join(TALK, f"ask-{id}.lock"))
        except OSError:
            pass


def prepare():
    from skills import command_of
    run = [{"type": "command", "command": f"{command_of(__file__)} hook", "timeout": DAY}]
    hooks = {"SessionStart": [{"hooks": run}], "SessionEnd": [{"hooks": run}], "PreToolUse": [{"matcher": "|".join(ASKS["PreToolUse"]), "hooks": run}], "PermissionRequest": [{"hooks": run}]}
    file, wanted = os.path.join(TALK, "claude.json"), {"hooks": hooks}
    if load(file, None) != wanted:
        save(file, wanted)
    return {"file": system.tidy(file)}


# --- the messages --------------------------------------------------------------------


def cut(text, most=LONG):
    return text if len(text) <= most else text[:most].rstrip() + "\n…"


def drawn(text):
    """A message as the window may draw it: nothing in it loads by itself, and a link that calls itself another address shows its own."""
    parts = re.split(r"(^```.*?^```[^\n]*$|`[^`\n]*`)", text, flags=re.S | re.M)  # code stays as it is
    for i in range(0, len(parts), 2):
        parts[i] = re.sub(r"!(\[[^\]]*\]\()", r"\1", parts[i])
        parts[i] = re.sub(r"\[([^\]]*\w\.\w[^\]]*)\]\((https?://[^)\s]+)[^)]*\)", lambda m: m[0] if m[1].strip().rstrip("/") in m[2] else f"[{m[2]}]({m[2]})", parts[i])
    return "".join(parts)


def counts(tool, given):
    """{add, del}: how many lines an edit adds and takes away."""
    edits = given.get("edits") if isinstance(given.get("edits"), list) else [given]
    lines = lambda x: len(x.splitlines()) if isinstance(x, str) else 0
    if tool == "Write":
        return {"add": lines(given.get("content")), "del": 0}
    return {"add": sum(lines(e.get("new_string")) for e in edits if isinstance(e, dict)), "del": sum(lines(e.get("old_string")) for e in edits if isinstance(e, dict))}


KINDS = {"Read": "read", "NotebookRead": "read", "Edit": "edit", "MultiEdit": "edit", "Write": "edit", "NotebookEdit": "edit", "Bash": "run", "Grep": "search", "Glob": "search", "LS": "search",
         "WebFetch": "web", "WebSearch": "web", "Task": "helper", "Agent": "helper", "Skill": "skill"}
QUIET = ("TodoWrite", "TaskCreate", "TaskUpdate", "TaskList", "TaskGet", "ToolSearch", "EnterPlanMode")  # its own notes


def deed(part, cwd):
    """Something that Claude Code did, in the few words of one line."""
    tool, given = part.get("name") or "", part.get("input") if isinstance(part.get("input"), dict) else {}
    file = given.get("file_path") or given.get("notebook_path")
    if isinstance(file, str):
        file = system.tidy(file)
        file = file[len(cwd) + 1:] if cwd and file.startswith(cwd + "/") else file
    else:
        file = None
    kind = KINDS.get(tool) or ("run" if given.get("command") else "other")
    about = file or title(str(given.get("description") or given.get("command") or given.get("pattern") or given.get("query") or given.get("url") or given.get("skill") or given.get("prompt") or ""))
    out = {"k": "did", "id": part.get("id"), "kind": kind, "tool": tool.split("__")[-1].replace("_", " "), "about": about or "", "state": "running"}
    if file:
        out["file"] = file
    if kind == "edit":
        out.update(counts(tool, given))
    if kind == "run":
        out["command"] = cut(str(given.get("command") or ""), OUT)
    return out


def typed(text):
    """What you wrote, without what Claude Code puts around it. None for what wasn't you."""
    command = re.search(r"<command-name>\s*(\S+?)\s*</command-name>", text)
    if command:
        args = re.search(r"<command-args>(.*?)</command-args>", text, re.S)
        return f"{command[1] if command[1].startswith('/') else '/' + command[1]} {args[1].strip() if args else ''}".strip()
    text = re.sub(r"<system-reminder>.*?</system-reminder>", "", text, flags=re.S).strip()
    return None if not text or text.startswith(("<", "Caveat:", "[Request interrupted")) else text


def items(rows):
    """The chat as a list to draw, the oldest first:
    {k: "you", text}, {k: "says", text}, {k: "did", kind, about, state, …}, {k: "asked", pairs: [[question, answer]]}, {k: "plan", text, state}, {k: "note", text}"""
    out, open_ = [], {}
    for r in rows:
        if r.get("isSidechain") or r.get("isMeta"):
            continue
        content, kind = (r["message"] if isinstance(r.get("message"), dict) else {}).get("content"), r.get("type")
        said = r.get("attachment") if kind == "attachment" and isinstance(r.get("attachment"), dict) else {}
        if said.get("type") == "queued_command" and said.get("commandMode") == "prompt":  # you wrote it while Claude Code was at work
            kind, content = "user", said.get("prompt")
        if kind == "system" and r.get("subtype") == "compact_boundary":
            out.append({"k": "note", "text": "The chat until here was summed up, to make room"})
        if kind == "assistant":
            for i, part in enumerate(content if isinstance(content, list) else [{"type": "text", "text": content}]):
                if not isinstance(part, dict):
                    continue
                if part.get("type") == "text" and isinstance(part.get("text"), str) and part["text"].strip():
                    out.append({"k": "says", "id": f"{r.get('uuid')}-{i}", "text": drawn(cut(part["text"].strip()))})
                elif part.get("type") == "tool_use" and part.get("name") not in QUIET:
                    name, given = part.get("name"), part.get("input") if isinstance(part.get("input"), dict) else {}
                    if name == "AskUserQuestion":
                        item = {"k": "asked", "id": part.get("id"), "pairs": [[q["question"], None] for q in given.get("questions") or [] if isinstance(q, dict) and isinstance(q.get("question"), str)]}
                    elif name == "ExitPlanMode":
                        item = {"k": "plan", "id": part.get("id"), "text": drawn(cut(str(given.get("plan") or ""))), "state": "running"}
                    else:
                        item = deed(part, system.tidy(r.get("cwd") or ""))
                        if "/.claude/plans/" in item.get("file", ""):  # its draft of the plan, which shows anyway
                            continue
                    out.append(item)
                    open_[part.get("id")] = item
        elif kind == "user":
            results = [p for p in content if isinstance(p, dict) and p.get("type") == "tool_result"] if isinstance(content, list) else []
            for p in results:
                item = open_.pop(p.get("tool_use_id"), None)
                if not item:
                    continue
                more = r.get("toolUseResult") if isinstance(r.get("toolUseResult"), dict) else {}
                if item["k"] == "asked":
                    answers = more.get("answers") if isinstance(more.get("answers"), dict) else {}
                    item["pairs"] = [[q, ", ".join(a) if isinstance(a, list) else str(a) if a else None] for q, _ in item["pairs"] for a in [answers.get(q)]]
                else:
                    item["state"] = "failed" if p.get("is_error") else "done"
                    if item.get("kind") in ("run", "other", "web", "helper") or item["state"] == "failed":
                        item["out"] = cut(text_of(p.get("content")).strip(), OUT)
            if not results:
                words = typed(text_of(content))
                stopped = "[Request interrupted" in text_of(content)
                pictures = sum(isinstance(p, dict) and p.get("type") == "image" for p in content) if isinstance(content, list) else 0
                if words or pictures:
                    out.append({"k": "you", "id": r.get("uuid"), "text": cut(words or ""), **({"pictures": pictures} if pictures else {})})
                elif stopped:
                    out.append({"k": "note", "text": "You stopped it here"})
                    for item in open_.values():
                        item["state"] = "failed"
                    open_.clear()
    return out


def rows_of(file):
    """The lines of a chat's file, of a long one its end."""
    with open(file, "rb") as f:
        size = f.seek(0, 2)
        f.seek(max(0, size - PART))
        data = f.read()
    for line in data.split(b"\n")[1 if size > PART else 0:]:
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if isinstance(row, dict):
            yield row


def chat(terminal):
    """(the chat that runs in this terminal, what tells that its messages changed), or (None, None)."""
    mine = load(os.path.join(TALK, f"chat-{terminal}.json"), None) if isinstance(terminal, str) and NAME.fullmatch(terminal) else None
    if not isinstance(mine, dict):
        return None, None
    try:
        about = os.stat(mine["file"])
    except (OSError, TypeError, KeyError):
        return mine, f"{mine.get('session')}-none"  # nothing was said yet
    return mine, f"{mine.get('session')}-{about.st_size}-{about.st_mtime_ns}"


def said(terminal):
    mine, stamp = chat(terminal)
    if not mine or stamp.endswith("-none"):
        return {"stamp": stamp, "items": [], "more": False}
    all = items(rows_of(mine["file"]))
    return {"stamp": stamp, "items": all[-MOST:], "more": len(all) > MOST or os.path.getsize(mine["file"]) > PART}


# --- the window ------------------------------------------------------------------------


def look(want):
    listening = [t for t in want.get("listen") or [] if isinstance(t, str) and NAME.fullmatch(t)]
    save(os.path.join(TALK, "listening.json"), {"at": time.time(), "terminals": listening})
    asks = []
    for file in Path(TALK).glob("ask-*.json"):
        if system.held(str(file.with_suffix(".lock"))):
            asked = load(file, None)
            if asked:
                asks.append(asked)
        elif old(file):  # whoever asked is gone
            file.unlink(missing_ok=True)
            file.with_suffix(".lock").unlink(missing_ok=True)
    for file in Path(TALK).glob("answer-*.json"):
        if old(file) and not Path(TALK, file.name.replace("answer", "ask", 1)).exists():  # it came too late
            file.unlink(missing_ok=True)
    chats = {f.stem[len("chat-"):]: load(f, {}).get("session") for f in Path(TALK).glob("chat-*.json")}
    return {"chats": dict(sorted(chats.items())), "asks": sorted(asks, key=lambda a: a["at"]), "stamp": chat(want.get("show"))[1]}


def old(file):
    try:
        return time.time() - file.stat().st_mtime > 5
    except OSError:  # it went just now
        return False


def answer(id, what):
    if not system.held(os.path.join(TALK, f"ask-{id}.lock")):
        raise SystemExit("It doesn't wait for this anymore. If it still wants to know, its terminal asks")
    save(os.path.join(TALK, f"answer-{id}.json"), what)


def forget(gone):
    """Chats that ended without a word. Herdr gives the names of their terminals to new ones."""
    for terminal in gone:
        if NAME.fullmatch(terminal):
            Path(TALK, f"chat-{terminal}.json").unlink(missing_ok=True)


def main():
    what, *rest = sys.argv[1:] or [""]
    if what == "hook":
        try:
            got = hook(json.loads(sys.stdin.read()), os.environ.get("HC_TERMINAL_ID"))
        except Exception:  # whatever is wrong here: Claude Code goes on as if this didn't exist
            return
        if got:
            print(json.dumps({"hookSpecificOutput": got}))
    elif what == "prepare":
        print(json.dumps(prepare()))
    elif what == "look":
        print(json.dumps(look(json.loads(rest[0]))))
    elif what == "said":
        print(json.dumps(said(rest[0])))
    elif what == "answer" and re.fullmatch(r"[0-9a-f]{32}", rest[0]):
        answer(rest[0], json.loads(rest[1]))
        print("null")
    elif what == "forget":
        forget(rest)
        print("null")
    else:
        raise SystemExit("Use it as: talk.py hook | prepare | look | said | answer | forget")


if __name__ == "__main__":
    main()
