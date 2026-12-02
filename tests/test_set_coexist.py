import hashlib
import json
import unittest
from pathlib import Path

from build_set import OUT as SET18_OUTPUT
from build_set19 import DEFAULT_OUT as SET19_OUTPUT


ROOT = Path(__file__).resolve().parents[1]
TRAITS = ROOT / "web" / "traits"


class TestSetCoexistData(unittest.TestCase):
    def test_builders_write_to_per_set_directories(self):
        self.assertEqual(Path(SET18_OUTPUT), TRAITS / "sets" / "18" / "data.json")
        self.assertEqual(SET19_OUTPUT, TRAITS / "sets" / "19" / "data.json")

    def test_set18_payloads_remain_byte_identical_to_the_original_main_files(self):
        expected = {
            "data.json": "95c4dd5eaabda583f655fdc75b209314ae9e9cec42b596404f9ac403122df38a",
            "precomputed-default.json": "7eb5ffff8a1b054891b1bb1174320ce6fcaef63b487d9400756e3366a2c74e87",
        }
        for name, digest in expected.items():
            with self.subTest(file=name):
                content = (TRAITS / "sets" / "18" / name).read_bytes()
                self.assertEqual(hashlib.sha256(content).hexdigest(), digest)

    def test_per_set_data_files_match_their_roster_counts(self):
        for set_id, count in (("18", 73), ("19", 94)):
            with self.subTest(set=set_id):
                data = json.loads((TRAITS / "sets" / set_id / "data.json").read_text())
                self.assertEqual(data["set"], f"set{set_id}")
                self.assertEqual(len(data["champions"]), count)


if __name__ == "__main__":
    unittest.main()
