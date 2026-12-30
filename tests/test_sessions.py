"""Past chats, from made-up files in the formats that Claude Code, Codex and Gemini CLI write."""
import json
import os
import re
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import sessions


class Sessions(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(os.path.realpath(folder.name))
        self.tree = str(self.home / "my.app")
        os.mkdir(self.tree)
        env = mock.patch.dict(os.environ, {"CLAUDE_CONFIG_DIR": str(self.home / ".claude"), "CODEX_HOME": str(self.home / ".codex"), "GEMINI_CLI_HOME": str(self.home)})
        env.start()
        self.addCleanup(env.stop)

    def write(self, name, rows, at=1000):
        file = self.home / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text("\n".join(r if isinstance(r, str) else json.dumps(r) for r in rows), encoding="utf-8")
        os.utime(file, (at, at))

    def claude(self, id, rows, at=1000):
        self.write(f".claude/projects/{re.sub('[^a-zA-Z0-9]', '-', self.tree)}/{id}.jsonl", rows, at)

    def test_claude(self):
        def said(text, **more):
            return {"type": "user", "cwd": self.tree, "message": {"content": text}, **more}
        self.claude("one", ["not json", said("<command-name>/clear</command-name>"), said([{"type": "tool_result", "content": "x"}]), said([{"type": "text", "text": "Fix the login\nplease"}]), said("Now the tests")])
        self.claude("two", [said("Hello"), {"type": "custom-title", "customTitle": "Old"}, {"type": "custom-title", "customTitle": "My name"}], 2000)
        self.claude("other-folder", [{**said("No"), "cwd": str(self.home / "my-app")}], 3000)
        self.claude("helper", [said("No", isSidechain=True)], 3000)
        self.assertEqual([(c["id"], c["title"]) for c in sessions.chats(self.tree)], [("two", "My name"), ("one", "Fix the login")])
        self.assertEqual((sessions.last(self.tree, 1500), sessions.last(self.tree, 2500)), ("Hello", None))

    def test_a_large_file_is_read_from_both_ends(self):
        rows = [{"type": "user", "cwd": self.tree, "message": {"content": text}} for text in ("First", *["x" * 1000] * 500, "Last")]
        self.claude("big", rows)
        (chat,) = sessions.chats(self.tree)
        self.assertEqual((chat["title"], chat["last"]), ("First", "Last"))

    def test_codex(self):
        def meta(id, cwd=self.tree, source="cli"):
            return {"type": "session_meta", "payload": {"id": id, "cwd": cwd, "source": source}}
        day = ".codex/sessions/2026/01/02/rollout-2026-01-02T03-04-05-"
        self.write(f"{day}a.jsonl", [meta("a"), {"type": "response_item", "payload": {"role": "user", "content": "context"}}, {"type": "event_msg", "payload": {"type": "user_message", "message": "stuff\n## My request for Codex:\nAdd a page"}}])
        self.write(f"{day}b.jsonl", [meta("b"), {"type": "event_msg", "payload": {"type": "item_completed", "item": {"type": "UserMessage", "content": [{"type": "text", "text": "Newer format"}]}}}], 2000)
        self.write(f"{day}c.jsonl", [meta("c", source={"subagent": "review"})])
        self.write(f"{day}d.jsonl", [meta("d", str(self.home))])
        self.write(".codex/session_index.jsonl", [{"id": "b", "thread_name": "Named"}])
        self.assertEqual([(c["id"], c["title"]) for c in sessions.chats(self.tree)], [("b", "Named"), ("a", "Add a page")])

    def test_gemini(self):
        self.write(".gemini/projects.json", [{"projects": {self.tree: "my-app"}}])
        self.write(".gemini/tmp/my-app/chats/session-1.json", [{"sessionId": "old", "messages": [{"id": "1", "type": "user", "content": "/help"}, {"id": "2", "type": "user", "content": [{"text": "Draw it"}]}]}])
        self.write(".gemini/tmp/my-app/chats/session-2.jsonl", [{"sessionId": "new", "kind": "main"}, {"id": "1", "type": "user", "content": "First"}, {"id": "2", "type": "user", "content": "Taken back"}, {"$rewindTo": "1"}, {"$set": {"summary": "Sum"}}], 2000)
        self.write(".gemini/tmp/my-app/chats/session-3.jsonl", [{"sessionId": "sub", "kind": "subagent"}, {"id": "1", "type": "user", "content": "No"}])
        self.assertEqual([(c["id"], c["title"], c["last"]) for c in sessions.chats(self.tree)], [("new", "Sum", "First"), ("old", "Draw it", "Draw it")])

    def test_no_tool_at_all(self):
        self.assertEqual(sessions.chats(self.tree), [])


if __name__ == "__main__":
    unittest.main()
