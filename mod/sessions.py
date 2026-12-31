"""Past chats of a worktree, from the files the AI tools keep themselves. They are only ever read.

list <worktree>            prints [{agent, id, title, at}], the newest first
last <worktree> <since>    prints {text}: what was last asked in a chat that was at work after `since` (seconds), or null

Each tool has its own folder and format. A file that can't be understood is left out. Files get large, so only their start and end are read."""
import glob
import hashlib
import json
import os
import re
import sys
from pathlib import Path

from base import load

PART, MOST, LOOK = 64 * 1024, 40, 400  # bytes from each end, chats in the list, files looked at per tool


def lines_of(file, whole=False):
    """(the objects from the file's start, the ones from its end). A small file is all start."""
    with open(file, "rb") as f:
        size = f.seek(0, 2)
        f.seek(0)
        head = f.read(size if whole or size <= 2 * PART else PART)
        tail = b""
        if len(head) < size:
            f.seek(size - PART)
            tail = f.read().split(b"\n", 1)[-1]

    def read(part):
        for line in part.split(b"\n"):
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if isinstance(row, dict):
                yield row
    return list(read(head)), list(read(tail))


def text_of(content):
    """What was typed: a string, or parts of which some are text."""
    if isinstance(content, dict):
        content = [content]
    if isinstance(content, list):
        content = "\n".join(p if isinstance(p, str) else p["text"] for p in content if isinstance(p, str) or isinstance(p, dict) and isinstance(p.get("text"), str) and p.get("type", "text") == "text")
    return content.strip() if isinstance(content, str) else ""


def title(text):
    line = next((part.strip() for part in (text or "").split("\n") if part.strip()), "")
    return line if len(line) <= 120 else line[:119].rstrip() + "…"


def same(a, b):
    return bool(a and b) and os.path.normcase(os.path.realpath(a)) == os.path.normcase(os.path.realpath(b))


def inside(folder, path):
    """Whether the path is that folder, or somewhere in it."""
    folder, path = os.path.normcase(os.path.realpath(folder)), os.path.normcase(os.path.realpath(path))
    return path == folder or path.startswith(folder.rstrip(os.sep) + os.sep)


def newest(files):
    """[(when it was last written to, file)], the newest first."""
    out = []
    for f in files:
        try:
            out.append((os.path.getmtime(f), f))
        except OSError:
            pass
    return sorted(out, reverse=True)


def home(variable, folder):
    return os.environ.get(variable) or os.path.join(os.path.expanduser("~"), folder)


def claude_files(path):
    """[(when, file, its lines)] of the chats in this folder: projects/<the folder's path, with - for everything but letters and digits>/<id>.jsonl. Two folders can share that name, so each file is asked for its own."""
    folder = os.path.join(home("CLAUDE_CONFIG_DIR", ".claude"), "projects", re.sub(r"[^a-zA-Z0-9]", "-", os.path.realpath(path)))
    for at, file in newest(glob.glob(os.path.join(glob.escape(folder), "*.jsonl")))[:LOOK]:
        try:
            head, tail = lines_of(file)
        except OSError:
            continue
        rows = head + tail
        where = next((r["cwd"] for r in rows if r.get("cwd")), None)
        if where and inside(path, where) and not next((r["isSidechain"] for r in rows if "isSidechain" in r), False):
            yield at, file, rows


def claude_rows(path):
    return ((at, rows) for at, _, rows in claude_files(path))


def claude(path):
    for at, file, rows in claude_files(path):
        asked = [t for r in rows if r.get("type") == "user" and not r.get("isMeta") and not r.get("isSidechain") for t in [text_of((r.get("message") or {}).get("content"))] if t and not t.startswith(("<", "Caveat:", "[Request interrupted"))]
        named = {kind: next((r[key] for r in reversed(rows) if r.get("type") == kind and r.get(key)), None) for kind, key in (("custom-title", "customTitle"), ("ai-title", "aiTitle"), ("last-prompt", "lastPrompt"))}
        if asked or named["last-prompt"]:
            yield {"agent": "claude", "id": Path(file).stem, "at": at, "title": title(named["custom-title"] or named["ai-title"] or (asked or [named["last-prompt"]])[0]), "last": asked[-1] if asked else named["last-prompt"]}


