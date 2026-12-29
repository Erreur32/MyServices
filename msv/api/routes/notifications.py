"""API routes: notifications."""
from __future__ import annotations

import os
import threading
from typing import Literal
from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from msv.api import common
from msv.api import server as core
from msv.core import auth as auth_mod
from msv.core.auth import AuthError
from msv.api.common import API, COOKIE, TOO_MANY_FAILURES, admin_only, admin_write, deny, ip_of, session_admin, store
from msv.core.plural import plural

ACCOUNTS_OFF = "comptes désactivés"

router = APIRouter()

class NotificationBody(BaseModel):
    name: str | None = Field(None, max_length=80)
    kind: Literal["report", "events"] | None = None
    config: dict | None = None
    channels: list[int] | None = None
    enabled: bool | None = None


class ExampleNames(BaseModel):
    names: list[str]


def notif_call(request: Request, action: str, detail: str, fn) -> JSONResponse | dict:
    from msv.alerts import alerts
    from msv.alerts import notifications
    if denied := admin_write(request):
        return denied
    try:
        out = fn(core.notifications_store())
    except (notifications.NotificationError, alerts.AlertError, ValueError, TypeError) as e:
        return deny(400, str(e))
    store().audit(action, request.state.user["username"], ip_of(request), detail)
    return {"ok": True, **(out if isinstance(out, dict) else {})}


@router.get(API + "/notifications", tags=["notifications"], summary="Notifications personnalisées, capteurs, machines, exemples (admin)")
def notifications_state(request: Request):
    from msv.alerts import alerts
    from msv.alerts import notifications
    if denied := admin_only(request):
        return denied
    n = core.notifications_store()
    _, data = n._data()
    names = {m["ip"]: m["name"] for m in data.get("machine_list") or [] if not m.get("disabled")}
    sent = [x for x in core.alerts_store().sent(200) if (x.get("rule") or "").startswith("🔔")][:30]
    return {"notifications": n.list(), "channels": core.alerts_store().channels(), "sent": sent,
            "sensors": [{"id": k, "label": v[0], "icon": v[1]} for k, v in notifications.SENSORS.items()],
            "machines": [{"ip": ip, "name": nm} for ip, nm in names.items()],
            "kinds": [{"id": k, "label": v[0], "group": v[1]} for k, v in alerts.KINDS.items()], "groups": alerts.GROUPS,
            "examples": [{k: e[k] for k in ("name", "kind", "config")} for e in notifications.EXAMPLES]}


@router.post(API + "/notifications", tags=["notifications"], summary="Ajouter une notification (admin)")
def notifications_add(body: NotificationBody, request: Request):
    return notif_call(request, "notification ajoutée", body.name or "", lambda n: {"id": n.add(body.model_dump(exclude_none=True))})


@router.patch(API + "/notifications/{nid}", tags=["notifications"], summary="Modifier une notification (admin)")
def notifications_update(nid: int, body: NotificationBody, request: Request):
    return notif_call(request, "notification modifiée", str(nid), lambda n: n.update(nid, body.model_dump(exclude_none=True)))


@router.delete(API + "/notifications/{nid}", tags=["notifications"], summary="Supprimer une notification (admin)")
def notifications_delete(nid: int, request: Request):
    return notif_call(request, "notification supprimée", str(nid), lambda n: n.delete(nid))


@router.post(API + "/notifications/{nid}/send", tags=["notifications"], summary="Envoyer maintenant un vrai message de cette notification (admin)")
def notifications_send(nid: int, request: Request):
    return notif_call(request, "notification envoyée maintenant", str(nid), lambda n: {"results": n.send_now(nid)})


@router.post(API + "/notifications/examples", tags=["notifications"], summary="Ajouter des exemples, désactivés (admin)")
def notifications_examples(body: ExampleNames, request: Request):
    return notif_call(request, "exemples de notification ajoutés", ", ".join(body.names)[:200], lambda n: {"added": n.add_examples(body.names)})


@router.get(API + "/audit", tags=["comptes"], summary="Journal des actions (admin)")
def audit(request: Request, limit: int = 200):
    return admin_only(request) or {"audit": store().audit_log(limit)}


class PasswordChange(BaseModel):
    current: str = Field(max_length=256)
    new: str = Field(max_length=256)


