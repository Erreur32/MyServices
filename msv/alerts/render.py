"""How an alert looks on each channel: its format (style, elements shown, colours, options) and the Discord, Telegram and plain bodies.

A channel's format is saved with it (alert_channels.config["format"]); a channel saved before has none and gets FORMAT_DEFAULT.
  detailed  Discord: one coloured card per event (fields, time, link); Telegram: a block per event, in HTML
  compact   one line per event, a coloured dot in front
  plain     the text of before, no formatting at all
The webhook keeps its JSON body (alerts.payload), with the link added.
"""
from __future__ import annotations

import html
import re
from datetime import datetime
from urllib.parse import quote

STYLES = ("detailed", "compact", "plain")
SHOW = ("machine", "target", "detail", "time", "link", "duration")
TONES = ("bad", "warn", "ok", "info")
FORMAT_DEFAULT = {"style": "detailed", "show": {k: True for k in SHOW},
                  "colors": {"bad": "#e5484d", "warn": "#f5a524", "ok": "#30a46c", "info": "#6e7681"},
                  "silent_returns": True, "mention": ""}
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
DOT = {"bad": "🔴", "warn": "🟠", "ok": "🟢", "info": "⚪"}
MAX_EMBEDS = 10   # Discord's limit per message
OUTAGE_BACK = {"retabli", "en_ligne", "ssh_ok", "connecteur_ok", "vm_marche", "agent_revenu"}

# The tone of an event that is not a return: the colour of its card and its dot
BAD = {"panne", "unhealthy", "hors_ligne", "ssh_down", "health_crit", "health_down", "connecteur", "vm_arret", "stockage", "sauvegarde",
       "logiciel_arret", "agent_silencieux", "perime", "menace"}
WARN = {"health_warn", "securite", "ui_hors", "dns", "jail_hausse", "web_pic", "aspiration", "nextcloud", "maj_machine", "maj_logiciel",
        "maj_image", "connecteur_version"}


def normalize(fmt: object) -> dict:
    """A format from the page or the base, completed from FORMAT_DEFAULT; a wrong value falls back to the default."""
    f = fmt if isinstance(fmt, dict) else {}
    show, colors = f.get("show") if isinstance(f.get("show"), dict) else {}, f.get("colors") if isinstance(f.get("colors"), dict) else {}
    return {"style": f.get("style") if f.get("style") in STYLES else FORMAT_DEFAULT["style"],
            "show": {k: bool(show.get(k, True)) for k in SHOW},
            "colors": {k: c if isinstance(c := colors.get(k), str) and HEX.match(c) else FORMAT_DEFAULT["colors"][k] for k in TONES},
            "silent_returns": bool(f.get("silent_returns", FORMAT_DEFAULT["silent_returns"])),
            "mention": str(f.get("mention") or "").strip()[:80]}


def tone(e: dict, resolved: bool) -> str:
    if resolved:
        return "ok"
    kind = e.get("kind")
    if kind in BAD:
        return "bad"
    return "warn" if kind in WARN else "info"


def link(e: dict, base: str) -> str | None:
    """The event in the history page of MyServices (public_url), or None without an address."""
    if not base or not e.get("ts"):
        return None
    try:
        ts = int(float(e["ts"]))
    except (TypeError, ValueError):
        return None
    key = quote(str(e.get("key") or e.get("label") or ""), safe="")
    return f"{base.rstrip('/')}/#history/events/{key}/{ts}" if key else f"{base.rstrip('/')}/#history/events"


def when(e: dict) -> str | None:
    try:
        return datetime.fromtimestamp(float(e["ts"])).strftime("%d/%m %H:%M")
    except (KeyError, TypeError, ValueError, OSError):
        return None


def _span(s: float) -> str:
    m = max(1, round(s / 60))
    if m < 120:
        return f"{m} min"
    return f"{round(m / 60)} h"


def duration(e: dict) -> str | None:
    """« coupure de 4 min » on a return whose outage start is known (since, set by the engine), else None."""
    try:
        s = float(e["ts"]) - float(e["since"])
    except (KeyError, TypeError, ValueError):
        return None
    if s <= 0:
        return None
    return f"coupure de {_span(s)}" if e.get("kind") in OUTAGE_BACK else f"après {_span(s)}"


def _detail(e: dict, show: dict) -> str:
    bits = [e.get("detail") or ""] if show["detail"] else []
    if show["duration"] and (d := duration(e)):
        bits.append(d)
    return " · ".join(b for b in bits if b)


