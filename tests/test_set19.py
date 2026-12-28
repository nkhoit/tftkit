import json
import sys
import unittest
from collections import Counter
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import build_set19
DATA_PATH = ROOT / "web" / "traits" / "data.json"


class TestSet19Data(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads(DATA_PATH.read_text(encoding="utf-8"))

    def test_set19_metadata_and_official_roster_distribution(self):
        self.assertEqual(self.data["set"], "set19")
        self.assertEqual(self.data["setName"], "Prismatic Tour")
        self.assertEqual(self.data["gameBuild"], "16.24.1")
        self.assertEqual(len(self.data["champions"]), 94)
        self.assertEqual(Counter(c["cost"] for c in self.data["champions"]),
                         {1: 15, 2: 18, 3: 16, 4: 22, 5: 19, 7: 4})

    def test_kda_star_counting_is_explicit_and_builder_patch_is_narrow(self):
        self.assertEqual(self.data["traits"]["KDA"]["countBy"], "stars")
        fixture = json.loads(json.dumps(self.data))
        fixture["traits"]["KDA"].pop("countBy")
        original = json.loads(json.dumps(fixture))
        build_set19.apply_count_semantics(fixture)
        original["traits"]["KDA"]["countBy"] = "stars"
        self.assertEqual(fixture, original)

    def test_official_traits_and_champion_trait_links_are_complete(self):
        self.assertEqual(len(self.data["traits"]), 50)
        self.assertIn("MysticalInstrument", self.data["traits"])
        self.assertTrue(self.data["traits"]["MysticalInstrument"].get("nonScoring"))
        for trait in self.data["traits"].values():
            if trait.get("nonScoring"):
                self.assertEqual(trait["tiers"], [], trait["key"])
        self.assertNotIn("Coven", self.data["traits"])
        for champion in self.data["champions"]:
            self.assertTrue(champion["traits"])
            self.assertEqual(len(champion["traits"]), len(set(champion["traits"])))
            self.assertTrue(set(champion["traits"]).issubset(self.data["traits"]))

    def test_source_data_and_unlocked_champion_conditions_are_exposed(self):
        self.assertIn("Data Dragon", self.data["source"])
        self.assertIn("LoLChess", self.data["source"])
        self.assertIn("Blitz", self.data["source"])
        self.assertTrue(all(c.get("icon", "").startswith(
            "https://ddragon.leagueoflegends.com/cdn/16.24.1/img/tft-champion/")
            for c in self.data["champions"]))
        unlocked = [c for c in self.data["champions"] if c.get("unlock")]
        self.assertTrue(unlocked)
        self.assertTrue(all(c["unlock"].get("desc") for c in unlocked))

    def test_snapshot_matches_the_official_19_2_patch_notes(self):
        """Values from Riot's 19.2 notes, including the December 18 update."""
        champions = {c["key"]: c for c in self.data["champions"]}
        self.assertIn("300/350/475", champions["DA_Annie19"]["ability"]["descResolved"])
        self.assertIn("190/285/450", champions["DA_Jax19"]["ability"]["descResolved"])
        self.assertIn("33/50/75", champions["DA_Ziggs19"]["ability"]["descResolved"])
        self.assertEqual(champions["DA_Varus19"]["mana"], {"start": 30, "max": 65})
        self.assertEqual(champions["DA_LeeSin19"]["stats"]["hp"], 1300)
        self.assertEqual(champions["DA_DrMundo19"]["stats"]["armor"], 65)
        self.assertIn("45%", self.data["traits"]["Hitmaker"]["tiers"][1])
        self.assertIn("80%", self.data["traits"]["Arcanist"]["tiers"][2])

    def test_collab_groups_validate_and_leave_baseline_membership_sona_only(self):
        groups = self.data.get("collabGroups")
        self.assertEqual(len(groups), 40)
        self.assertEqual(Counter(len(group["champions"]) for group in groups),
                         {5: 24, 6: 16})
        self.assertAlmostEqual(sum(group["probability"] for group in groups), 1.0)
        roster = {champion["key"]: champion for champion in self.data["champions"]}
        self.assertEqual({champion["key"] for champion in self.data["champions"]
                          if "Collab" in champion["traits"]}, {"DA_Sona19"})
        for group in groups:
            self.assertTrue(set(group["champions"]).issubset(roster))
        self.assertEqual(self.data["collabSource"]["fetched"], "2026-12-02")
        self.assertIn("TFTFlow", self.data["collabSource"]["note"])

    def test_set18_data_does_not_gain_collab_groups(self):
        set18 = json.loads((ROOT / "web" / "traits" / "sets" / "18" / "data.json")
                           .read_text(encoding="utf-8"))
        self.assertNotIn("collabGroups", set18)

    def test_cost_seven_is_in_precomputed_search_pool(self):
        precomputed = json.loads((ROOT / "web" / "traits" /
                                  "precomputed-default.json").read_text())
        query = json.loads(precomputed["queryKey"])
        self.assertTrue(any(self.data["champions"][i]["cost"] == 7
                            for i in query["poolIdx"]))


if __name__ == "__main__":
    unittest.main()