class OtpStep(BaseModel):
    password: str | None = Field(default=None, max_length=256)   # asked again to start, turn off or renew the recovery codes
    code: str | None = Field(default=None, max_length=32)        # the app's code (or a recovery code to turn off or renew)


@router.get(API + "/me/sessions", tags=["comptes"], summary="Mes sessions ouvertes")
def my_sessions(request: Request):
    u = request.state.user or {}
    if not common.AUTH or not u:
        return deny(400, ACCOUNTS_OFF)
    return {"sessions": store().sessions_of(u["username"], request.cookies.get(COOKIE)), "days": auth_mod.SESSION_DAYS}


@router.post(API + "/me/sessions/revoke-others", tags=["comptes"], summary="Fermer mes autres sessions (autres appareils)")
def revoke_other_sessions(request: Request):
    u = request.state.user or {}
    if not common.AUTH or not u or not request.cookies.get(COOKIE):
        return deny(400, SESSION_NEEDED)
    n = store().revoke_others(u["username"], request.cookies.get(COOKIE))
    store().audit("autres sessions fermées", u["username"], ip_of(request), plural(n, "session"))
    return {"ok": True, "closed": n, "message": plural(n, "autre session fermée", "autres sessions fermées")}


@router.get(API + "/security/sessions", tags=["comptes"], summary="Sessions ouvertes de tous les comptes (session admin)")
def open_sessions(request: Request):
    if denied := session_admin(request):
        return denied
    return {"sessions": store().all_sessions(request.cookies.get(COOKIE))}


@router.delete(API + "/security/sessions/{sid}", tags=["comptes"], summary="Fermer une session d'un compte (session admin)")
def close_open_session(sid: str, request: Request):
    if denied := session_admin(request):
        return denied
    if any(x["id"] == sid and x["current"] for x in store().all_sessions(request.cookies.get(COOKIE))):
        return deny(400, "session en cours : utiliser Se déconnecter")
    name = store().close_session(sid)
    if name is None:
        return deny(404, "session déjà fermée")
    store().audit("session fermée (admin)", request.state.user["username"], ip_of(request), name)
    return {"ok": True}


class SessionDays(BaseModel):
    days: int


@router.put(API + "/security/session-days", tags=["comptes"], summary="Durée des sessions, de 1 à 90 jours (admin)")
def set_session_days(body: SessionDays, request: Request):
    from msv.collect import system
    if denied := admin_write(request):
        return denied
    try:
        system.set_session_days(core, body.days)
    except AuthError as e:
        return deny(400, str(e))
    store().audit("durée des sessions changée", request.state.user["username"], ip_of(request), f"{body.days} jours")
    return {"ok": True, "days": body.days}


class ProxyConf(BaseModel):
    proxies: str = Field("", max_length=500)
    cookie_secure: bool = False


@router.get(API + "/security/proxy", tags=["comptes"], summary="Proxy inverse déclaré et cookies en HTTPS seulement, avec ce que MyServices voit de cette requête (admin)")
def proxy_get(request: Request):
    spec = core.CFG.get("trusted_proxies") or ""
    return admin_only(request) or {
        "proxies": spec, "proxies_unread": bool(spec and not core.trusted_proxies()), "proxies_fixed": "MYSERVICES_TRUSTED_PROXIES" in os.environ,
        "cookie_secure": core.CFG.get("cookie_secure") == "1", "cookie_fixed": "MYSERVICES_COOKIE_SECURE" in os.environ,
        "peer": common.peer_of(request), "visitor": ip_of(request), "forwarded": "x-forwarded-for" in request.headers, "https": common.over_https(request)}


