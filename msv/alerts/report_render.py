"""How a scheduled report (Notifications › report) looks on a channel, in the channel's format (render.py).

A report is {"title", "machines": [{"name", "ip", "level", "values": {sensor: text}, "asleep", "ping"}], "sensors": [...]}, built by
notifications.build_report; `labels` gives each sensor its (label, mark).
  detailed  Discord: one card per machine, coloured by its health, a field per sensor; Telegram: a block per machine, in HTML
  compact   one line per machine, its health dot in front
  plain     the text of before (notifications.send_text)
Discord takes 10 cards per message and Telegram 4096 characters: a long report goes as several messages, never cut.
"""
from __future__ import annotations

import html
from datetime import datetime

from msv.alerts import render

LEVEL_TONE = {"ok": "ok", "warn": "warn", "crit": "bad", "down": "bad"}
TG_ROOM = 3900   # characters of one Telegram message, under its 4096 with the head
MAX_FIELDS = 25   # Discord's limit per card


def tone(m: dict) -> str:
    return "info" if m.get("asleep") else LEVEL_TONE.get(m.get("level") or "", "info")


def _asleep(m: dict) -> str:
    return "éteinte (aucun relevé récent)" + (" · répond au ping" if m.get("ping") else "")


def machine_link(m: dict, fmt: dict, base: str) -> str | None:
    """The machine's page in MyServices (public_url), when links are shown."""
    return f"{base.rstrip('/')}/#machines/{m['ip']}" if fmt["show"]["link"] and base and m.get("ip") else None


def _name(m: dict, fmt: dict) -> str:
    return f"{m['name']} ({m['ip']})" if fmt["show"]["target"] and m.get("ip") else str(m["name"])


def _card(m: dict, title: str, fmt: dict, labels: dict, base: str, now: datetime) -> dict:
    card = {"title": f"🖥 {_name(m, fmt)}"[:256], "color": int(fmt["colors"][tone(m)][1:], 16), "footer": {"text": title[:200]}}
    if m.get("asleep"):
        card["description"] = _asleep(m)
    elif fields := [{"name": f"{labels[k][1]} {labels[k][0]}"[:256], "value": str(v)[:1024], "inline": True}
                    for k, v in (m.get("values") or {}).items() if k in labels][:MAX_FIELDS]:
        card["fields"] = fields
    else:
        card["description"] = "aucune donnée pour ces capteurs"
    if url := machine_link(m, fmt, base):
        card["url"] = url
    if fmt["show"]["time"]:
        card["timestamp"] = now.isoformat(timespec="seconds")
    return card


def _values_line(m: dict, labels: dict) -> str:
    if m.get("asleep"):
        return _asleep(m)
    return " · ".join(f"{labels[k][1]} {v}" for k, v in (m.get("values") or {}).items() if k in labels) or "aucune donnée"


def _empty(report: dict) -> bool:
    return not report.get("machines")


NONE = "Aucune machine ne correspond (santé pas encore relevée ?)."


def discord(report: dict, fmt: dict, labels: dict, base: str, now: datetime | None = None) -> list[dict]:
    """The Discord webhook bodies of a report: cards by 10 (detailed), or one text (compact)."""
    now, title, machines = now or datetime.now().astimezone(), report["title"], report.get("machines") or []
    if _empty(report):
        return [{"content": f"**{title}**\n{NONE}"}]
    if fmt["style"] != "detailed":
        lines = [f"**{title}**", *(f"{render.DOT[tone(m)]} **{_name(m, fmt)}** · {_values_line(m, labels)}" for m in machines)]
        return [{"content": chunk} for chunk in _chunks(lines, 1900)]
    cards = [_card(m, title, fmt, labels, base, now) for m in machines]
    bodies = [{"embeds": cards[i:i + render.MAX_EMBEDS]} for i in range(0, len(cards), render.MAX_EMBEDS)]
    bodies[0]["content"] = f"**{title}**"   # a card has no message title: the report's name above the first ones
    return bodies


def _tg_block(m: dict, fmt: dict, labels: dict, base: str) -> str:
    name = html.escape(str(m["name"]))
    if url := machine_link(m, fmt, base):
        name = f'<a href="{html.escape(url, quote=True)}">{name}</a>'
    head = f"{render.DOT[tone(m)]} <b>{name}</b>" + (f" <code>{html.escape(str(m['ip']))}</code>" if fmt["show"]["target"] and m.get("ip") else "")
    if m.get("asleep"):
        return f"{head}\n<i>{html.escape(_asleep(m))}</i>"
    rows = [f"{labels[k][1]} {html.escape(labels[k][0])} : <b>{html.escape(str(v))}</b>" for k, v in (m.get("values") or {}).items() if k in labels]
    return "\n".join([head, *(rows or ["<i>aucune donnée pour ces capteurs</i>"])])


def _tg_line(m: dict, fmt: dict, labels: dict) -> str:
    ip = f" <code>{html.escape(str(m['ip']))}</code>" if fmt["show"]["target"] and m.get("ip") else ""
    return f"{render.DOT[tone(m)]} <b>{html.escape(str(m['name']))}</b>{ip} · {html.escape(_values_line(m, labels))}"


def telegram(report: dict, fmt: dict, labels: dict, base: str) -> list[dict]:
    """The sendMessage fields of a report, in HTML: blocks (detailed) or lines (compact), as many messages as its length needs."""
    head = f"<b>{html.escape(report['title'])}</b>"
    if _empty(report):
        return [{"text": f"{head}\n{html.escape(NONE)}", "parse_mode": "HTML"}]
    if fmt["style"] == "detailed":
        parts, sep = [_tg_block(m, fmt, labels, base) for m in report["machines"]], "\n\n"
    else:
        parts, sep = [_tg_line(m, fmt, labels) for m in report["machines"]], "\n"
    return [{"text": f"{head}{sep}{chunk}", "parse_mode": "HTML"} for chunk in _chunks(parts, TG_ROOM, sep)]


def _chunks(parts: list[str], room: int, sep: str = "\n") -> list[str]:
    """parts joined by sep, as few pieces as fit `room` characters each; a part longer than room is cut, never split across."""
    out, cur = [], ""
    for p in parts:
        p = p[:room]
        if cur and len(cur) + len(sep) + len(p) > room:
            out.append(cur)
            cur = ""
        cur = f"{cur}{sep}{p}" if cur else p
    return [*out, cur] if cur else out
