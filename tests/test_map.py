"""Run: python3 -m unittest discover -s tests. Which file of a branch uses which, read from real files in a repository of its own."""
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
                const text = "http://x.y"; const say = `import no from "./no2"`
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
        for text in ("import " * 40000, "'" * 50000, "/*" * 50000, "`" + "\\" * 50000, "<script>" * 20000, "<" * 50000, "export {" * 20000, "from" + " " * 50000, "<!--" * 30000, "<script" * 20000, "from a import (" * 20000, "{" * 90000, '"""' * 50001, "<a-b" * 50000, "from/* " * 30000, "'\"" * 50000):
            for name in ("a.ts", "a.vue", "a.py", "a.scss"):
                began = time.monotonic()
                maps.understood(name, text)
                self.assertLess(time.monotonic() - began, 3, (name, text[:10]))


if __name__ == "__main__":
    unittest.main()