@router.put(API + "/security/proxy", tags=["comptes"], summary="Déclarer le proxy inverse, cookies en HTTPS seulement (session admin)")
def proxy_put(body: ProxyConf, request: Request):
    """Refused when the one who asks would be locked out by it: their address no longer allowed, or cookies over https only from an http page."""
    from msv.collect import system
    if denied := admin_write(request):
        return denied
    if (request.state.user or {}).get("token"):
        return deny(403, SESSION_NEEDED)
    fixed = "MYSERVICES_TRUSTED_PROXIES" in os.environ   # what the page sends back is then the value of the compose file, not a choice
    spec = "" if fixed else ", ".join(p.strip() for p in body.proxies.split(",") if p.strip())
    try:
        nets = core.proxies(spec)
    except ValueError:
        return deny(400, "adresse du proxy invalide : une adresse IP ou un réseau (192.168.1.10, 172.18.0.0/16), séparés par des virgules")
    if not fixed and not common.client_allowed(ip_of(request, nets)):
        return deny(400, f"réglage refusé, il vous fermerait la page : votre adresse ({ip_of(request, nets)}) n'est pas dans les réseaux autorisés (MYSERVICES_ALLOW)")
    if body.cookie_secure and core.CFG.get("cookie_secure") != "1" and not common.over_https(request):
        return deny(400, "ouvrez d'abord MyServices par son adresse https, puis refaites ce réglage : sinon vous ne pourriez plus vous connecter")
    system.set_proxy(core, spec, body.cookie_secure)
    store().audit("proxy et cookies réglés", request.state.user["username"], ip_of(request), f"proxy : {core.CFG.get('trusted_proxies') or 'aucun'} ; cookies https seulement : {'oui' if body.cookie_secure else 'non'}")
    return proxy_get(request)


SESSION_NEEDED = "session requise"   # account changes (e-mail, avatar): a signed-in person, never an API token


class EmailBody(BaseModel):
    email: str = Field(max_length=254)
    current: str = Field(default="", max_length=256)   # the account's password: a session left open is not enough to move the reset link elsewhere


@router.put(API + "/me/email", tags=["comptes"], summary="Mon adresse e-mail (lien de mot de passe oublié)")
def set_my_email(body: EmailBody, request: Request):
    u, ip = request.state.user or {}, ip_of(request)
    if not common.AUTH or not u or u.get("token"):
        return deny(400, ACCOUNTS_OFF if not common.AUTH else SESSION_NEEDED)
    if store().verify(u["username"], body.current, ip) is None:  # a failure counted like a missed sign-in
        return deny(401, "mot de passe actuel incorrect")
    old = store().email_of(u["username"])
    try:
        email = store().set_email(u["username"], body.email)
    except AuthError as e:
        return deny(400, str(e))
    store().audit("adresse e-mail changée", u["username"], ip)
    if old and old != email and mailer_ready():
        notify_old_address(old, u["username"], ip)
    return {"ok": True, "email": email}


def mailer_ready() -> bool:
    from msv.alerts import mailer
    return mailer.ready(core.CFG)


def notify_old_address(old: str, username: str, ip: str) -> None:
    """The previous address is told its account changed its e-mail: a change nobody asked for is seen. Sent aside, like the reset link."""
    from msv.alerts import mailer
    subject, text = mailer.email_changed_text(username)

    def go():
        try:
            mailer.send(core.CFG, old, subject, text)
        except mailer.MailError as e:
            store().audit("ancienne adresse non prévenue", username, ip, str(e))
    threading.Thread(target=go, daemon=True).start()


class AvatarBody(BaseModel):
    image: str = Field(max_length=720_000)   # data URL, base64 of 512 KB at most


@router.put(API + "/me/avatar", tags=["comptes"], summary="Mon avatar : PNG, JPEG, WebP, GIF ou SVG (512 Ko au plus, SVG nettoyé)")
def set_my_avatar(body: AvatarBody, request: Request):
    from msv.core import avatars
    u = request.state.user or {}
    if not common.AUTH or not u or u.get("token"):
        return deny(400, ACCOUNTS_OFF if not AUcommon.TH else SESSION_NEEDED)
    try:
        raw, mime = avatars.from_data_url(body.image)
    except avatars.AvatarError as e:
        return deny(400, str(e))
    store().set_avatar(u["username"], raw, mime)
    store().audit("avatar changé", u["username"], ip_of(request), mime)
    return {"ok": True, "avatar": avatars.version(raw)}


@router.delete(API + "/me/avatar", tags=["comptes"], summary="Retirer mon avatar")
def delete_my_avatar(request: Request):
    u = request.state.user or {}
    if not common.AUTH or not u or u.get("token"):
        return deny(400, ACCOUNTS_OFF if not AUcommon.TH else SESSION_NEEDED)
    store().set_avatar(u["username"], None, None)
    store().audit("avatar retiré", u["username"], ip_of(request))
    return {"ok": True, "avatar": None}


