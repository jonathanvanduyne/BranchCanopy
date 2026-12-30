import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import history  # noqa: E402

SHA = "a" * 40


class Pull(unittest.TestCase):
    def test_github_prefers_the_merged_one(self):
        answer = '[{"html_url": "https://github.com/me/shop/pull/3", "merged_at": null}, {"html_url": "https://github.com/me/shop/pull/2", "merged_at": "2026-01-01"}]'
        with mock.patch.object(history, "place_of", return_value={"host": "github", "slug": "me/shop"}), mock.patch.object(history, "sh", return_value=answer) as sh:
            self.assertEqual(history.pull("/x", SHA), {"url": "https://github.com/me/shop/pull/2"})
        self.assertEqual(sh.call_args[0][0], ["gh", "api", f"repos/me/shop/commits/{SHA}/pulls"])

    def test_azure(self):
        answer = {"results": [{}, {SHA: [{"pullRequestId": 7}]}]}
        with mock.patch.object(history, "place_of", return_value={"host": "azure", "slug": "acme/My Shop/web"}), \
             mock.patch.object(history.azure, "token", return_value="t"), mock.patch.object(history.azure, "call", return_value=answer):
            self.assertEqual(history.pull("/x", SHA), {"url": "https://dev.azure.com/acme/My%20Shop/_git/web/pullrequest/7"})

    def test_none(self):
        with mock.patch.object(history, "place_of", return_value=None):
            self.assertEqual(history.pull("/x", SHA), {"url": None})
        with mock.patch.object(history, "place_of", return_value={"host": "github", "slug": "me/shop"}), mock.patch.object(history, "sh", return_value="[]") as sh:
            self.assertEqual(history.pull("/x", SHA), {"url": None})
            self.assertEqual(history.pull("/x", "../../user"), {"url": None})
        self.assertEqual(sh.call_count, 1)


if __name__ == "__main__":
    unittest.main()
