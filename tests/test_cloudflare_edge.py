"""connectors/cloudflare_edge.py: what the names behind Cloudflare really answer, on fake connections, never the real network.

  python3 -m unittest discover -s tests
"""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from connectors import cloudflare_edge as edge  # noqa: E402
from connectors.base import ConnectorError  # noqa: E402

PUBLIC = "104.16.0.1"   # NOSONAR S1313: a Cloudflare address, nothing is sent to it
TO_HTTPS = (301, {"location": "https://a.example/"})
PAGE = (200, {})
WITH_HSTS = (200, {"strict-transport-security": "max-age=63072000; preload"})


def records(*names, proxied=True):
    return [{"name": n, "type": "A", "proxied": proxied} for n in names]


class Edge(unittest.TestCase):
    def read(self, recs, answers, address=PUBLIC):
        """answers: {(name, tls): (code, headers)}; a name left out does not answer."""
        asked = []

        def ask(ip, name, tls):
            asked.append((name, tls))
            return answers.get((name, tls))
        with mock.patch.object(edge, "address", return_value=address), mock.patch.object(edge, "ask", side_effect=ask):
            return edge.read(None, recs), asked

    def test_a_server_that_redirects_by_itself(self):
        got, _ = self.read(records("a.example"), {("a.example", False): TO_HTTPS, ("a.example", True): WITH_HSTS})
        self.assertEqual(got, {"https": True, "hsts": True})

    def test_one_name_left_in_clear_is_enough(self):
        got, _ = self.read(records("a.example", "b.example"), {("a.example", False): TO_HTTPS, ("a.example", True): WITH_HSTS,
                                                              ("b.example", False): PAGE, ("b.example", True): PAGE})
        self.assertEqual(got, {"https": False, "hsts": False})

    def test_a_redirect_that_stays_in_clear_is_not_https(self):
        got, _ = self.read(records("a.example"), {("a.example", False): (301, {"location": "http://www.a.example/"})})
        self.assertIs(got["https"], False)

    def test_nothing_is_said_of_what_does_not_answer(self):
        self.assertEqual(self.read(records("a.example"), {})[0], {"https": None, "hsts": None})
        self.assertEqual(self.read(records("a.example"), {("a.example", False): (522, {}), ("a.example", True): (522, {})})[0], {"https": None, "hsts": None})
        got, _ = self.read(records("a.example", "b.example"), {("a.example", False): TO_HTTPS, ("a.example", True): WITH_HSTS})
        self.assertEqual(got, {"https": None, "hsts": None})   # b is silent: not proved for the whole domain

    def test_a_name_that_only_redirects_does_not_decide_hsts(self):
        got, _ = self.read(records("a.example", "www.a.example"), {("a.example", False): TO_HTTPS, ("a.example", True): WITH_HSTS,
                                                                  ("www.a.example", False): TO_HTTPS, ("www.a.example", True): TO_HTTPS})
        self.assertEqual(got, {"https": True, "hsts": True})

    def test_hsts_with_a_zero_age_is_off(self):
        got, _ = self.read(records("a.example"), {("a.example", False): TO_HTTPS, ("a.example", True): (200, {"strict-transport-security": "max-age=0"})})
        self.assertIs(got["hsts"], False)

    def test_only_proxied_names_are_asked(self):
        _, asked = self.read(records("a.example") + records("b.example", proxied=False), {("a.example", False): TO_HTTPS})
        self.assertEqual({n for n, _ in asked}, {"a.example"})

    def test_a_wildcard_or_too_many_names_cannot_be_proved(self):
        yes = {("a.example", False): TO_HTTPS, ("a.example", True): WITH_HSTS}
        got, asked = self.read(records("a.example", "*.a.example"), yes)
        self.assertEqual((got, {n for n, _ in asked}), ({"https": None, "hsts": None}, {"a.example"}))
        many = [f"n{i}.example" for i in range(edge.MAX_NAMES + 1)]
        got, asked = self.read(records(*many), {(n, tls): WITH_HSTS if tls else TO_HTTPS for n in many for tls in (False, True)})
        self.assertEqual((got["https"], len({n for n, _ in asked})), (None, edge.MAX_NAMES))

    def test_no_address_asks_nothing(self):
        self.assertEqual(self.read(records("a.example"), {("a.example", False): TO_HTTPS}, address=None), ({"https": None, "hsts": None}, []))

    def test_the_address_comes_from_a_public_dns_and_is_never_a_private_one(self):
        ctx = mock.Mock()
        ctx.http.return_value = {"Answer": [{"type": 5, "data": "b.example."}, {"type": 1, "data": "192.168.1.5"}, {"type": 1, "data": PUBLIC}]}
        self.assertEqual(edge.address(ctx, "a.example"), PUBLIC)
        self.assertNotIn("Authorization", str(ctx.http.call_args))
        ctx.http.return_value = {"Answer": [{"type": 1, "data": "192.168.1.5"}]}
        self.assertIsNone(edge.address(ctx, "a.example"))
        ctx.http.side_effect = ConnectorError("HTTP 500")
        self.assertIsNone(edge.address(ctx, "a.example"))


if __name__ == "__main__":
    unittest.main()