@router.get(API + "/users/{name}/avatar", tags=["comptes"], summary="Avatar d'un compte (image ; 404 sans avatar)")
def user_avatar(name: str, request: Request):
    from msv.core import avatars
    if not common.AUTH or not request.state.user:
        return deny(404, "aucun avatar")
    got = store().avatar(name)
    if got is None:
        return deny(404, "aucun avatar")
    raw, mime = got
    # an SVG opened on its own runs nothing (sandbox), and the browser never guesses another type
    return Response(raw, media_type=mime, headers={"Content-Security-Policy": avatars.SERVE_CSP, "X-Content-Type-Options": "nosniff",
                                                    "Cache-Control": "private, max-age=86400", "Content-Disposition": "inline"})


class IconBody(BaseModel):
    image: str = Field(max_length=720_000)   # data URL, base64 of 512 KB at most
    name: str | None = Field(default=None, max_length=80)


@router.get(API + "/icons", tags=["icônes"], summary="Icônes importées pour les machines et les services")
def icons_list(request: Request):
    from msv.core import custom_icons
    if common.AUTH and not request.state.user:
        return deny(401, "session requise")
    return {"icons": custom_icons.listing(), "max": custom_icons.MAX_ICONS}


@router.post(API + "/icons", tags=["icônes"], summary="Importer une icône : PNG, JPEG, WebP, GIF ou SVG (512 Ko au plus, SVG nettoyé) (admin)")
def icons_add(body: IconBody, request: Request):
    from msv.core import avatars
    from msv.core import custom_icons
    if denied := admin_write(request):
        return denied
    try:
        raw, _ = avatars.from_data_url(body.image)
        key = custom_icons.add(raw, body.name)
    except (avatars.AvatarError, custom_icons.IconError) as e:
        return deny(400, str(e))
    store().audit("icône importée", request.state.user["username"], ip_of(request), key)
    return {"ok": True, "key": key}


@router.get(API + "/icons/{key}", tags=["icônes"], summary="Une icône importée (image ; 404 si inconnue)")
def icons_get(key: str, request: Request):
    from msv.core import avatars
    from msv.core import custom_icons
    if common.AUTH and not request.state.user:
        return deny(404, "aucune icône")
    got = custom_icons.get(key)
    if got is None:
        return deny(404, "aucune icône")
    raw, mime = got
    # same guard as an avatar: an SVG opened on its own runs nothing, and the type is never guessed. The key is a fingerprint: cache for good
    return Response(raw, media_type=mime, headers={"Content-Security-Policy": avatars.SERVE_CSP, "X-Content-Type-Options": "nosniff",   # NOSONAR S5131: checked by avatars.check, sent with a sandbox CSP and nosniff
                                                    "Cache-Control": "private, max-age=31536000, immutable", "Content-Disposition": "inline"})


@router.delete(API + "/icons/{key}", tags=["icônes"], summary="Supprimer une icône importée, si aucune machine ni aucun service ne l'utilise (admin)")
def icons_delete(key: str, request: Request):
    from msv.core import custom_icons
    if denied := admin_write(request):
        return denied
    try:
        meta_text = Path(core.CFG["meta"]).read_text(encoding="utf-8")
    except OSError:
        meta_text = ""
    if custom_icons.used(key, meta_text):
        return deny(409, "icône encore utilisée par une machine ou un service : en choisir une autre d'abord")
    if not custom_icons.remove(key):
        return deny(404, "icône inconnue")
    store().audit("icône supprimée", request.state.user["username"], ip_of(request), key)
    return {"ok": True}


class Forgot(BaseModel):
    identity: str = Field(max_length=254)


FORGOT_ANSWER = "si un compte correspond et a une adresse e-mail, un lien vient d'y être envoyé (valable 30 minutes)"


