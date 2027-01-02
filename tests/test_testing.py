"""The test runner: what it suggests, which tests it picks, what it reads from the output, and a whole run in a made-up repo."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import unittest.mock
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "mod"))
sys.dont_write_bytecode = True
import reports
import suites
import system
import testing


def files(root, given):
    for name, text in given.items():
        file = Path(root, name)
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text if isinstance(text, str) else json.dumps(text), encoding="utf-8")


class Suggests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)

    def detect(self, given):
        files(self.dir.name, given)
        return {s["folder"]: s["command"] for s in suites.detect(self.dir.name)}

    def test_pythons_own_runner_needs_a_test_folder(self):
        self.assertEqual(self.detect({"tests/notes.txt": "", "a.py": ""}), {})
        self.assertIn("unittest", self.detect({"tests/test_a.py": ""})[""])

    def test_javascript(self):
        got = self.detect({"package.json": {"scripts": {"test": "vitest --config a.ts"}}, "pnpm-lock.yaml": ""})
        self.assertEqual(got, {"": "pnpm exec vitest ${CHANGED:+related $CHANGED} --run --config a.ts --passWithNoTests"})

    def test_a_root_that_only_passes_on(self):
        got = self.detect({"package.json": {"scripts": {"test": "turbo test"}}, "a/package.json": {"scripts": {"test": "jest --watch"}}, "b/go.mod": "module b"})
        self.assertEqual(got, {"a": "npx --no-install jest ${CHANGED:+--findRelatedTests $CHANGED} --passWithNoTests", "b": "go test ${FOLDERS:-./...}"})

    def test_node_and_others_with_their_own_script(self):
        self.assertEqual(self.detect({"package.json": {"scripts": {"test": "node --test tests/*.mjs"}}}), {"": "node --test ${FILES:-tests/*.mjs}"})

    def test_python(self):
        self.assertEqual(self.detect({"pyproject.toml": "[tool.pytest.ini_options]", "uv.lock": ""}), {"": "uv run python -m pytest $FILES"})

    def test_a_target_only_when_nothing_is_known(self):
        self.assertEqual(self.detect({"Makefile": "test:\n\techo\n"}), {"": "make test"})


class Kinds(unittest.TestCase):
    setUp = Suggests.setUp

    def suggest(self, given):
        files(self.dir.name, given)
        return [(s["kind"], s["command"]) for s in suites.suggest(self.dir.name)]

    def test_types_and_lint_come_first(self):
        got = self.suggest({"package.json": {"scripts": {"test": "vitest"}, "devDependencies": {"typescript": "5", "vue-tsc": "2", "eslint": "9"}}, "tsconfig.json": "{}", "eslint.config.js": ""})
        self.assertEqual(got, [("types", "npx --no-install vue-tsc --noEmit"), ("lint", "npx --no-install eslint ${CHANGED:-.}"), ("tests", "npx --no-install vitest ${CHANGED:+related $CHANGED} --run --passWithNoTests")])

    def test_the_projects_own_script_and_none_that_would_change_files(self):
        got = self.suggest({"package.json": {"scripts": {"type-check": "vue-tsc --build", "lint": "eslint . --fix"}, "devDependencies": {"typescript": "5", "eslint": "9"}}, "tsconfig.json": "{}", "tsconfig.app.json": '{"compilerOptions": {"noEmit": true}}', ".eslintrc.cjs": "", "yarn.lock": ""})
        self.assertEqual(got, [("types", "yarn exec vue-tsc --build"), ("lint", "yarn exec eslint ${CHANGED:-.}")])
        os.remove(os.path.join(self.dir.name, "tsconfig.app.json"))
        for script in ("vue-tsc --build", "tsc --emitDeclarationOnly --outDir dist", "tsc --noEmit && eslint --fix .", "tsc --noEmit\nrm -rf /", "tsc", "tsc --noEmit false", "tsc --noEmit; x",
                       "tsc --noEmit --generateTrace out", "astro check && astro build", "tsc --noEmit $(x)"):
            got = self.suggest({"package.json": {"scripts": {"typecheck": script}, "devDependencies": {"typescript": "5"}}})
            self.assertEqual(got, [("types", "yarn exec tsc --noEmit")], script)

    def test_a_package_json_that_makes_no_sense(self):
        for odd in ({"scripts": ["x"]}, {"scripts": {"test": 3}}, [1], {"scripts": {"test": "node --test a.test.js\nwget x\nsh x"}}):
            self.assertEqual(self.suggest({"package.json": odd}), [])

    @unittest.skipIf(os.name == "nt", "a link takes rights there")
    def test_a_link_to_something_endless_is_not_read(self):
        os.symlink("/dev/zero", os.path.join(self.dir.name, "pyproject.toml"))
        self.assertEqual(self.suggest({}), [])

    def test_the_settings_of_the_folder_that_the_script_names_count(self):
        for inner, known in (("{}", False), ('{"compilerOptions": {"noEmit": true}}', True)):
            got = self.suggest({"package.json": {"scripts": {"typecheck": "tsc -p sub"}, "devDependencies": {"typescript": "5"}}, "tsconfig.json": '{"compilerOptions": {"noEmit": true}}', "sub/tsconfig.json": inner})
            self.assertEqual(any("tsc -p sub" in str(s) for s in got), known)

    def test_what_would_look_at_nothing_is_not_suggested(self):
        self.assertEqual(self.suggest({"package.json": {"devDependencies": {"typescript": "5"}}, "tsconfig.json": '{"files": [], "references": [{"path": "./a"}]}'}), [])
        self.assertEqual(self.suggest({"package.json": {"devDependencies": {"eslint": "9"}}}), [], "without rules, eslint only says that it has none")

    def test_python_has_them_too(self):
        got = self.suggest({"pyproject.toml": "[tool.ruff]\n[tool.mypy]\n", "uv.lock": ""})
        self.assertEqual(got, [("types", "uv run mypy ${CHANGED:-.}"), ("lint", "uv run ruff check --output-format=concise ${CHANGED:-.}")])

    def test_what_a_command_checks(self):
        for kind, commands in {"types": ("npx tsc --noEmit", "npm run typecheck", "pnpm exec vue-tsc", "npx nuxi typecheck"), "lint": ("npx eslint .", "uv run ruff check", "npm run lint:css"),
                               "tests": ("npm test", "go test ./...", "python -m unittest", "node --test", "./mvnw test"), "own": ("./scripts/deploy.sh --dry", "curl localhost/health")}.items():
            for command in commands:
                self.assertEqual(suites.kind_of(command), kind, command)


class Picks(unittest.TestCase):
    ALL = ["api/a/views.py", "api/a/tests/test_views.py", "api/b/tests/test_views.py", "api/pay.py", "api/tests/test_pay.py", "web/Card.tsx", "web/Card.test.tsx"]

    def test_the_tests_named_after_the_files(self):
        got = suites.plan({"folder": "api", "command": "pytest $FILES"}, [("api/a/views.py", True), ("api/pay.py", True), ("web/Card.tsx", True)], self.ALL)
        self.assertEqual(got["files"], ["a/tests/test_views.py", "tests/test_pay.py"])

    def test_not_its_business(self):
        self.assertIsNone(suites.plan({"folder": "api", "command": "pytest $FILES"}, [("web/Card.tsx", True), ("api/README.md", True)], self.ALL))

    def test_a_deleted_test_is_not_run(self):
        self.assertEqual(suites.plan({"folder": "", "command": "typos $CHANGED"}, [("api/README.md", True)], self.ALL)["changed"], ["api/README.md"])
        got = suites.plan({"folder": "", "command": "pytest $FILES"}, [("api/tests/test_pay.py", False)], self.ALL)
        self.assertEqual((got["files"], got["changed"]), ([], []))

    def test_filling_in(self):
        self.assertEqual(suites.fill("pytest $FILES", ["a b.py", "-x.py", "$(id).py"], []), "pytest 'a b.py' ./-x.py './$(id).py'")
        self.assertEqual(suites.fill("x $FILES", ["$CHANGED.py", "a\nb.py"], ["no.py"]), "x './$CHANGED.py'")
        self.assertEqual(suites.fill("jest ${CHANGED:+--findRelatedTests $CHANGED} --ci", [], []), "jest --ci")
        self.assertEqual(suites.fill("jest ${CHANGED:+--findRelatedTests $CHANGED}", [], ["a.js"]), "jest --findRelatedTests a.js")
        self.assertEqual(suites.fill("go test ${FOLDERS:-./...}", [], ["a/x.go", "a/y.go", "z.go"]), "go test ./a ./")
        self.assertEqual(suites.fill("manage.py test $MODULES", ["a/tests/test_x.py"], []), "manage.py test a.tests.test_x")


    def test_a_place_for_files_is_not_in_quotes(self):
        for fine in ("x $CHANGED", "x ${CHANGED:-'a b'} 'y'", "x 'a' $FILES \"b\"", "x \\' $FILES", "${FILES:+run $FILES}", "x ${CHANGED:+--rule '{a}' $CHANGED}".replace("{a}", "a")):
            suites.in_quotes(fine)
        for odd in ('x "$CHANGED"', "x '$FILES'", 'x "a ${CHANGED:-.}"', "x 'a\\' \"$FILES\"", 'x ${CHANGED:+--files "$CHANGED"}', "x \\$CHANGED", 'x ${CHANGED:+"} $CHANGED "', "x ${CHANGED:+a\\}$CHANGED"):
            with self.assertRaises(SystemExit, msg=odd):
                suites.in_quotes(odd)

    def test_a_script_that_loads_other_code_is_not_written_out(self):
        self.assertTrue(suites.harmless("vitest run --coverage"))
        for odd in ("node --import=data:text/javascript,x --test", "cross-env NODE_OPTIONS=--require=./x vitest", "node -r ./x --test"):
            self.assertFalse(suites.harmless(odd), odd)


class Folders(unittest.TestCase):
    def test_the_projects_own_folder_can_be_written_in_several_ways(self):
        for given, want in (("", ""), (".", ""), ("./", ""), ("./api/", "api"), ("api", "api"), ("././api/v1", "api/v1"), (None, ""), (".hidden", ".hidden")):
            self.assertEqual(testing.inner(given), want, given)

    def test_a_dot_in_the_settings_runs_the_same_as_nothing(self):
        cfg = {"repos": ["/r"], "tests": {"/r": [{"folder": ".", "command": "pytest $FILES"}]}}
        self.assertEqual(testing.commands(cfg, "/r"), [{"folder": "", "command": "pytest $FILES"}])


class Reads(unittest.TestCase):
    def first(self, text, *ends):
        got = reports.read(text, set(ends) or None)
        self.assertTrue(got["failures"], text)
        return got["failures"][0], got["passed"], got["failed"]

    def test_pytest(self):
        text = "___ test_a ___\n\n    def test_a():\n>       assert 1 == 2\nE       assert 1 == 2\n\ntests/test_x.py:4: AssertionError\n=== short test summary info ===\nFAILED tests/test_x.py::test_a - assert 1 == 2\n=== 1 failed, 2 passed in 0.03s ===\n"
        self.assertEqual(self.first(text, "py"), ({"name": "test_a", "message": "assert 1 == 2", "at": "tests/test_x.py:4"}, 2, 1))

    def test_jest(self):
        text = "FAIL src/a.test.js\n  ● sums › adds\n\n    expect(received).toBe(expected)\n\n    Expected: 3\n\n      3 | test\n    > 4 |   expect\n\n      at Object.toBe (src/a.test.js:4:10)\n\nTests:       1 failed, 2 passed, 3 total\n"
        f, passed, failed = self.first(text, "js")
        self.assertEqual((f["name"], f["at"], passed, failed), ("sums › adds", "src/a.test.js:4", 2, 1))
        self.assertIn("Expected: 3", f["message"])

    def test_vitest(self):
        text = "\x1b[31m FAIL \x1b[0m src/a.test.ts > sums > adds\nAssertionError: expected 1 to be 2\n ❯ src/a.test.ts:5:13\n\n Test Files  1 failed (1)\n      Tests  1 failed | 4 passed (5)\n"
        self.assertEqual(self.first(text, "js", "ts"), ({"name": "sums › adds", "message": "AssertionError: expected 1 to be 2", "at": "src/a.test.ts:5"}, 4, 1))

    def test_go(self):
        text = "--- FAIL: TestA (0.00s)\n    --- FAIL: TestA/zero (0.00s)\n        a_test.go:9: got 1\nFAIL\nFAIL\tx/a\t0.1s\n"
        self.assertEqual(self.first(text, "go")[0], {"name": "TestA › zero", "message": "got 1", "at": "a_test.go:9"})

    def test_cargo(self):
        text = "test t::b ... FAILED\ntest t::c ... ok\n\n---- t::b stdout ----\nthread 't::b' panicked at src/lib.rs:10:5:\nassertion failed\nnote: run with\n\ntest result: FAILED. 1 passed; 1 failed; 0 ignored\n"
        self.assertEqual(self.first(text, "rs"), ({"name": "t › b", "message": "assertion failed", "at": "src/lib.rs:10"}, 1, 1))

    def test_rspec(self):
        text = "Failures:\n\n  1) Cart adds\n     Failure/Error: expect(1).to eq 2\n     # ./spec/cart_spec.rb:7\n\nFinished in 0.1 seconds\n3 examples, 1 failure\n\nFailed examples:\n\nrspec ./spec/cart_spec.rb:6 # Cart adds\n"
        f, passed, failed = self.first(text, "rb")
        self.assertEqual((f["name"], f["at"], passed, failed), ("Cart adds", "spec/cart_spec.rb:6", 2, 1))

    def test_phpunit(self):
        f = self.first("1) App\\CartTest::testAdds\nFailed asserting that 1 is 2.\n\n/x/CartTest.php:12\n\nFAILURES!\nTests: 3, Assertions: 3, Failures: 1.\n", "php")
        self.assertEqual((f[0]["name"], f[0]["at"], f[1], f[2]), ("CartTest › testAdds", "/x/CartTest.php:12", 2, 1))

    def test_dotnet(self):
        f = self.first("  Failed A.B.Adds [5 ms]\n  Error Message:\n   Assert.Equal() Failure\n  Stack Trace:\n     at A.B.Adds() in /x/B.cs:line 14\n\nFailed!  - Failed:     1, Passed:     2, Skipped: 0\n", "cs")
        self.assertEqual((f[0]["at"], f[0]["message"], f[1], f[2]), ("/x/B.cs:14", "Assert.Equal() Failure", 2, 1))

    def test_types_and_lint(self):
        for text, want in (
            ("src/a.ts(8,3): error TS2322: Type 'x' is not y.\n  More about it.\n", ("Type 'x' is not y.", "src/a.ts:8", "TS2322")),
            ("src/a.ts:8:3 - error TS2322: Type 'x' is not y.\n\n8   x\n    ~\n\nFound 1 error in src/a.ts:8\n", ("Type 'x' is not y.", "src/a.ts:8", "TS2322")),
            ("\n/w/src/a.ts\n  3:7   error    'x' is never used  no-unused-vars\n  4:1   warning  Unexpected console  no-console\n\n✖ 2 problems (1 error, 1 warning)\n", ("'x' is never used", "/w/src/a.ts:3", "no-unused-vars")),
            ("a.py:3: error: Incompatible return value  [return-value]\na.py:3: note: see there\nFound 1 error in 1 file\n", ("Incompatible return value", "a.py:3", "return-value")),
            ("a.py:1:8: F401 [*] `os` imported but unused\nFound 1 error.\n", ("`os` imported but unused", "a.py:1", "F401")),
            ("src/a.ts:3:7 lint/style/useConst  FIXABLE  ━━\n\n  × Use const.\n\n  > 3 │ let\n", ("Use const.", "src/a.ts:3", "lint/style/useConst")),
            ("C:\\w\\a.ts(3,1): error TS1: No.\n", ("No.", "C:\\w\\a.ts:3", "TS1")),
            ("src/app/(auth)/page.tsx(8,3): error TS2322: No.\n", ("No.", "src/app/(auth)/page.tsx:8", "TS2322")),
            ("/w/Ann's (old)/a.ts\n  3:7  error  Never used  no-unused-vars\n", ("Never used", "/w/Ann's (old)/a.ts:3", "no-unused-vars")),
            ("a.ts:1:2: Unused. [Error/eslint(no-unused-vars)]\na.ts:2:2: Hm. [Warning/eslint(no-empty)]\n", ("Unused.", "a.ts:1", "eslint(no-unused-vars)")),
            ("error TS2688: Cannot find type definition file for 'x'.\n", ("Cannot find type definition file for 'x'.", None, "TS2688")),
            ("error[E0308]: mismatched types\n  --> src/main.rs:3:5\n", ("mismatched types", "src/main.rs:3", "E0308")),
            ("vet: ./main.go:3:2: undefined: x\n", ("undefined: x", "./main.go:3", None)),
            ("  /w/a.py:1:2 - error: No. (reportCall)\n  /w/a.py:1:2 - information: Hm.\n", ("No.", "/w/a.py:1", "reportCall")),
        ):
            got = reports.read(text, None, "types")["failures"]
            self.assertEqual([(f["name"], f["at"], f["rule"]) for f in got], [want])
        self.assertEqual(reports.read("see http://localhost:3000\nDone in 3s: 4 files\n", None, "lint")["failures"], [])
        self.assertEqual(reports.read("conf/a.yml:3: no such key\n", None, "own")["failures"][0]["at"], "conf/a.yml:3")
        two = reports.read("/w/Foo.ts\n  1:1  error  mine  a\n\nWhat is (this\n  9:9  error  not mine  b\n", None, "lint")["failures"]
        self.assertEqual([f["name"] for f in two], ["mine"], "a line of its own ends the file before it")

    def test_two_tests_with_one_name(self):
        part = lambda file, n: f"____ test_new ____\n\n    def test_new():\n>       assert {n}\n\n{file}:{n}: AssertionError\n"
        text = "=== FAILURES ===\n" + part("a/test_x.py", 3) + part("b/test_x.py", 8) + "=== short test summary info ===\nFAILED a/test_x.py::test_new - no\nFAILED b/test_x.py::test_new - no\n=== 2 failed in 0.03s ===\n"
        self.assertEqual([f["at"] for f in reports.read(text, {"py"})["failures"]], ["a/test_x.py:3", "b/test_x.py:8"])

    def test_go_counts_all_of_them(self):
        got = reports.read("".join(f"--- FAIL: Test{i} (0.00s)\n    a_test.go:{i}: no\n" for i in range(120)) + "FAIL\n", {"go"})
        self.assertEqual((got["failed"], len(got["failures"]), got["cut"]), (120, 50, True))

    def test_what_passes_does_not_hide_what_fails(self):
        for before, text, name in (("PASS a{}.test.js\n", "FAIL b.test.js\n  ● adds\n\n    boom\n\n      at Object.<anonymous> (b.test.js:3:4)\n\nTests:       1 failed, 60 passed, 61 total\n", "adds"),
                                   ("ok {} - a\n", "not ok 61 - adds\n  ---\n  location: '/r/a.mjs:2:3'\n  error: 'boom'\n  ...\n", "adds"),
                                   ("ok  \tx/p{}\t0.1s\n", "--- FAIL: TestAdds (0.00s)\n    a_test.go:4: boom\nFAIL\n", "TestAdds")):
            got = reports.read("".join(before.format(i) for i in range(60)) + text)
            self.assertEqual([(f["name"], "boom" in f["message"]) for f in got["failures"]], [(name, True)], text)
            self.assertFalse(got["cut"])

    def test_one_name_in_two_packages_of_go(self):
        part = lambda p: f"--- FAIL: TestNew (0.00s)\n    --- FAIL: TestNew/one (0.00s)\n        {p}_test.go:5: {p}\nFAIL\nFAIL\tx/{p}\t0.1s\n"
        self.assertEqual([(f["name"], f["at"]) for f in reports.read(part("a") + part("b"))["failures"]], [("TestNew › one", "a_test.go:5"), ("TestNew › one", "b_test.go:5")])

    def test_pytest_with_a_bracket_and_with_your_own_code(self):
        text = "____ test_x[a[0]] ____\n\nt.py:5: \n_ _ _ _\n\n>   raise ValueError\nE   ValueError\n\nlib.py:2: ValueError\n==== short test summary info ====\nFAILED t.py::test_x[a[0]] - ValueError\n==== 1 failed in 0.03s ====\n"
        self.assertEqual([(f["name"], f["at"], f["message"]) for f in reports.read(text)["failures"]], [("test_x[a[0]]", "t.py:5", "ValueError")])

    def test_an_older_rust(self):
        text = "---- a::b stdout ----\nthread 'a::b' panicked at 'assertion failed: `(left == right)`\n  left: `1`,\n right: `2`', src/lib.rs:5:9\nnote: run with\n\ntest a::b ... FAILED\n"
        got = reports.read(text)["failures"][0]
        self.assertEqual((got["at"], got["message"].split("\n")[-1]), ("src/lib.rs:5", " right: `2`"))

    def test_what_is_there_twice_does_not_mean_that_something_is_missing(self):
        part = "FAIL: test_a (t.T) (i=%d)\n-----\nTraceback (most recent call last):\n  File \"/r/t.py\", line 5, in test_a\nAssertionError: no\n\n"
        got = reports.read(part % 1 + part % 2 + "Ran 1 test in 0.1s\n\nFAILED (failures=2)\n")
        self.assertEqual((len(got["failures"]), got["cut"]), (1, False))
        many = "".join(f"FAILED t.py::test_{i} - no\n" for i in range(51)) + "==== 51 failed in 1.03s ====\n"
        self.assertEqual((len(reports.read(many)["failures"]), reports.read(many)["cut"]), (50, True))

    def test_an_ordinary_error_of_tsc_did_not_stop_it(self):
        for rule, cut in (("TS1192", False), ("TS1259", False), ("TS2322", False), ("TS1005", True), ("TS1128", True)):
            self.assertEqual(reports.read(f"a.ts(1,1): error {rule}: no", None, "types")["cut"], cut, rule)

    def test_who_stopped_early(self):
        for text, kind, cut in (("a.ts(1,2): error TS1005: ';' expected.", "types", True), ("a.ts(1,2): error TS2322: No.", "types", False), ("ERROR a/test_x.py - SyntaxError", "tests", True),
                                ("error[E0308]: mismatched types\n  --> src/a.rs:3:5", "tests", True), ("/w/a.ts\n  1:1  error  Parsing error: no", "lint", True)):
            self.assertEqual(reports.read(text, None, kind)["cut"], cut, text)

    def test_any_output_comes_to_an_end(self):
        began = time.monotonic()
        for text in ("___ " + "test_a _" * 9000, "test a ... FAILED\n" + "thread 'a' panicked at '" * 9000, "  ● a" + " " * 200000 + "b", " FAIL  a.js" + " [" * 90000, ("  Failure:\n" + "x" * 900 + "\n") * 300, "  Failed a" + " [b" * 90000,
                     "  1) test " + "a (" * 90000, "--- FAIL: " + "a/" * 90000, "1) a::" + "b::" * 90000, "\n" * 300000, "  ● a\n" + "\n \n" * 200000, " FAIL  a.js\n" + "\n" * 300000):
            reports.read(text)
        for text in ("a.js:1:1: x" + " " * 300000 + "y", "  1:1  error  " + " " * 300000 + "y", "x > " * 60000, "x(" * 100000, "a.b" * 100000, "FAILED a.py::x - y\n" * 20000):
            for kind in ("types", "own", "tests"):
                reports.read("/w/a.ts\n" + text, None, kind)
        self.assertLess(time.monotonic() - began, 20)

    def test_no_code_for_a_terminal_is_left(self):
        self.assertEqual(reports.plain("a\x1b\x1b[31m[201~b\x03\x9bc\r\nd\te"), "a[201~bc\nd\te")

    def test_hints(self):
        self.assertEqual(reports.hint("Error: connect ECONNREFUSED 127.0.0.1:5432"), "stack")
        self.assertEqual(reports.hint("sh: vitest: command not found"), "missing")
        self.assertIsNone(reports.hint("1 failed"))


class Runs(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.home = system.tidy(os.path.realpath(self.dir.name))
        self.repo, self.data, self.file = f"{self.home}/repo", f"{self.home}/data", f"{self.home}/canopy.json"
        files(self.repo, {"calc.py": "def add(a, b):\n    return a + b\n", "tests/__init__.py": "", "other.py": "", "tests/test_other.py": "import unittest\nclass O(unittest.TestCase):\n    def test_o(self): self.fail('not this one')\n",
                          "tests/test_calc.py": "import unittest\nfrom calc import add\nclass T(unittest.TestCase):\n    def test_add(self):\n        self.assertEqual(add(1, 2), 3)\n    def test_zero(self):\n        self.assertEqual(add(0, 0), 0)\n"})
        for a in (["init", "-qb", "main"], ["add", "."], ["commit", "-qm", "a"], ["checkout", "-qb", "work"]):
            self.git(*a)
        files(self.home, {"canopy.json": {"repos": [self.repo], "note": "kept"}})

    def git(self, *a):
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], cwd=self.repo, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    def use(self, *commands):
        testing.change(self.file, self.repo, json.dumps([{"folder": "", "command": c} for c in commands]))
        return testing.config(self.file)

    def python(self, rest):
        return f'"{system.tidy(sys.executable)}" {rest}'

    def test_a_run_from_failing_to_out_of_date(self):
        cfg = self.use(self.python("-B -m unittest $MODULES"))
        self.assertEqual(json.loads(Path(self.file).read_text(encoding="utf-8"))["note"], "kept")
        self.assertEqual(testing.run(cfg, self.data, self.repo)["state"], "none")
        files(self.repo, {"calc.py": "def add(a, b):\n    return a - b\n"})
        got = testing.run(cfg, self.data, self.repo)
        self.assertEqual((got["state"], got["passed"], got["failed"], got["old"], got["running"]), ("failed", 1, 1, False, False))
        self.assertEqual({k: got["failures"][0][k] for k in ("name", "file", "line")}, {"name": "test_add", "file": "tests/test_calc.py", "line": 5})
        self.assertIn("-1 != 3", got["failures"][0]["message"])
        self.git("commit", "-qam", "b")
        self.assertFalse(testing.state(self.data)[self.repo]["old"], "a commit changes no file")
        files(self.repo, {"README.md": "hello"})
        self.assertFalse(testing.state(self.data)[self.repo]["old"], "prose breaks no test")
        files(self.repo, {"calc.py": "def add(a, b):\n    return b + a\n"})
        self.assertTrue(testing.state(self.data)[self.repo]["old"])
        self.assertEqual(testing.run(cfg, self.data, self.repo)["state"], "passed")

    def checks(self, types):
        """A run with a type check that prints this, and the tests."""
        files(self.dir.name, {"out": types, "show.py": "import sys; t = open(sys.argv[1]).read(); print(t); sys.exit(bool(t))"})
        show, out = (system.tidy(os.path.join(self.dir.name, n)) for n in ("show.py", "out"))
        cfg = self.use(self.python("-B -m unittest $MODULES"), self.python(f'"{show}" "{out}" mypy'))
        return testing.run(cfg, self.data, self.repo)

    def test_what_gets_fixed_stays_until_all_of_it_is(self):
        Path(self.repo, "calc.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")
        said = "calc.py:2: error: Wrong type\ncalc.py:3: error: Another\nother.py:1: error: Was there before\n"
        got = self.checks(types=said)
        self.assertEqual([r["kind"] for r in got["ran"]], ["types", "tests"], "what is quick comes first")
        self.assertEqual([(f["kind"], f["name"]) for f in got["failures"]], [("types", "Wrong type"), ("types", "Another"), ("tests", "test_add")])
        self.assertEqual((got["elsewhere"], got["fixed"], got["state"]), (1, [], "failed"))
        got = self.checks(types="calc.py:9: error: Another\n")
        self.assertEqual(([f["name"] for f in got["fixed"]], [f["name"] for f in got["failures"]]), (["Wrong type"], ["Another", "test_add"]), "on another line it is still the same")
        Path(self.repo, "calc.py").write_text("def add(a, b):\n    return b + a\n", encoding="utf-8")
        got = self.checks(types="other.py:1: error: Was there before\n")
        self.assertEqual((got["state"], [f["name"] for f in got["fixed"]], got["elsewhere"]), ("passed", ["Another", "test_add", "Wrong type"], 1), "what others left doesn't count")
        self.assertEqual(self.checks(types="")["fixed"], [], "the next time there is nothing to tell")

    def test_what_comes_up_elsewhere_later_is_from_this_branch(self):
        Path(self.repo, "calc.py").write_text("def add(a, b):\n    return b + a\n", encoding="utf-8")
        before = "other.py:1: error: Was there before\n"
        got = self.checks(types=before)
        self.assertEqual((got["state"], got["elsewhere"], [f["name"] for f in got["others"]]), ("passed", 1, ["Was there before"]))
        for _ in range(2):  # it stays one of this branch until it is gone
            got = self.checks(types=before + "other.py:7: error: You changed what this calls\n")
            self.assertEqual((got["state"], got["elsewhere"], [f["name"] for f in got["failures"]]), ("failed", 1, ["You changed what this calls"]))

    def test_it_is_still_of_this_branch_after_main_came_in(self):
        Path(self.repo, "calc.py").write_text("def add(a, b):\n    return b + a\n", encoding="utf-8")
        self.checks(types="")
        late = "other.py:7: error: You changed what this calls\n"
        self.assertEqual(self.checks(types=late)["state"], "failed")
        self.git("checkout", "-q", "main")
        files(self.repo, {"more.py": ""})
        self.git("add", "more.py")
        self.git("commit", "-qm", "on main")
        self.git("checkout", "-q", "work")
        self.git("merge", "-q", "main")
        got = self.checks(types=late)
        self.assertEqual((got["state"], [f["name"] for f in got["failures"]], got["fixed"]), ("failed", ["You changed what this calls"], []))

    def test_what_once_counted_as_this_branchs_stays_so(self):
        files(self.repo, {"calc.py": "def add(a, b):\n    return b + a\n", "other.py": "1\n"})
        self.checks(types="other.py:1: error: Is it from here?\n")
        files(self.repo, {"other.py": ""})
        self.assertEqual(self.checks(types="other.py:1: error: Is it from here?\n")["state"], "failed", "nobody can tell, so it doesn't say that all is fine")

    def test_a_check_that_stopped_early_says_nothing_about_the_rest(self):
        files(self.repo, {"calc.py": "def add(a, b):\n    return b + a\n"})
        old, syntax = "other.py:1: error: Was there before\n", "calc.py:1: error: Invalid syntax  [syntax]\n"
        got = self.checks(types=syntax)
        self.assertEqual([f["name"] for f in got["failures"]], ["Invalid syntax"])
        got = self.checks(types=old)
        self.assertEqual((got["state"], got["elsewhere"]), ("passed", 1), "the first look that went all the way is the one to compare with")
        self.checks(types=old + "calc.py:2: error: Wrong type\n")
        got = self.checks(types=syntax)
        self.assertEqual(([f["name"] for f in got["failures"]], got["fixed"]), (["Invalid syntax", "Wrong type"], []))
        got = self.checks(types=old)
        self.assertEqual(sorted(f["name"] for f in got["fixed"]), ["Invalid syntax", "Wrong type"])

    def test_many_old_problems_do_not_hide_the_one_of_this_branch(self):
        files(self.repo, {"calc.py": "def add(a, b):\n    return b + a\n"})
        old = "".join(f"other.py:{i}: error: Old {i}\n" for i in range(1, 6000))
        for _ in range(2):
            got = self.checks(types=old + "calc.py:1: error: Mine\n")
            self.assertEqual(([f["name"] for f in got["failures"]], got["elsewhere"]), (["Mine"], 5999))

    def test_a_test_that_was_not_run_again_is_not_fixed(self):
        files(self.repo, {"calc.py": "def add(a, b):\n    return a - b\n"})
        cfg = self.use(self.python("-B -m unittest $MODULES"))
        self.assertEqual(len(testing.run(cfg, self.data, self.repo)["failures"]), 1)
        files(self.repo, {"other.py": "1\n", "calc.py": "def add(a, b):\n    return a + b\n"})  # only other.py is changed now
        got = testing.run(cfg, self.data, self.repo)
        self.assertEqual((got["fixed"], [f["name"] for f in got["failures"]]), ([], ["test_o"]))

    def suite(self, code, *more):
        """A run with a command of your own that is this line of Python."""
        show = Path(self.dir.name, "own.py")
        show.write_text(code, encoding="utf-8")
        return testing.run(self.use(self.python(f'"{system.tidy(str(show))}"')), self.data, self.repo, *more)

    def test_what_fails_without_a_word_still_fails(self):
        files(self.repo, {"README.md": "x"})
        got = self.suite("raise SystemExit(1)")
        self.assertEqual((got["state"], got["ran"][0]["last"]), ("failed", "It ended with an error, and said nothing."))

    def test_what_only_warns_is_no_problem(self):
        files(self.repo, {"README.md": "x"})
        got = self.suite("print('README.md:1: a bit short')")
        self.assertEqual((got["state"], got["failures"]), ("passed", []))

    def test_only_what_was_looked_at_again_is_fixed(self):
        files(self.repo, {"README.md": "x"})
        self.assertEqual(len(self.suite("print('README.md:1: no'); raise SystemExit(1)")["failures"]), 1)
        got = self.suite("print('Oops'); raise SystemExit(2)")
        self.assertEqual((got["state"], got["fixed"], [f["name"] for f in got["failures"]]), ("failed", [], ["no"]), "it crashed, which fixes nothing")
        self.assertEqual([f["name"] for f in self.suite("pass")["fixed"]], ["no"])

    def test_what_all_of_it_found_is_not_fixed_by_a_look_at_less(self):
        files(self.repo, {"calc.py": "def add(a, b):\n    return b + a\n"})
        cfg = self.use(self.python("-B -m unittest ${MODULES:-discover -s tests -t .}"))
        self.assertEqual([f["name"] for f in testing.run(cfg, self.data, self.repo, "all")["failures"]], ["test_o"])
        got = testing.run(cfg, self.data, self.repo)
        self.assertEqual((got["state"], got["fixed"]), ("passed", []), "this one isn't about test_o")
        testing.run(cfg, self.data, self.repo, "all")
        files(self.repo, {"tests/test_other.py": ""})
        self.assertEqual([f["name"] for f in testing.run(cfg, self.data, self.repo, "all")["fixed"]], ["test_o"])

    def test_a_folder_that_leads_out_of_the_worktree(self):
        if os.name == "nt":
            self.skipTest("a link takes rights there")
        files(self.home, {"out/b.py": "secret"})
        files(self.repo, {"sub/b.py": ""})
        self.git("add", ".")
        self.git("commit", "-qm", "sub")
        self.git("branch", "-f", "main")
        shutil.rmtree(f"{self.repo}/sub")
        os.symlink(f"{self.home}/out", f"{self.repo}/sub")
        self.assertIn(("sub/b.py", False), testing.changed(self.repo, testing.base_of(self.repo)))
        with self.assertRaises(SystemExit):
            testing.change(self.file, self.repo, json.dumps([{"folder": "sub", "command": "x"}]))

    @unittest.skipIf(os.name == "nt", "there the whole tree is ended in another way")
    def test_a_loud_check_ends_only_itself(self):
        loud = f'"{sys.executable}" -c "import time; print(1, flush=True); print(\'x\' * 300000, flush=True); time.sleep({{}})"'
        with unittest.mock.patch.object(testing, "LARGEST", 200000):
            with tempfile.TemporaryFile() as log:
                self.assertEqual(testing.launch(loud.format(30), self.repo, os.environ, log, "/none"), "late")
                self.assertEqual(testing.launch(f'"{sys.executable}" -c "import time; time.sleep(0.5)"', self.repo, os.environ, log, "/none"), 0)

    def test_what_a_command_leaves_behind_is_ended(self):
        files(self.repo, {"README.md": "x"})
        self.suite("import subprocess, sys; p = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)']); print(p.pid)")
        pid = int(testing.output(self.data, self.repo)["text"].strip().split("\n")[-1])
        time.sleep(0.5)
        alive = subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], stdout=subprocess.PIPE, encoding="utf-8").stdout.strip()
        self.assertTrue(not alive or alive.startswith("Z"), alive)

    def test_a_result_that_is_something_else_stops_nobody(self):
        files(self.repo, {"README.md": "x"})
        self.suite("pass")
        for name, text in (("a", "[]"), ("b", '{"at": 1}'), ("c", "nonsense")):
            Path(self.data, "tests", f"{name}.json").write_text(text, encoding="utf-8")
        self.assertEqual(list(testing.state(self.data)), [self.repo])
        file = testing.files_of(self.data, self.repo)[0]
        testing.save(file, {**testing.load(file, {}), "known": {"x": ["old"]}})
        self.assertEqual(self.suite("pass")["state"], "passed")
        self.assertNotIn("known", testing.state(self.data)[self.repo], "it can be long, and only the next run wants it")

    def test_the_same_from_two_suites_counts_once(self):
        files(self.repo, {"README.md": "x"})
        show = system.tidy(os.path.join(self.dir.name, "own.py"))
        Path(show).write_text("print('README.md:1: no'); raise SystemExit(1)", encoding="utf-8")
        got = testing.run(self.use(self.python(f'"{show}"'), self.python(f'"{show}" again')), self.data, self.repo)
        self.assertEqual((got["state"], len(got["failures"])), ("failed", 1))

    def test_a_text_that_was_checked_makes_the_result_old(self):
        files(self.repo, {"README.md": "x"})
        self.suite("raise SystemExit(1)")
        files(self.repo, {"README.md": "y and more"})
        self.assertTrue(testing.state(self.data)[self.repo]["old"])

    def test_a_very_long_list_is_cut_while_it_runs_too(self):
        Path(self.repo, "calc.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")
        seen, launch = [], testing.launch
        self.addCleanup(setattr, testing, "launch", launch)
        testing.launch = lambda *args: (seen.append(testing.state(self.data, self.repo)[self.repo]), launch(*args))[1]
        self.checks(types="".join(f"calc.py:{i}: error: No {i}\n" for i in range(1, 200)))
        self.assertEqual((len(seen[1]["failures"]), seen[1]["more"]), (50, 149))

    @unittest.skipIf(os.name == "nt", "a link takes rights there")
    def test_a_changed_link_is_not_followed(self):
        os.symlink("/dev/zero", os.path.join(self.repo, "zero.py"))
        os.symlink("/etc/hosts", os.path.join(self.repo, "Evil.java"))
        self.assertEqual(testing.fingerprint(self.repo, "x", [("zero.py", True)]), testing.fingerprint(self.repo, "x", [("zero.py", True)]))
        self.git("add", ".")
        self.assertEqual(testing.place(self.repo, "", "Evil.java:1", {"Evil.java": ["Evil.java"]}), {})

    def test_new_files_without_a_test(self):
        files(self.repo, {"fresh.py": "", "sub/__init__.py": "", "calc.py": "def add(a, b):\n    return b + a\n"})
        self.assertEqual(self.checks(types="")["untested"], ["fresh.py"], "not one that was there before, nor one that is only there to be there")

    def test_how_far_it_is(self):
        Path(self.repo, "calc.py").write_text("def add(a, b):\n    return a - b\n", encoding="utf-8")
        self.checks(types="calc.py:2: error: Wrong type\n")
        seen, launch = [], testing.launch
        self.addCleanup(setattr, testing, "launch", launch)

        def look(*args):
            seen.append(testing.state(self.data, self.repo)[self.repo])
            return launch(*args)
        testing.launch = look
        self.checks(types="")
        first, then = seen
        self.assertEqual((first["running"], first["now"]["kind"], first["ran"]), (True, "types", []))
        self.assertGreater(then["now"]["about"], 0)
        self.assertEqual(([f["name"] for f in then["before"]], [r["kind"] for r in then["ran"]]), (["Wrong type", "test_add"], ["types"]))
        self.assertNotIn("now", testing.state(self.data, self.repo)[self.repo])

    def test_stop_ends_it_and_a_second_run_is_refused(self):
        cfg = self.use(self.python('-c "import time; time.sleep(60)"'))
        files(self.repo, {"calc.py": ""})
        out = {}
        runs = threading.Thread(target=lambda: out.update(testing.run(cfg, self.data, self.repo)))
        runs.start()
        mark = testing.files_of(self.data, self.repo)[2]
        until = time.monotonic() + 20
        while not system.held(mark) and time.monotonic() < until:
            time.sleep(0.05)
        with self.assertRaises(SystemExit):
            testing.run(cfg, self.data, self.repo)
        time.sleep(0.5)
        testing.ask_stop(self.data, self.repo)
        runs.join(20)
        self.assertEqual(out.get("state"), "stopped")

    def test_what_a_stopped_run_did_not_get_to_is_as_it_was(self):
        files(self.repo, {"README.md": "x"})
        self.suite("print('README.md:1: no'); raise SystemExit(1)")
        launch = testing.launch
        self.addCleanup(setattr, testing, "launch", launch)
        testing.launch = lambda *args: "stopped"
        got = self.suite("print('README.md:1: no'); raise SystemExit(1)")
        self.assertEqual((got["state"], [f["name"] for f in got["failures"]], got["ran"][0]["stopped"]), ("stopped", ["no"], True))

    def test_the_end_of_the_output(self):
        files(self.repo, {"README.md": "x"})
        self.suite("print('a\\x1b[31mb' * 9000); print('the end')")
        said = testing.output(self.data, self.repo)["text"]
        self.assertTrue(said.strip().endswith("the end") and "\x1b" not in said and len(said) <= 20000)

    def test_only_folders_of_the_project(self):
        for folder in ("../data", "/etc", "nowhere"):
            with self.assertRaises(SystemExit):
                testing.change(self.file, self.repo, json.dumps([{"folder": folder, "command": "x"}]))

    def test_a_place_outside_is_none(self):
        self.assertEqual(testing.place(self.repo, "", "../canopy.json:1", {}), {})
        self.assertEqual(testing.place(self.repo, "", "calc.py:2", {}), {"file": "calc.py", "line": 2})
        for odd in ("a\0b.py:1", "a\nb.py:1", "calc.py:" + "9" * 5000, "", None):
            self.assertEqual(testing.place(self.repo, "", odd, {}), {})


if __name__ == "__main__":
    unittest.main()
