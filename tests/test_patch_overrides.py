"""Set 18 patch-note overrides are isolated from the Set 19 roster."""

import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent


class TestSet18PatchOverridesRemainIsolated(unittest.TestCase):
    def test_coven_patch_override_remains_in_the_set18_fixture(self):
        data = json.loads((ROOT / "tests/fixtures/set18-data.json").read_text())
        tiers = data["traits"]["Coven"]["tiers"]
        self.assertEqual(len(tiers), 4, "Coven had four Set 18 breakpoints")
        self.assertIn("10 per kill", tiers[3])
        self.assertIn("80 per loss", tiers[3])

    def test_current_set19_data_does_not_inherit_the_coven_override(self):
        data = json.loads((ROOT / "web/traits/data.json").read_text())
        self.assertEqual(data["set"], "set19")
        self.assertNotIn("Coven", data["traits"])

    def test_set18_config_declares_the_patch_override(self):
        src = (ROOT / "sets/set18.py").read_text()
        self.assertIn("PATCH_TRAIT_TIERS", src)
        self.assertIn('"Coven"', src)


if __name__ == "__main__":
    unittest.main()