@router.post(API + "/password/forgot", tags=["comptes"], summary="Mot de passe oublié : lien envoyé par e-mail (même réponse, compte connu ou non)")
def password_forgot(body: Forgot, request: Request):
    from msv.alerts import mailer
    ip = ip_of(request)
    if not common.AUTH:
        return deny(400, ACCOUNTS_OFF)
    if not mailer.ready(core.CFG):
        return deny(503, "envoi d'e-mails non réglé : demander à un administrateur")
    try:
        store().count_failure(ip, "forgot " + body.identity)   # every request counts: no guessing of names or addresses, no flood of e-mails (the space: never the name of an account)
    except auth_mod.TooManyFailures:
        return deny(429, "trop de demandes : réessayer dans 15 minutes")
    row = store().reset_target(body.identity)
    token = store().create_reset(row["id"], ip) if row else None
    if token:
        subject, text = mailer.reset_text(core.CFG["page_url"], token, row["username"], auth_mod.RESET_MIN)
        def go(to=row["email"], name=row["username"]):   # sent aside: the answer takes the same time, account known or not
            try:
                mailer.send(core.CFG, to, subject, text)
                store().audit("lien de mot de passe envoyé", name, ip)
            except mailer.MailError as e:
                store().audit("lien de mot de passe non envoyé", name, ip, str(e))
        threading.Thread(target=go, daemon=True).start()
    store().audit("mot de passe oublié demandé", (body.identity or "")[:64], ip)
    return {"ok": True, "message": FORGOT_ANSWER}


class Reset(BaseModel):
    token: str = Field(max_length=128)
    password: str = Field(max_length=256)


@router.get(API + "/password/reset", tags=["comptes"], summary="Lien de réinitialisation encore valable ?")
def password_reset_state(token: str = ""):
    return {"valid": store().reset_valid(token)}


@router.post(API + "/password/reset", tags=["comptes"], summary="Nouveau mot de passe par un lien reçu par e-mail (une fois, 30 min)")
def password_reset(body: Reset, request: Request):
    ip = ip_of(request)
    if store().too_many_failures(ip):
        return deny(429, TOO_MANY_FAILURES)
    try:
        name = store().use_reset(body.token, body.password)
    except AuthError as e:
        if not store().reset_valid(body.token):
            store().count_failure(ip)   # a wrong or old link counts as a failed sign-in
        return deny(400, str(e))
    store().audit("mot de passe réinitialisé (lien e-mail)", name, ip)
    return {"ok": True, "message": "mot de passe changé : se connecter"}


@router.get(API + "/system/mail", tags=["système"], summary="Envoi d'e-mails : réglages, sans le mot de passe (admin)")
def mail_get(request: Request):
    from msv.collect import system
    return admin_only(request) or system.mail_settings(core)


class MailConf(BaseModel):
    host: str = Field("", max_length=253)
    port: int = 587
    security: str = Field("starttls", max_length=10)
    user: str = Field("", max_length=254)
    password: str | None = Field(None, max_length=256)   # left empty it is kept, « - » clears it
    sender: str = Field("", max_length=254)
    page_url: str = Field("", max_length=300)


@router.put(API + "/system/mail", tags=["système"], summary="Envoi d'e-mails : serveur SMTP, expéditeur, adresse de la page (admin)")
def mail_put(body: MailConf, request: Request):
    from msv.collect import system
    if denied := admin_write(request):
        return denied
    try:
        out = system.set_mail_settings(core, body.host, body.port, body.security, body.user, body.password, body.sender, body.page_url)
    except ValueError as e:
        return deny(400, str(e))
    store().audit("envoi d'e-mails réglé", request.state.user["username"], ip_of(request), body.host)
    return out


class MqttConf(BaseModel):
    enabled: bool = False
    host: str = Field("", max_length=253)
    port: int = 1883
    tls: bool = False
    user: str = Field("", max_length=254)
    password: str | None = Field(None, max_length=256)   # left empty it is kept, « - » clears it
    prefix: str = Field("homeassistant", max_length=80)
    base: str = Field("myservices", max_length=80)
    groups: list[str] = Field(default_factory=list, max_length=10)


def mqtt_page() -> dict:
    from msv.export import ha_mqtt
    st = ha_mqtt.read_state(Path(core.CFG["state_dir"]))
    entities = sum(1 for t in st["topics"] if t.endswith("/config"))
    return {**ha_mqtt.settings(core.CFG), "groups_all": list(ha_mqtt.GROUPS), "entities": entities, "runs": st["runs"]}


@router.get(API + "/system/mqtt", tags=["système"], summary="Export MQTT vers Home Assistant : réglages sans le mot de passe, dernières publications (admin)")
def mqtt_get(request: Request):
    return admin_only(request) or mqtt_page()


