"""Scheduled reports in the channel's format: Discord cards, Telegram blocks, compact lines, split into several messages, plain unchanged.

  python3 -m unittest discover -s tests
"""
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.alerts import notifications, render, report_render  # noqa: E402

LABELS = notifications.SENSORS
NOW = datetime(2026, 12, 12, 8, 0, tzinfo=timezone.utc)


def report(n=2):
    ms = [{"name": f"web{i}", "ip": f"192.0.2.{i}", "level": "crit" if i == 1 else "ok", "values": {"cpu": "12 %", "mem": "40 %"}} for i in range(1, n + 1)]
    return {"title": "📊 Matin · 12/12/2026 08:00", "sensors": ["cpu", "mem"],
            "machines": [*ms, {"name": "nas", "ip": "192.0.2.99", "values": {}, "asleep": True, "ping": True}]}


def fmt(style="detailed", **over):
    return render.normalize({"style": style, **over})


class Discord(unittest.TestCase):
    def test_a_card_per_machine_coloured_by_health(self):
        bodies = report_render.discord(report(), fmt(), LABELS, "https://ms.example/", NOW)
        self.assertEqual(len(bodies), 1)
        b = bodies[0]
        self.assertIn("Matin", b["content"])
        web1, web2, nas = b["embeds"]
        self.assertEqual(web1["color"], int(render.FORMAT_DEFAULT["colors"]["bad"][1:], 16))
        self.assertEqual(web2["color"], int(render.FORMAT_DEFAULT["colors"]["ok"][1:], 16))
        self.assertEqual([f["name"] for f in web1["fields"]], ["⚙️ Processeur", "🧠 Mémoire"])
        self.assertEqual(web1["url"], "https://ms.example/#machines/192.0.2.1")
        self.assertIn("(192.0.2.1)", web1["title"])
        self.assertIn("éteinte", nas["description"])

    def test_more_than_ten_machines_go_as_several_messages(self):
        bodies = report_render.discord(report(14), fmt(), LABELS, "", NOW)
        self.assertEqual([len(b["embeds"]) for b in bodies], [10, 5])
        self.assertNotIn("content", bodies[1])
        self.assertNotIn("url", bodies[0]["embeds"][0])   # no public address: no link

    def test_compact_is_one_line_per_machine(self):
        b = report_render.discord(report(), fmt("compact", show={"target": False}), LABELS, "", NOW)[0]
        self.assertIn("🔴 **web1** · ⚙️ 12 % · 🧠 40 %", b["content"])
        self.assertNotIn("192.0.2.1", b["content"])


class Telegram(unittest.TestCase):
    def test_a_block_per_machine_in_html(self):
        msg = report_render.telegram(report(), fmt(), LABELS, "")
        self.assertEqual(len(msg), 1)
        self.assertEqual(msg[0]["parse_mode"], "HTML")
        self.assertIn("🔴 <b>web1</b> <code>192.0.2.1</code>\n⚙️ Processeur : <b>12 %</b>", msg[0]["text"])

    def test_a_long_report_is_split_never_cut(self):
        msgs = report_render.telegram(report(60), fmt(), LABELS, "")
        self.assertGreater(len(msgs), 1)
        self.assertTrue(all(len(m["text"]) < 4096 for m in msgs))
        self.assertEqual(sum(m["text"].count("<b>web") for m in msgs), 60)


class Sending(unittest.TestCase):
    def test_plain_style_and_webhook_keep_the_text_of_before(self):
        with mock.patch.object(notifications, "send_text", return_value=(True, "envoyé")) as st:
            notifications.send_report_to({"type": "discord", "url": "u", "format": {"style": "plain"}}, "R", "texte", report())
            notifications.send_report_to({"type": "webhook", "url": "u"}, "R", "texte", report())
        self.assertEqual(st.call_count, 2)
        self.assertNotIn("title", st.call_args.args[3]["report"])

    def test_discord_sends_each_body(self):
        with mock.patch.object(notifications.alerts, "_post") as post, mock.patch.object(notifications.alerts, "public_url", return_value=""):
            ok, _ = notifications.send_report_to({"type": "discord", "url": "u"}, "R", "texte", report(12))
        self.assertTrue(ok)
        self.assertEqual(post.call_count, 2)


if __name__ == "__main__":
    unittest.main()
