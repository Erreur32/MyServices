"""LogviewR and BanviewR read the same fail2ban: LogviewR's figures stay on its card, out of the totals and the alerts."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from msv.collect import watcher  # noqa: E402
from msv.core import fail2ban  # noqa: E402

THREAT = {"key": "ip:203.0.113.5", "kind": "ip_escalation", "ips": ["203.0.113.5"], "ip_count": 1, "jails": ["sshd", "nginx"], "bans": 3}


def row(connector: str, ok: bool = True) -> dict:
    return {"connector": connector, "name": connector, "label": {"banviewr": "BanviewR", "logviewr": "LogviewR"}[connector], "ok": ok,
            "jails": ["sshd"], "threats": [THREAT], "stats": {"by_jail": [{"jail": "sshd", "d1": 40, "d7": 46}]}}   # an older LogviewR that still reads Fail2ban


class Overlap(unittest.TestCase):
    def test_banviewr_read_shadows_logviewr(self):
        rows = [row("logviewr"), row("banviewr")]
        fail2ban.mark_overlap(rows)
        self.assertEqual(rows[0]["f2b_shadow"], "BanviewR")
        self.assertNotIn("f2b_shadow", rows[1])
        self.assertEqual([r["connector"] for r in fail2ban.counted(rows)], ["banviewr"])

    def test_banviewr_failing_or_absent_leaves_logviewr_counted(self):
        for rows in ([row("logviewr"), row("banviewr", ok=False)], [row("logviewr")]):
            rows[0]["f2b_shadow"] = "BanviewR"   # from an earlier pass
            fail2ban.mark_overlap(rows)
            self.assertNotIn("f2b_shadow", rows[0])
            self.assertEqual(len(fail2ban.counted(rows)), len(rows))

    def test_logviewr_reading_only_logs_is_no_source(self):
        logs = {"connector": "logviewr", "name": "lv", "ok": True, "log_sources": 2, "big_logs": []}
        self.assertEqual(fail2ban.counted([logs, row("banviewr")]), [row("banviewr")])

    def test_one_alert_per_threat_and_per_surge(self):
        rows = [row("logviewr"), row("banviewr")]
        fail2ban.mark_overlap(rows)
        self.assertEqual(list(watcher.threat_snaps({"security": rows})), ["menace:banviewr:ip:203.0.113.5"])
        self.assertEqual([k.split(":")[1] for k in watcher.jail_surge_snaps({"security": rows})], ["banviewr"])


if __name__ == "__main__":
    unittest.main()