@router.put(API + "/system/mqtt", tags=["système"], summary="Export MQTT vers Home Assistant : broker, compte, sujets, groupes publiés (admin)")
def mqtt_put(body: MqttConf, request: Request):
    from msv.collect import system
    if denied := admin_write(request):
        return denied
    try:
        system.set_mqtt_settings(core, body.model_dump())
    except ValueError as e:
        return deny(400, str(e))
    store().audit("export MQTT réglé" if body.enabled else "export MQTT coupé", request.state.user["username"], ip_of(request), f"{body.host}:{body.port}")
    return mqtt_page()


@router.post(API + "/system/mqtt/test", tags=["système"], summary="Tester la connexion au broker et le droit d'écrire (admin)")
def mqtt_test(request: Request, body: MqttConf | None = None):
    """With a body: tries those values without saving them (an empty password takes the saved one); without: the saved settings."""
    from msv.export import ha_mqtt
    from msv.export.mqtt import MqttError
    if denied := admin_write(request):
        return denied
    cfg = dict(core.CFG)
    if body and body.host:
        cfg.update({"mqtt_host": body.host.strip(), "mqtt_port": body.port, "mqtt_tls": body.tls, "mqtt_user": body.user.strip(), "mqtt_base": body.base})
        if body.password:
            cfg["mqtt_password"] = "" if body.password == "-" else body.password
    try:
        ha_mqtt.check(cfg.get("mqtt_host") or "", int(cfg.get("mqtt_port") or 1883), cfg.get("mqtt_prefix") or "homeassistant", cfg.get("mqtt_base") or "myservices", [])
        return ha_mqtt.test(cfg)
    except ValueError as e:
        return deny(400, str(e))
    except MqttError as e:   # the broker's answer, in words (unreachable, account refused…), shown by the page
        return deny(502, str(e))


@router.post(API + "/system/mqtt/publish", tags=["système"], summary="Publier maintenant vers Home Assistant (admin)")
def mqtt_publish_now(request: Request):
    from msv.api.common import mqtt_publish
    if denied := admin_write(request):
        return denied
    out = mqtt_publish("à la demande")
    if out is None:
        return deny(400, "export MQTT coupé ou broker non réglé")
    store().audit("export MQTT publié", request.state.user["username"], ip_of(request), out.get("message", ""))
    return {**out, "page": mqtt_page()}


@router.post(API + "/system/mqtt/remove", tags=["système"], summary="Retirer de Home Assistant tout ce que MyServices y a publié (admin)")
def mqtt_remove(request: Request):
    from msv.export import ha_mqtt
    from msv.export.mqtt import MqttError
    if denied := admin_write(request):
        return denied
    try:
        out = ha_mqtt.remove_all(core.CFG, Path(core.CFG["state_dir"]))
    except MqttError as e:
        return deny(502, str(e))
    store().audit("export MQTT retiré de Home Assistant", request.state.user["username"], ip_of(request), out["message"])
    return {**out, "page": mqtt_page()}


@router.post(API + "/system/mail/test", tags=["système"], summary="Envoyer un e-mail de test à sa propre adresse (admin)")
def mail_test(request: Request, body: MailConf | None = None):
    """With a body: tries those values without saving them; without: the saved settings."""
    from msv.alerts import mailer
    from msv.collect import system
    if denied := admin_write(request):
        return denied
    u = request.state.user
    owner = (u["token"].get("created_by") or "") if u.get("token") else u["username"]  # a token writes to its creator
    to = store().email_of(owner)
    if not to:
        return deny(400, "votre compte n'a pas d'adresse e-mail : l'ajouter dans Profil" if not u.get("token")
                    else "le compte qui a créé ce jeton n'a pas d'adresse e-mail : l'ajouter dans Profil")
    try:
        cfg = system.mail_trial(core.CFG, body.host, body.port, body.security, body.user, body.password, body.sender, body.page_url) if body and body.host else core.CFG
    except ValueError as e:
        return deny(400, str(e))
    try:
        mailer.send(cfg, to, "MyServices : e-mail de test",
                    f"Bonjour,\n\nL'envoi d'e-mails de MyServices fonctionne.\nAdresse de la page : {cfg.get('page_url')}\n\n-- MyServices\n")
    except mailer.MailError as e:
        return deny(502, str(e))
    store().audit("e-mail de test envoyé", request.state.user["username"], ip_of(request), to)
    return {"ok": True, "message": f"e-mail de test envoyé à {to}"}


