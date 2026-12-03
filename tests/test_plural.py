"""plural.py: French singular for 0 and 1, plural above, irregular forms given by the caller."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.core.plural import agree, is_plural, plural  # noqa: E402


class IsPlural(unittest.TestCase):
    def test_zero_and_one_are_singular(self):
        self.assertFalse(is_plural(0))
        self.assertFalse(is_plural(1))
        self.assertFalse(is_plural(-1))

    def test_more_than_one_is_plural(self):
        self.assertTrue(is_plural(2))
        self.assertTrue(is_plural(1.5))
        self.assertTrue(is_plural("12"))

    def test_a_value_that_is_no_number_reads_as_several(self):
        self.assertTrue(is_plural("?"))
        self.assertTrue(is_plural(None))


class Agree(unittest.TestCase):
    def test_regular_word(self):
        self.assertEqual(agree(1, "lu"), "lu")
        self.assertEqual(agree(3, "lu"), "lus")

    def test_irregular_word(self):
        self.assertEqual(agree(0, "canal", "canaux"), "canal")
        self.assertEqual(agree(2, "canal", "canaux"), "canaux")


class Plural(unittest.TestCase):
    def test_count_and_word(self):
        self.assertEqual(plural(0, "appareil"), "0 appareil")
        self.assertEqual(plural(1, "appareil"), "1 appareil")
        self.assertEqual(plural(3, "appareil"), "3 appareils")

    def test_irregular_word(self):
        self.assertEqual(plural(1, "jeu", "jeux"), "1 jeu")
        self.assertEqual(plural(4, "jeu", "jeux"), "4 jeux")

    def test_unknown_count_is_kept(self):
        self.assertEqual(plural("?", "bannissement"), "? bannissements")


if __name__ == "__main__":
    unittest.main()