def discord(title: str, events: list[dict], fmt: dict, label, state, base: str) -> dict:
    """The Discord webhook body: cards (detailed) or one text (compact, plain)."""
    show = fmt["show"]
    if fmt["style"] != "detailed":
        lines = [f"**{title}**", *(_line(e, fmt, label, state, md=True) for e in events[:15])]
        if len(events) > 15:
            lines.append(f"… et {len(events) - 15} autres")
        url = link(events[0], base) if show["link"] and events else None
        if url:
            lines.append(f"[Ouvrir dans MyServices]({url})")
        return {"content": _mention(fmt, events, state) + "\n".join(lines)[:1900]}
    embeds = []
    for e in events[:MAX_EMBEDS - 1 if len(events) > MAX_EMBEDS else MAX_EMBEDS]:
        resolved = state(e) == "resolved"
        emb = {"title": f"{label(e.get('kind', ''))} · {e.get('label') or '?'}"[:256],
               "color": int(fmt["colors"][tone(e, resolved)][1:], 16), "footer": {"text": title[:200]}}
        if show["link"] and (url := link(e, base)):
            emb["url"] = url
        if show["time"] and e.get("ts"):
            emb["timestamp"] = datetime.fromtimestamp(float(e["ts"])).astimezone().isoformat(timespec="seconds")
        fields = []
        if show["machine"] and e.get("machine"):
            fields.append({"name": "Machine", "value": str(e["machine"])[:1024], "inline": True})
        if show["target"] and e.get("target"):
            fields.append({"name": "Cible", "value": str(e["target"])[:1024], "inline": True})
        if text := _detail(e, show):
            fields.append({"name": "Détail", "value": text[:1024], "inline": True})
        if fields:
            emb["fields"] = fields
        embeds.append(emb)
    if len(events) > MAX_EMBEDS:
        embeds.append({"description": f"… et {len(events) - len(embeds)} autres événements", "color": int(fmt["colors"]["info"][1:], 16)})
    body = {"embeds": embeds, "allowed_mentions": {"parse": ["roles", "users", "everyone"]}}
    if m := _mention(fmt, events, state):
        body["content"] = m.strip()
    return body


def _mention(fmt: dict, events: list[dict], state) -> str:
    """The mention (« @here », « <@&role id> ») in front of a message holding a critical problem."""
    if fmt["mention"] and any(state(e) != "resolved" and tone(e, False) == "bad" for e in events):
        return fmt["mention"] + "\n"
    return ""


def _line(e: dict, fmt: dict, label, state, md: bool = False, tg: bool = False) -> str:
    """One event on one line (compact): its dot, what, who, where, the detail."""
    show, esc = fmt["show"], (html.escape if tg else str)
    who = esc(str(e.get("label") or "?"))
    who = f"<b>{who}</b>" if tg else f"**{who}**" if md else who
    out = f"{DOT[tone(e, state(e) == 'resolved')]} {esc(label(e.get('kind', '')))} : {who}"
    if show["target"] and e.get("target"):
        out += f" <code>{esc(str(e['target']))}</code>" if tg else f" ({e['target']})"
    if show["machine"] and e.get("machine") and e.get("machine") != e.get("label"):
        out += f" · {esc(str(e['machine']))}"
    if text := _detail(e, show):
        out += f" · {esc(text)}"
    if show["time"] and fmt["style"] == "compact" and (t := when(e)):
        out += f" · {t}"
    return out


def telegram(title: str, events: list[dict], fmt: dict, label, state, base: str) -> dict:
    """sendMessage fields: text (HTML, or plain), and no sound for returns only when asked."""
    show = fmt["show"]
    if fmt["style"] == "detailed":
        blocks = [f"<b>{html.escape(title)}</b>"]
        for e in events[:15]:
            b = [f"{DOT[tone(e, state(e) == 'resolved')]} <b>{html.escape(label(e.get('kind', '')))}</b> · {html.escape(str(e.get('label') or '?'))}"]
            if show["machine"] and e.get("machine"):
                b.append(f"Machine : <b>{html.escape(str(e['machine']))}</b>")
            if show["target"] and e.get("target"):
                b.append(f"Cible : <code>{html.escape(str(e['target']))}</code>")
            if text := _detail(e, show):
                b.append(f"<i>{html.escape(text)}</i>")
            if show["time"] and (t := when(e)):
                b.append(t)
            blocks.append("\n".join(b))
        if len(events) > 15:
            blocks.append(f"… et {len(events) - 15} autres")
        text = "\n\n".join(blocks)
    else:
        text = "\n".join([f"<b>{html.escape(title)}</b>", *(_line(e, fmt, label, state, tg=True) for e in events[:15])])
        if len(events) > 15:
            text += f"\n… et {len(events) - 15} autres"
    if show["link"] and events and (url := link(events[0], base)):
        text += f'\n<a href="{html.escape(url, quote=True)}">Ouvrir dans MyServices</a>'
    out = {"text": text, "parse_mode": "HTML"}
    if fmt["silent_returns"] and events and all(state(e) == "resolved" for e in events):
        out["disable_notification"] = True
    return out