@router.post(API + "/me/password", tags=["comptes"], summary="Changer son mot de passe")
def change_password(body: PasswordChange, request: Request):
    u, ip = request.state.user or {}, ip_of(request)
    if not common.AUTH or not u:
        return deny(400, ACCOUNTS_OFF)
    if store().verify(u["username"], body.current, ip) is None:  # même limite qu'à la connexion : pas d'essais sans fin avec une session volée
        return deny(401, "mot de passe actuel incorrect")
    try:
        store().set_password(u["username"], body.new)  # ferme aussi toutes ses sessions
    except AuthError as e:
        return deny(400, str(e))
    store().audit("mot de passe changé", u["username"], ip)
    return {"ok": True, "message": "mot de passe changé : se reconnecter"}


def _me_only(request: Request) -> tuple[dict, str, JSONResponse | None]:
    """The signed-in account for its own two-factor settings: a session (never an API token), with the sign-in failure limit."""
    u, ip = request.state.user or {}, ip_of(request)
    if not common.AUTH or not u or u.get("token"):
        return u, ip, deny(400, "réservé à un compte connecté (pas à un jeton)")
    if store().too_many_failures(ip, u["username"]):
        return u, ip, deny(429, TOO_MANY_FAILURES)
    return u, ip, None


def _password_again(u: dict, body: OtpStep, ip: str) -> JSONResponse | None:
    if store().verify(u["username"], body.password or "", ip) is None:   # a failure counted like a sign-in
        return deny(401, "mot de passe incorrect")
    return None


def _code_again(u: dict, body: OtpStep, ip: str) -> JSONResponse | None:
    if not store().otp_check(u["username"], body.code, ip):
        return deny(401, "code incorrect")
    return None


@router.get(API + "/me/otp", tags=["comptes"], summary="Ma double authentification : allumée, codes de secours restants")
def otp_state(request: Request):
    u, _, denied = _me_only(request)
    return denied or store().otp_status(u["username"])


@router.post(API + "/me/otp/setup", tags=["comptes"], summary="Commencer la double authentification : nouvelle clé et lien otpauth (mot de passe demandé)")
def otp_setup(body: OtpStep, request: Request):
    from msv.core import totp
    u, ip, denied = _me_only(request)
    if denied or (denied := _password_again(u, body, ip)):
        return denied
    secret = store().otp_begin(u["username"])
    return {"secret": secret, "uri": totp.uri(secret, u["username"]), "digits": totp.DIGITS, "period": totp.STEP}


@router.post(API + "/me/otp/enable", tags=["comptes"], summary="Confirmer avec le premier code : double authentification allumée, codes de secours (montrés une fois)")
def otp_enable(body: OtpStep, request: Request):
    u, ip, denied = _me_only(request)
    if denied:
        return denied
    try:
        codes = store().otp_enable(u["username"], body.code)
    except AuthError as e:
        return deny(400, str(e))
    store().revoke_others(u["username"], request.cookies.get(COOKIE))   # opened with the password alone
    store().audit("double authentification allumée", u["username"], ip)
    return {"on": True, "recovery": codes}


@router.post(API + "/me/otp/disable", tags=["comptes"], summary="Couper ma double authentification (mot de passe et code demandés)")
def otp_disable(body: OtpStep, request: Request):
    u, ip, denied = _me_only(request)
    if denied or (denied := _password_again(u, body, ip) or _code_again(u, body, ip)):
        return denied
    store().otp_off(u["username"])
    store().audit("double authentification coupée", u["username"], ip)
    return {"on": False}


@router.post(API + "/me/otp/recovery", tags=["comptes"], summary="Nouveaux codes de secours : les anciens ne valent plus (mot de passe et code demandés)")
def otp_recovery(body: OtpStep, request: Request):
    u, ip, denied = _me_only(request)
    if denied or (denied := _password_again(u, body, ip) or _code_again(u, body, ip)):
        return denied
    codes = store().otp_new_recovery(u["username"])
    store().audit("codes de secours renouvelés", u["username"], ip)
    return {"recovery": codes}