def codex_text(row):
    p = row.get("payload")
    if row.get("type") != "event_msg" or not isinstance(p, dict):
        return ""
    item = p.get("item") if p.get("type") == "item_completed" else None
    text = text_of(p.get("message")) if p.get("type") == "user_message" else text_of(item.get("content")) if isinstance(item, dict) and item.get("type") == "UserMessage" else ""
    return text.split("## My request for Codex:", 1)[-1].strip()


def codex(path):
    """sessions/<year>/<month>/<day>/rollout-….jsonl, for all folders together: the first line says which."""
    base = home("CODEX_HOME", ".codex")
    names, seen = {}, set()
    try:
        for row in lines_of(os.path.join(base, "session_index.jsonl"), True)[0]:
            names[row.get("id")] = row.get("thread_name")
    except OSError:
        pass
    for at, file in newest(glob.glob(os.path.join(glob.escape(base), "sessions", "*", "*", "*", "rollout-*.jsonl")))[:LOOK]:
        try:
            with open(file, encoding="utf-8", errors="replace") as f:
                first = json.loads(f.readline())
            meta = first["payload"]
            if first.get("type") != "session_meta" or not same(meta.get("cwd"), path) or isinstance(meta.get("source"), dict) or meta["id"] in seen:
                continue
            head, tail = lines_of(file)
        except (OSError, ValueError, KeyError, TypeError):
            continue
        asked = [t for t in map(codex_text, head + tail) if t]
        if asked:
            seen.add(meta["id"])
            yield {"agent": "codex", "id": meta["id"], "at": at, "title": title(names.get(meta["id"]) or asked[0]), "last": asked[-1]}


def gemini_chat(file):
    """The chat as one object. The newer files are a line per message, with lines between that change what came before."""
    if file.endswith(".json"):
        return load(file, {})
    head, tail = lines_of(file)
    chat, messages = {}, []
    for row in head + tail:
        if isinstance(row.get("$set"), dict):
            messages = row["$set"].get("messages", messages)
            chat.update(row["$set"])
        elif "$rewindTo" in row:
            at = next((i for i, m in enumerate(messages) if m.get("id") == row["$rewindTo"]), None)
            messages = messages if at is None else messages[:at + 1]
        elif "sessionId" in row:
            chat.update(row)
        elif "type" in row:
            messages.append(row)
    return {**chat, "messages": messages}


def gemini(path):
    """tmp/<a name for the folder>/chats/session-….json or .jsonl. projects.json tells the names; before that it was the path's SHA-256."""
    base = os.path.join(os.environ.get("GEMINI_CLI_HOME") or os.path.expanduser("~"), ".gemini")
    projects = load(os.path.join(base, "projects.json"), {})
    folders = {slug for where, slug in (projects.get("projects") or {}).items() if same(where, path)} | {hashlib.sha256(p.encode()).hexdigest() for p in (path, os.path.realpath(path))}
    files, seen = [f for name in folders for f in glob.glob(os.path.join(glob.escape(os.path.join(base, "tmp", name)), "chats", "session-*.json*"))], set()
    for at, file in newest(files)[:LOOK]:
        try:
            chat = gemini_chat(file)
            asked = [t for m in chat.get("messages") or [] if m.get("type") == "user" for t in [text_of(m.get("content"))] if t and not t.startswith(("/", "?", "<session_context>", "<hook_context>"))]
        except (OSError, AttributeError, TypeError):
            continue
        if asked and chat.get("sessionId") and chat.get("kind", "main") == "main" and chat["sessionId"] not in seen:
            seen.add(chat["sessionId"])
            yield {"agent": "gemini", "id": chat["sessionId"], "at": at, "title": title(chat.get("summary") or asked[0]), "last": asked[-1]}


def chats(path, most=MOST):
    from itertools import islice
    return sorted((c for tool in (claude, codex, gemini) for c in islice(tool(path), most)), key=lambda c: -c["at"])[:most]


def last(path, since):
    """Only the newest file of each tool is looked at."""
    found = [c for c in chats(path, 1) if c["at"] >= since]
    return found[0]["last"][:2000] if found else None


def main():
    mode, path, *rest = sys.argv[1:]
    print(json.dumps([{**{k: c[k] for k in ("agent", "id", "title", "at")}, "last": title(c["last"])} for c in chats(path)] if mode == "list" else {"text": last(path, float(rest[0]))}))


if __name__ == "__main__":
    main()
