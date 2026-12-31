"""Run: python3 -m unittest discover -s tests"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

MOD = Path(__file__).parent.parent / "mod"
sys.path.insert(0, str(MOD))
sys.dont_write_bytecode = True
import talk

ASK = {"questions": [{"question": "How fast?", "options": [{"label": "Slow"}]}]}


def said(*parts, **more):
    return {"type": "assistant", "uuid": "a", "cwd": "/w", "message": {"content": list(parts)}, **more}


def use(id, name, **given):
    return {"type": "tool_use", "id": id, "name": name, "input": given}


def result(id, text="ok", error=False, **more):
    return {"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": id, "content": text, "is_error": error}]}, **more}


class Talk(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = os.path.realpath(d.name)
        patch = mock.patch.object(talk, "TALK", os.path.join(self.dir, "talk"))
        patch.start()
        self.addCleanup(patch.stop)

    def write(self, *rows, name="chat.jsonl"):
        file = os.path.join(self.dir, name)
        Path(file).write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
        return file

    def begin(self, file, terminal="t2"):
        self.assertIsNone(talk.hook({"hook_event_name": "SessionStart", "session_id": "s", "transcript_path": file, "cwd": "/w"}, terminal))

    # --- the messages

    def test_the_messages_in_order(self):
        rows = [{"type": "user", "uuid": "u", "message": {"content": "Teach them the worm"}},
                {"type": "file-history-snapshot"}, {"type": "user", "isMeta": True, "message": {"content": "hidden"}}, {"type": "assistant", "isSidechain": True, "message": {"content": [{"type": "text", "text": "a helper's"}]}},
                said({"type": "thinking", "thinking": "hm"}, {"type": "text", "text": "I look."}), said(use("1", "Read", file_path="/w/src/a.ts")), result("1", "1\tx"),
                said(use("2", "Edit", file_path="/w/src/a.ts", old_string="a", new_string="b\nc")), result("2"), said(use("3", "Bash", command="npm t", description="Run the tests")), result("3", "1 failed", True),
                said(use("4", "TodoWrite", todos=[])), said(use("5", "AskUserQuestion", **ASK)), result("5", toolUseResult={"answers": {"How fast?": "Slow"}})]
        got = talk.items(rows)
        self.assertEqual([i["k"] for i in got], ["you", "says", "did", "did", "did", "asked"])
        self.assertEqual((got[2]["file"], got[2]["state"]), ("src/a.ts", "done"))
        self.assertEqual((got[3]["add"], got[3]["del"]), (2, 1))
        self.assertEqual((got[4]["about"], got[4]["command"], got[4]["state"], got[4]["out"]), ("Run the tests", "npm t", "failed", "1 failed"))
        self.assertEqual(got[5]["pairs"], [["How fast?", "Slow"]])

    def test_only_what_you_wrote_is_yours(self):
        for text, yours in {"Hello <b>": "Hello <b>", "<command-message>x</command-message><command-name>/clear</command-name><command-args></command-args>": "/clear",
                            "<command-name>review</command-name><command-args>12</command-args>": "/review 12", "<local-command-stdout>x</local-command-stdout>": None, "Caveat: The messages below": None,
                            "<system-reminder>x</system-reminder>": None, "Hi <system-reminder>x\ny</system-reminder>": "Hi"}.items():
            self.assertEqual(talk.typed(text), yours, text)
        later = {"type": "attachment", "uuid": "q", "attachment": {"type": "queued_command", "commandMode": "prompt", "prompt": "And a bow"}}
        self.assertEqual([i["text"] for i in talk.items([later, {"type": "attachment", "attachment": {"type": "hook_success"}}, {"type": "attachment", "attachment": None}])], ["And a bow"])

    def test_when_you_stop_it_nothing_goes_on_running(self):
        got = talk.items([said(use("1", "Bash", command="sleep 9")), {"type": "user", "message": {"content": [{"type": "text", "text": "[Request interrupted by user]"}]}}])
        self.assertEqual([(i["k"], i.get("state")) for i in got], [("did", "failed"), ("note", None)])

    def test_strange_rows_dont_get_in_the_way(self):
        talk.items([{}, {"type": "user"}, {"type": "user", "message": {"content": [None, 3, {}]}}, said(None, 3, {"type": "tool_use"}, {"type": "tool_use", "name": "Edit", "input": {"edits": [None], "file_path": 3}}),
                    said(use("1", "AskUserQuestion", questions=[None, {}])), result("1", None), result("gone")])

    def test_of_a_long_chat_its_end(self):
        file = self.write(*[{"type": "user", "uuid": str(i), "message": {"content": f"{i} " + "x" * 9000}} for i in range(400)])
        self.begin(file)
        got = talk.talk("t2", None)
        self.assertTrue(got["more"] and got["items"][-1]["text"].startswith("399 ") and len(got["items"]) <= talk.MOST)
        self.assertIsNone(talk.talk("t2", got["stamp"]), "nothing is sent again while nothing changed")

    def test_a_chat_that_has_no_file_yet_is_empty(self):
        self.begin(os.path.join(self.dir, "later.jsonl"))
        self.assertEqual(talk.look({"listen": [], "show": "t2", "seen": None})["talk"]["items"], [])
        self.assertIsNone(talk.look({"listen": [], "show": "t7", "seen": None})["talk"])

    # --- what it asks

    def test_without_the_window_the_terminal_asks(self):
        asks = {"hook_event_name": "PreToolUse", "tool_name": "AskUserQuestion", "tool_input": ASK}
        self.assertIsNone(talk.hook(asks, "t2"), "no window at all")
        talk.look({"listen": ["t3"], "show": None})
        self.assertIsNone(talk.hook(asks, "t2"), "it shows the terminal")
        with mock.patch.object(talk, "STALE", -1):
            talk.look({"listen": ["t2"], "show": None})
            self.assertIsNone(talk.hook(asks, "t2"), "it was closed")
        for terminal in (None, "", "../x", "a/b"):
            self.assertIsNone(talk.hook(asks, terminal))
        self.assertIsNone(talk.hook("nonsense", "t2"))

    def test_a_file_that_is_being_written_is_not_a_no(self):
        talk.look({"listen": ["t2"], "show": None})
        real, seen = talk.load, []
        with mock.patch.object(talk, "load", lambda file, default: seen.append(file) or (default if len(seen) < 4 else real(file, default))):
            self.assertTrue(talk.listens("t2"))

    def ask(self, question, answer):
        """What Claude Code gets when the window answers `answer`, or, with None, turns to the terminal."""
        talk.look({"listen": ["t2"], "show": None})
        got = []
        t = threading.Thread(target=lambda: got.append(talk.hook(question, "t2")))
        t.start()
        end = time.time() + 10
        while not (asks := talk.look({"listen": ["t2"], "show": None})["asks"]) and time.time() < end:
            time.sleep(0.02)
        self.assertEqual((asks[0]["terminal"], asks[0]["input"]), ("t2", question["tool_input"]))
        if answer is None:
            talk.look({"listen": [], "show": None})
        else:
            talk.save(os.path.join(talk.TALK, f"answer-{asks[0]['id']}.json"), answer)
        t.join(10)
        self.assertEqual(talk.look({"listen": ["t2"], "show": None})["asks"], [])
        self.assertEqual([f for f in os.listdir(talk.TALK) if f.startswith(("ask", "answer"))], [])
        return got[0]

    def test_your_answer_reaches_claude_code(self):
        question = {"hook_event_name": "PreToolUse", "tool_name": "AskUserQuestion", "tool_input": ASK}
        self.assertEqual(self.ask(question, {"answers": {"How fast?": "Slow"}}), {"hookEventName": "PreToolUse", "permissionDecision": "allow", "updatedInput": {**ASK, "answers": {"How fast?": "Slow"}}})
        plan = {"hook_event_name": "PreToolUse", "tool_name": "ExitPlanMode", "tool_input": {"plan": "One"}}
        self.assertEqual(self.ask(plan, {"yes": True})["permissionDecision"], "allow")
        self.assertEqual(self.ask(plan, {"no": True, "text": "Two"})["permissionDecisionReason"], "Two")
        self.assertIsNone(self.ask(plan, None), "you turned to the terminal: it asks there")

    def test_a_permission(self):
        rules = [{"type": "addRules", "rules": [{"toolName": "Bash"}], "behavior": "allow", "destination": "session"}]
        may = {"hook_event_name": "PermissionRequest", "tool_name": "Bash", "tool_input": {"command": "ls"}, "permission_suggestions": rules}
        self.assertEqual(self.ask(may, {"yes": True})["decision"], {"behavior": "allow"})
        self.assertEqual(self.ask(may, {"yes": True, "always": True})["decision"], {"behavior": "allow", "updatedPermissions": rules})
        self.assertEqual(self.ask(may, {"no": True})["decision"]["behavior"], "deny")
        self.assertIsNone(self.ask(may, {}), "an answer that says nothing allows nothing")
        self.assertIsNone(talk.hook({**may, "tool_name": "ExitPlanMode"}, "t2"), "a plan is asked once, not twice")
        self.assertIsNone(talk.hook({**may, "hook_event_name": "PreToolUse"}, "t2"), "a command that needs no yes isn't held up")

    def test_a_question_whose_chat_was_killed_goes_away(self):
        os.makedirs(talk.TALK)
        for name in ("ask-x.json", "ask-x.lock"):
            Path(talk.TALK, name).write_text("{}")
            os.utime(Path(talk.TALK, name), (1, 1))
        self.assertEqual(talk.look({"listen": [], "show": None})["asks"], [])
        self.assertEqual([f for f in os.listdir(talk.TALK) if f.startswith("ask")], [])

    def test_as_claude_code_runs_it(self):
        """The command from the settings file: quiet and without an error, whatever it is given."""
        with tempfile.TemporaryDirectory() as home:
            app = Path(home, "mods", "canopy")
            app.parent.mkdir()
            __import__("shutil").copytree(MOD, app)
            file = json.loads(subprocess.run([sys.executable, str(app / "talk.py"), "prepare"], capture_output=True, text=True, check=True).stdout)["file"]
            hooks = json.loads(Path(file).read_text(encoding="utf-8"))["hooks"]
            self.assertEqual(hooks["PreToolUse"][0]["matcher"], "AskUserQuestion|ExitPlanMode")
            self.assertIn("talk.py", hooks["SessionStart"][0]["hooks"][0]["command"])
            for given in ("", "[]", "{", json.dumps({"hook_event_name": "PermissionRequest", "tool_name": "Bash", "transcript_path": "/x.jsonl"})):
                r = subprocess.run([sys.executable, str(app / "talk.py"), "hook"], input=given, capture_output=True, text=True, env={**os.environ, "HC_TERMINAL_ID": "t2"})
                self.assertEqual((r.returncode, r.stdout, r.stderr), (0, "", ""), given)
            self.assertTrue(Path(home, "canopy-data", "talk", "chat-t2.json").exists())
            subprocess.run([sys.executable, str(app / "talk.py"), "forget", "t1"], check=True, capture_output=True)
            self.assertFalse(Path(home, "canopy-data", "talk", "chat-t2.json").exists())


if __name__ == "__main__":
    unittest.main()
