"""Run: python3 -m unittest discover -s tests. Which file of a branch uses which, read from real files in a repository of its own."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mod"))
sys.dont_write_bytecode = True
import map as maps


class Map(unittest.TestCase):
    def setUp(self):
        self.dir = Path(os.path.realpath(tempfile.mkdtemp()))
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)
        self.root = self.dir / "shop"
        patch = mock.patch.object(maps, "KEEP", str(self.dir / "map"))
        patch.start()
        self.addCleanup(patch.stop)
        self.root.mkdir()
        self.git("init", "-q")

    def git(self, *args):
        return subprocess.run(["git", "-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", "-C", str(self.root), *args], check=True, capture_output=True, encoding="utf-8").stdout.strip()

    def write(self, files):
        for name, text in files.items():
            file = self.root / name
            if text is None:
                file.unlink()
            else:
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(text, encoding="utf-8")

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", "x")
        return self.git("rev-parse", "HEAD")

    def uses(self, path, files):
        self.write(files)
        return maps.Project(str(self.root)).uses(path)

    def test_every_way_to_import(self):
        self.assertEqual(self.uses("src/a.ts", {
            "src/a.ts": """import b from "./b"; import { c } from './c.js'
                import "./d.css"
                export * from "./e"
                const f = () => import("./f.vue"), g = require("./g.json"), h = await import(/* webpackChunkName: "h" */ "./h")
                // import no from "./no"
                /* import no from "./no" */
                const text = "http://x.y"; const say = `import no from "./no"`, other = "import no from './no'", p = /[/*`]/
                import type { I } from "./i"; import fs from "node:fs"; import x from "react"; import up from "../up"; import out from "../../out" """,
            **{f"src/{n}": "" for n in ("b.ts", "c.ts", "d.css", "e/index.ts", "f.vue", "g.json", "h.tsx", "i.d.ts", "no.ts")}, "up.js": ""}),
            ["src/b.ts", "src/c.ts", "src/d.css", "src/e/index.ts", "src/f.vue", "src/g.json", "src/h.tsx", "src/i.d.ts", "up.js"])

    def test_short_paths(self):
        files = {"tsconfig.json": '{\n  // the usual\n  "extends": "./tsconfig.base.json", "compilerOptions": {"paths": {"@ui/*": ["./packages/ui/src/*"], "config": ["./src/config.ts"],},},\n}',
                 "tsconfig.base.json": '{"compilerOptions": {"baseUrl": "."}}', "package.json": '{"name": "shop"}', "packages/ui/package.json": '{"name": "@shop/ui"}',
                 "src/a.ts": 'import "@ui/Button"; import "config"; import "@/b"; import "src/c"; import "@shop/ui"; import "@shop/ui/Button"; import "#nowhere"; import "@other/x"',
                 "packages/ui/src/Button.tsx": "", "packages/ui/src/index.ts": "", "src/config.ts": "", "src/b.ts": "", "src/c.ts": ""}
        self.assertEqual(self.uses("src/a.ts", files), ["packages/ui/src/Button.tsx", "src/config.ts", "src/b.ts", "src/c.ts", "packages/ui/src/index.ts"])

    def test_what_nuxt_and_vue_find_by_name(self):
        files = {"package.json": '{"devDependencies": {"nuxt": "4"}}', "app/composables/useCart.ts": "export const useCart = () => {}", "app/utils/money.ts": "export function euro() {}\nexport { a as cents }",
                 "app/components/base/BaseButton.vue": "", "app/components/cart/row/RowItem.vue": "", "app/components/shop/Header.vue": "", "app/components/Header.vue": "", "app/components/Used.vue": "",
                 "app/pages/index.vue": """<script setup lang="ts">
                    import Used from "~/components/Used.vue"
                    const { rows } = useCart() // euro
                    </script>
                    <template><BaseButton /><cart-row-item v-for="r in rows">{{ cents(r) }}</cart-row-item><ShopHeader /><Used /><NuxtLink /><!-- <Header /> --></template>"""}
        self.assertEqual(self.uses("app/pages/index.vue", files), ["app/components/Used.vue", "app/components/base/BaseButton.vue", "app/components/cart/row/RowItem.vue", "app/components/shop/Header.vue",
                                                                   "app/composables/useCart.ts", "app/utils/money.ts"])
        self.write({"package.json": '{"dependencies": {"vue": "3"}}'})
        self.assertNotIn("app/composables/useCart.ts", maps.Project(str(self.root)).uses("app/pages/index.vue"), "without Nuxt nothing finds a composable by itself")

    def test_python_and_styles(self):
        files = {"app/main.py": '"""import no"""\nimport os, app.models as m\nfrom . import views\nfrom .deep.thing import (One,  # both\n    Two)\nfrom app import models\nimport helper', "app/__init__.py": "", "app/models.py": "", "app/views.py": "",
                 "app/deep/thing.py": "", "tools/helper.py": "", "no.py": "", "css/a.scss": '@use "b"; @import "./c.css"; /* @use "no" */', "css/_b.scss": "", "css/c.css": ""}
        self.assertEqual(self.uses("app/main.py", files), ["app/models.py", "app/views.py", "app/deep/thing.py", "tools/helper.py"])
        self.assertEqual(maps.Project(str(self.root)).uses("css/a.scss"), ["css/_b.scss", "css/c.css"])

    def test_a_branch(self):
        self.write({"src/router.ts": 'import "./Page"', "src/Page.ts": 'import "./mid"', "src/mid.ts": 'import "./deep"', "src/deep.ts": "", "src/Other.ts": 'import "./deep"; import "./old"', "src/old.ts": "", "README.md": "", ".gitignore": "ignored"})
        since = self.commit()
        self.write({"src/deep.ts": "// changed", "src/old.ts": None, "ignored/x.ts": ""})
        self.commit()
        self.write({"src/Page.ts": 'import "./mid"; import "./fresh"; import "./tile"', "src/fresh.ts": "", "tests/deep.test.ts": 'import "../src/deep"'})  # not committed yet
        got = maps.read(str(self.root), since)
        files = {f["path"]: f for f in got["files"]}
        self.assertEqual({p: f["status"] for p, f in files.items()}, {"src/Page.ts": "M", "src/deep.ts": "M", "src/fresh.ts": "A", "src/old.ts": "D", "tests/deep.test.ts": "A"})
        self.assertEqual(files["src/Page.ts"]["uses"], ["src/mid.ts", "src/fresh.ts"])
        self.assertEqual(got["between"], [{"path": "src/mid.ts", "uses": ["src/deep.ts"]}], "the way from the page to what changed")
        self.assertEqual((files["src/deep.ts"]["others"], files["src/deep.ts"]["some"], files["src/deep.ts"]["tests"]), (1, ["src/Other.ts"], ["tests/deep.test.ts"]))
        self.assertEqual((files["src/old.ts"]["others"], files["tests/deep.test.ts"]["test"]), (1, True), "it is gone, and still used")
        self.assertFalse(got["limited"])

    def test_before_the_first_commit_and_with_nonsense(self):
        self.write({"a.ts": 'import "./b"', "b.ts": ""})
        self.assertEqual([f["path"] for f in maps.read(str(self.root))["files"]], ["a.ts", "b.ts"])
        for bad in ("--output=x", "HEAD", "a" * 39):
            with self.assertRaises(SystemExit):
                maps.read(str(self.root), bad)
        for name, text in {"package.json": "[]", "tsconfig.json": "{", "sub/package.json": "{" * 5, "jsconfig.json": '{"compilerOptions": {"paths": [], "baseUrl": 3}, "extends": [3, "./gone"]}', "x.vue": "<script>", "y.py": "from", "z.ts": "import '"}.items():
            self.write({name: text})
        (self.root / "bytes.ts").write_bytes(b"\xff\xfe\x00")
        maps.read(str(self.root))

    def test_nothing_outside_of_the_worktree_is_read(self):
        (self.dir / "secret.ts").write_text('import "./b"', encoding="utf-8")
        self.write({"b.ts": "", "a.ts": 'import "../secret"; import "../../../etc/passwd"'})
        try:
            os.symlink(self.dir / "secret.ts", self.root / "link.ts")
        except OSError:
            self.skipTest("no links here")
        project = maps.Project(str(self.root))
        self.assertEqual((project.uses("link.ts"), project.uses("a.ts")), ([], []))

    def test_only_what_changed_is_read_again(self):
        self.write({"a.ts": 'import "./b"', "b.ts": "", "c.ts": ""})
        maps.read(str(self.root))
        self.write({"a.ts": 'import "./c" // other'})
        with mock.patch.object(maps, "understood", wraps=maps.understood) as read:
            self.assertEqual(maps.read(str(self.root))["files"][0]["uses"], ["c.ts"])
        self.assertEqual([c.args[0] for c in read.call_args_list], ["a.ts"])
        for i in range(maps.WORKTREES + 3):
            (self.dir / "map" / f"{i}.json").write_text("{}")
        self.write({"a.ts": ""})
        maps.read(str(self.root))
        self.assertEqual(len(list((self.dir / "map").iterdir())), maps.WORKTREES)

    def test_a_large_project_stops_in_time(self):
        self.write({f"f{i}.ts": "" for i in range(30)})
        with mock.patch.object(maps, "SECONDS", -1):
            self.assertTrue(maps.read(str(self.root))["limited"])
        with mock.patch.object(maps, "FILES", 5):
            self.assertTrue(maps.read(str(self.root))["limited"])

    def test_no_text_takes_it_long(self):
        for text in ("import " * 40000, "'" * 50000, "/*" * 50000, "`" + "\\" * 50000, "<script>" * 20000, "<" * 50000, "export {" * 20000, "from" + " " * 50000, "import" + " " * 400000, '"' + '\\"' * 190000, "`" + "\\`" * 190000, "=/[" * 100000, "=" + ("[" + "=/[" * 66 + "]") * 1900, "from " + "." * 399000, ("from " + "." * 2000 + "\n") * 190, ("import " + "a" * 2900 + " as x from ") * 130, ("$import" * 420 + " as x from ") * 130,
                     "/*" * 190000, "let {" * 70000, "a=b " * 90000, "export" + " " * 400000, "<!--" * 30000, "<script" * 20000, "from a import (" * 20000, "{" * 90000, '"""' * 50001, "<a-b" * 50000, "from/* " * 30000, "'\"" * 50000):
            for name in ("a.ts", "a.vue", "a.py", "a.scss"):
                began = time.monotonic()
                maps.understood(name, text, True)
                self.assertLess(time.monotonic() - began, 3, (name, text[:10]))


    def one(self, text, *there, path="src/a.ts", **more):
        """What `path` with this text uses, when these files are there."""
        shutil.rmtree(self.root / "src", ignore_errors=True)
        return self.uses(path, {**{f: "" for f in there}, **more.get("files", {}), path: text})

    def test_a_file_that_was_converted_is_not_missed(self):
        for gone, new, path, text in (("src/b.js", "src/b.ts", "src/a.ts", 'import "./b.js"'), ("src/b.ts", "src/b.tsx", "src/a.ts", 'import "./b"'), ("src/b.ts", "src/b/index.ts", "src/a.ts", 'import "./b"'),
                                      ("src/utils.py", "src/utils/__init__.py", "src/a.py", "from . import utils")):
            with self.subTest(new):
                shutil.rmtree(self.root / "src", ignore_errors=True)
                self.write({gone: "", path: text})
                since = self.commit()
                self.write({gone: None, new: ""})
                files = {f["path"]: f for f in maps.read(str(self.root), since)["files"]}
                self.assertEqual((files[gone]["others"], files[new]["others"]), (0, 1))

    def test_a_wrong_commit_says_so_and_staged_files_count_before_the_first(self):
        self.write({"a.ts": ""})
        self.git("add", "-A")
        self.assertEqual([f["path"] for f in maps.read(str(self.root))["files"]], ["a.ts"])
        with self.assertRaises(RuntimeError):
            maps.read(str(self.root), "a" * 40)

    def test_a_file_that_was_only_written_again_did_not_change(self):
        self.write({"a.ts": "1", "b.ts": "2"})
        since = self.commit()
        os.utime(self.root / "a.ts", (1, 1))
        self.write({"b.ts": "3"})
        for commit in (None, since):
            self.assertEqual([f["path"] for f in maps.read(str(self.root), commit)["files"]], ["b.ts"])

    def test_what_moved_and_what_only_has_the_same_name(self):
        for gone, new, text, still in (("src/old/a.ts", "src/new/a.ts", 'import "@x/a"', 0), ("src/Button.tsx", "src/Button.css", 'import "./Button"', 1), ("src/en.ts", "src/en.json", 'import "./en"', 1)):
            with self.subTest(new):
                shutil.rmtree(self.root / "src", ignore_errors=True)
                self.write({gone: "", "src/b.ts": text, "tsconfig.json": '{"compilerOptions": {"paths": {"@x/*": ["./src/old/*", "./src/new/*"]}}}'})
                since = self.commit()
                self.write({gone: None, new: ""})
                files = {f["path"]: f for f in maps.read(str(self.root), since)["files"]}
                self.assertEqual((files[gone]["others"], files[new]["others"]), (still, 1 - still))

    def test_a_quote_in_a_pattern_or_a_text_hides_nothing(self):
        for text in ("const f = s => { return /`/.test(s) }", "s.replace(\n    /`/g, '')", "const p = <p>Press ` to open</p>;\n", "const p = [/[\"'`/]/, a / b / c]", "const u = /https?:\\/\\//"):
            with self.subTest(text):
                self.assertEqual(self.one(f"{text}\nconst m = lazy(() => import('./m'))\nexport * from './n'", "src/m.ts", "src/n.ts", path="src/a.tsx"), ["src/m.ts", "src/n.ts"])

    def test_names_that_a_file_has_from_elsewhere(self):
        vue = {"package.json": '{"dependencies": {"nuxt": "4"}}', "src/utils/a.ts": "export const format = 1, currentUser = 2; export function euro() {}; export const currentPage = 3, a = 1; export const colors = []; export const noop = 0; export class CartError {}; export const MAX_ITEMS = 9"}
        here = ["src/components/Button.vue", "src/components/b/Tree.vue"]
        self.assertEqual(self.one('<script setup>import { Button } from "primevue"</script><template><Button/></template>', *here, path="src/components/x/Tree.vue", files=vue), [])
        self.assertEqual(self.one("<template><Tree/></template>", *here, path="src/components/x/Tree.vue", files=vue), [], "it draws itself")
        for text, found in (('<p :title="euro(1)">', True), ("<p>Don't {{ euro(1) }} it's</p>", True), ("<script>const a = `${euro(1)}`</script>", True), ("<script>const a = [...euro()]</script>", True),
                            ("<p v-if='currentPage'>", True), ("<script>b.euro(); const o = {format: 1}</script>", False), ("<script>function euro() {}; euro()</script>", False),
                            ("<script>const { euro, x: format } = useIt(); euro(format())</script>", False), ("<script>import { euro } from '#imports'; euro()</script>", True), ("<p v-for='c in colors'>", True),
                            ("<script>const { x = noop, y } = it</script>", True), ("<script>run(noop)</script>", True), ("<script>if (e instanceof CartError) a = MAX_ITEMS</script>", True)):
            with self.subTest(text):
                self.assertEqual(self.one(text, path="src/x.vue", files=vue), ["src/utils/a.ts"] if found else [])

    def test_python_has_modules_of_its_own(self):
        self.assertEqual(self.one("import logging, types, other", "src/logging.py", "src/types.py", "src/__init__.py", "src/other.py", path="src/v.py"), ["src/other.py"])
        self.assertEqual(self.one("import types", "src/types.py", path="src/v.py"), ["src/types.py"], "a script takes the one beside it")
        self.assertEqual(self.one("from queue.job import x\nfrom queue import job, Queue\nfrom test.helpers import y", "queue/job.py", "queue/__init__.py", "test/helpers.py", path="src/v.py"), ["queue/job.py", "test/helpers.py"])
        self.assertEqual(self.one("from . import (one)\nfrom .b import x, \\\n  y", "src/one.py", "src/b/x.py", "src/b/y.py", path="src/v.py"), ["src/one.py", "src/b/x.py", "src/b/y.py"])

    def test_styles_inside_and_beside(self):
        text = '<script src="./z.ts"></script><style src="./y.css" /><template><B-c/></template><style lang="scss">@use "./x" with ($a: "./no"); @import "./p",\n  "./q"; @import url(./r.css);\n// @use "./no"\n</style>'
        names = ["src/z.ts", "src/y.css", "src/_x.scss", "src/p.scss", "src/q.css", "src/r.css"]
        self.assertEqual(self.one(text, *names, "src/no.css", path="src/a.vue"), names)

    def test_small_things_of_a_path(self):
        self.assertEqual(self.uses("src/a.ts", {"index.ts": "", "src/a.ts": 'import ".."'}), ["index.ts"])
        (self.root / "tsconfig.json").write_text('{"extends": ["./tsconfig.json", "./tsconfig.json"], "compilerOptions": {"paths": {"~x": ["./index.ts"]}}}', encoding="utf-8-sig")
        self.assertEqual(self.uses("src/b.ts", {"src/b.ts": '\ufeffimport "~x"'}), ["index.ts"])

    def test_a_folder_that_became_a_link_leads_nowhere(self):
        outside = self.dir / "outside"
        outside.mkdir()
        (outside / "a.ts").write_text("export const secretName = 1")
        self.write({"lib/a.ts": "", "b.ts": 'import "./lib/a"'})
        since = self.commit()
        shutil.rmtree(self.root / "lib")
        try:
            os.symlink(outside, self.root / "lib")
        except OSError:
            self.skipTest("no links here")
        maps.read(str(self.root), since)
        self.assertIsNone(maps.Project(str(self.root)).text("lib/a.ts"))
        self.assertNotIn("secretName", next((self.dir / "map").glob("*.json")).read_text())

    def test_what_is_kept_stays_small_and_may_be_broken(self):
        self.write({"a.ts": 'import "./b"', "b.ts": "", "many.ts": "".join(f'import "x{i}";' for i in range(9000)) + 'import "\\u0001"'})
        maps.read(str(self.root))
        file = next((self.dir / "map").glob("*.json"))
        good = json.loads(file.read_text())
        self.assertEqual(len(good["files"]["many.ts"]["uses"]), maps.NAMES)
        mark = good["files"]["a.ts"]["mark"]
        for bad in ([], {"files": [], "written": good["written"]}, *({"written": good["written"], "files": {"a.ts": x}} for x in ("x", {"mark": mark, "uses": 5}, {"mark": mark, "uses": [5]}))):
            file.write_text(json.dumps(bad))
            self.assertEqual(maps.read(str(self.root))["files"][0]["uses"], ["b.ts"], bad)
        file.write_text("[" * 200000)
        self.assertEqual(maps.read(str(self.root))["files"][0]["uses"], ["b.ts"])
        with mock.patch.object(maps, "LETTERS", 10):
            self.assertTrue(maps.read(str(self.root))["late"])

    def test_it_draws_no_more_than_fits(self):
        self.write({"a.ts": "".join(f'import "./f{i}";' for i in range(150)), **{f"f{i}.ts": "" for i in range(150)}})
        got = maps.read(str(self.root))
        self.assertEqual((len(next(f for f in got["files"] if f["path"] == "a.ts")["uses"]), got["limited"], got["late"]), (maps.EACH, True, False))


if __name__ == "__main__":
    unittest.main()
