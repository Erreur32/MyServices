"""How an alert looks on Discord and Telegram, per channel format (msv/alerts/render.py).

  À lancer dans l'image : python3 -m unittest discover -s tests
"""
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

from msv.alerts import alerts, render

TS = 1_800_000_000.0
DOWN = {"kind": "hors_ligne", "key": "machine:192.0.2.9", "label": "nas", "machine": "nas", "target": "192.0.2.9",
        "detail": "ne répond plus au ping", "ts": TS}
BACK = {**DOWN, "kind": "en_ligne", "detail": "répond de nouveau au ping", "ts": TS + 240, "since": TS}
WARN = {"kind": "health_warn", "key": "health:web1", "label": "web1", "machine": "web1", "detail": "disque / à 86 %", "ts": TS}
BASE = "https://myservices.example/"


def fmt(**kw):
    return render.normalize({**render.FORMAT_DEFAULT, **kw})


def discord(events, **kw):
    return render.discord("MyServices · Pannes", events, fmt(**kw), alerts.label, alerts.state, BASE)


def telegram(events, **kw):
    return render.telegram("MyServices · Pannes", events, fmt(**kw), alerts.label, alerts.state, BASE)


class Format(unittest.TestCase):
    def test_defaults_and_wrong_values(self):
        self.assertEqual(render.normalize(None), render.FORMAT_DEFAULT)
        f = render.normalize({"style": "fancy", "show": {"time": False, "x": 1}, "colors": {"bad": "red", "ok": "#112233"}, "mention": "  @here  "})
        self.assertEqual((f["style"], f["show"]["time"], f["show"]["link"], f["colors"]["bad"], f["colors"]["ok"], f["mention"]),
                         ("detailed", False, True, "#e5484d", "#112233", "@here"))

    def test_tone_and_duration(self):
        self.assertEqual([render.tone(DOWN, False), render.tone(WARN, False), render.tone(DOWN, True), render.tone({"kind": "nouveau"}, False)],
                         ["bad", "warn", "ok", "info"])
        self.assertEqual(render.duration(BACK), "coupure de 4 min")
        self.assertEqual(render.duration({"kind": "health_ok", "ts": TS + 3 * 3600, "since": TS}), "après 3 h")
        self.assertIsNone(render.duration(DOWN))

    def test_link_to_the_event(self):
        self.assertEqual(render.link(DOWN, BASE), "https://myservices.example/#history/events/machine%3A192.0.2.9/1800000000")
        self.assertIsNone(render.link(DOWN, ""))


class Discord(unittest.TestCase):
    def test_detailed_cards(self):
        body = discord([DOWN, BACK])
        down, back = body["embeds"]
        self.assertEqual((down["title"], down["color"], back["color"]), ("Machine hors ligne · nas", 0xE5484D, 0x30A46C))
        self.assertEqual([f["name"] for f in down["fields"]], ["Machine", "Cible", "Détail"])
        self.assertIn("coupure de 4 min", back["fields"][2]["value"])
        self.assertTrue(down["url"].startswith(BASE) and down["timestamp"])
        self.assertNotIn("content", body)

    def test_elements_hidden_and_mention_on_a_critical_problem(self):
        body = discord([DOWN], show={"machine": False, "target": False, "detail": True, "time": False, "link": False, "duration": True}, mention="@here")
        emb = body["embeds"][0]
        self.assertEqual(([f["name"] for f in emb["fields"]], "url" in emb, "timestamp" in emb, body["content"]), (["Détail"], False, False, "@here"))
        self.assertNotIn("content", discord([BACK], mention="@here"))   # a return calls nobody

    def test_ten_cards_at_most(self):
        body = discord([DOWN] * 14)
        self.assertEqual(len(body["embeds"]), 10)
        self.assertIn("5 autres", body["embeds"][-1]["description"])

    def test_compact_lines(self):
        text = discord([DOWN, BACK], style="compact")["content"]
        self.assertIn("🔴 Machine hors ligne : **nas** (192.0.2.9)", text)
        self.assertIn("🟢 Machine en ligne", text)
        self.assertIn("[Ouvrir dans MyServices](https://myservices.example/#history", text)


class Telegram(unittest.TestCase):
    def test_detailed_html_escaped(self):
        msg = telegram([{**DOWN, "label": "a<b>"}])
        self.assertEqual(msg["parse_mode"], "HTML")
        self.assertIn("a&lt;b&gt;", msg["text"])
        self.assertIn("Cible : <code>192.0.2.9</code>", msg["text"])
        self.assertIn('<a href="https://myservices.example/#history', msg["text"])
        self.assertNotIn("disable_notification", msg)

    def test_returns_only_are_silent_when_asked(self):
        self.assertTrue(telegram([BACK])["disable_notification"])
        self.assertNotIn("disable_notification", telegram([BACK], silent_returns=False))
        self.assertNotIn("disable_notification", telegram([BACK, DOWN]))

    def test_compact(self):
        text = telegram([DOWN, WARN], style="compact")["text"]
        self.assertIn("🔴 Machine hors ligne : <b>nas</b> <code>192.0.2.9</code>", text)
        self.assertIn("🟠", text)


class Stored(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        os.environ["MYSERVICES_SECRET_KEY"] = str(Path(self.tmp.name) / "secret.key")
        self.db = Path(self.tmp.name) / "myservices.db"
        self.a = alerts.Alerts(self.db)

    def tearDown(self):
        os.environ.pop("MYSERVICES_SECRET_KEY", None)
        self.tmp.cleanup()

    def test_format_saved_kept_and_changed(self):
        cid = self.a.add_channel("D", "discord", {"url": "https://discord.example/x"})
        self.assertEqual(self.a.channels()[0]["format"], render.FORMAT_DEFAULT)
        self.assertNotIn("format", self.a.channels()[0]["config"])
        self.a.update_channel(cid, fmt={"style": "compact"})
        self.a.update_channel(cid, name="D2", conf={"url": ""})   # secret kept, format kept
        ch = self.a._channel(cid)
        self.assertEqual((ch["url"], ch["format"]["style"]), ("https://discord.example/x", "compact"))

    def test_a_return_gets_when_its_problem_began(self):
        db = sqlite3.connect(self.db)
        db.execute("CREATE TABLE events (ts REAL, kind TEXT, key TEXT)")
        db.executemany("INSERT INTO events VALUES (?, ?, ?)", [(TS - 900, "hors_ligne", DOWN["key"]), (TS, "hors_ligne", DOWN["key"])])
        db.commit()
        db.close()
        back = {k: v for k, v in BACK.items() if k != "since"}
        self.assertEqual(self.a._with_since([back, DOWN])[0]["since"], TS)
        self.assertNotIn("since", self.a._with_since([DOWN])[0])


if __name__ == "__main__":
    unittest.main()
