#!/usr/bin/env python3
"""Comptes de la page MyServices (version Docker), en ligne de commande.

  docker compose exec myservices python3 -m msv.tools.manage users                      liste
  docker compose exec myservices python3 -m msv.tools.manage add <nom> [admin|viewer]   crée (mot de passe demandé)
  docker compose exec myservices python3 -m msv.tools.manage password <nom>             change le mot de passe
  docker compose exec myservices python3 -m msv.tools.manage otp-off <nom>              coupe la double authentification (téléphone et codes perdus)
  docker compose exec myservices python3 -m msv.tools.manage unlock <nom>               débloque un compte refusé pour trop d'échecs
  docker compose exec myservices python3 -m msv.tools.manage delete <nom>               supprime
  docker compose exec myservices python3 -m msv.tools.manage audit [N]                  N dernières actions
  docker compose exec myservices python3 -m msv.tools.manage encrypt-secrets            chiffre les secrets de config.json

Le premier compte se crée ici (jamais depuis la page : personne d'autre sur le réseau ne peut le prendre).
Mot de passe : demandé deux fois sans écho, ou lu sur l'entrée standard (--stdin), jamais en argument.
"""
from __future__ import annotations

import getpass
import sys
from datetime import datetime

from msv.core import app_user

app_user.drop_root()   # docker compose exec : root -> compte 10001, sinon la base et les secrets écrits seraient à root

from msv.core.auth import AuthError, Store, db_path
from msv.core.config import CFG
from msv.core.plural import plural

TOOL = "manage.py"

DB = db_path(CFG)


def ask_password() -> str:
    if "--stdin" in sys.argv:
        return sys.stdin.readline().rstrip("\n")
    p1 = getpass.getpass("Mot de passe (12 caractères minimum) : ")
    if p1 != getpass.getpass("Encore une fois : "):
        sys.exit("les deux saisies diffèrent")
    return p1


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print(__doc__)
        return 1
    store, cmd = Store(DB), args[0]
    try:
        if cmd == "users":
            for u in store.users():
                last = datetime.fromtimestamp(u["last_login"]).strftime("%Y-%m-%d %H:%M") if u["last_login"] else "jamais"
                print(f"{u['username']:24} {u['role']:7} dernière connexion : {last}{' (désactivé)' if u['disabled'] else ''}")
        elif cmd == "add" and len(args) >= 2:
            role = args[2] if len(args) > 2 else ("viewer" if store.has_users() else "admin")
            store.create_user(args[1], ask_password(), role)
            store.audit("compte créé", TOOL, None, f"{args[1]} ({role})")
            print(f"compte « {args[1]} » créé ({role})")
        elif cmd == "password" and len(args) == 2:
            store.set_password(args[1], ask_password())
            store.audit("mot de passe changé", TOOL, None, args[1])
            print(f"mot de passe de « {args[1]} » changé, ses sessions fermées")
        elif cmd == "otp-off" and len(args) == 2:
            if store.otp_off(args[1]):
                store.close_sessions(args[1])
                store.audit("double authentification coupée", TOOL, None, args[1])
                print(f"double authentification de « {args[1]} » coupée, ses sessions fermées : le mot de passe suffit")
            else:
                print(f"« {args[1]} » n'a pas de double authentification : rien à couper")
        elif cmd == "unlock" and len(args) == 2:
            store.unlock(args[1])
            store.audit("compte débloqué", TOOL, None, args[1])
            print(f"compte « {args[1]} » débloqué ; une adresse qui a fait 20 échecs reste refusée 15 minutes")
        elif cmd == "delete" and len(args) == 2:
            store.delete_user(args[1])
            store.audit("compte supprimé", TOOL, None, args[1])
            print(f"compte « {args[1]} » supprimé")
        elif cmd == "encrypt-secrets":
            import json
            import os
            from pathlib import Path

            from msv.core import secrets_store
            f = Path(os.environ.get("MYSERVICES_CONFIG") or "config.json")
            out, n = secrets_store.encrypt_all(json.loads(f.read_text(encoding="utf-8")), f)
            tmp = f.with_suffix(".tmp")
            tmp.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")  # NOSONAR S2083: path from the config or environment, never from a request; only the content comes from the user
            tmp.chmod(0o600)
            tmp.replace(f)
            store.audit("secrets chiffrés", TOOL, None, plural(n, "valeur"))
            # fixed text: neither the count nor the key path (read from MYSERVICES_SECRET_KEY) is printed, CodeQL takes both for secrets
            print(f"valeurs sensibles chiffrées dans {f} (clé : secret.key à côté, ou MYSERVICES_SECRET_KEY ; à sauvegarder avec /config)")
        elif cmd == "audit":
            for a in reversed(store.audit_log(int(args[1]) if len(args) > 1 else 50)):
                print(f"{datetime.fromtimestamp(a['ts']):%Y-%m-%d %H:%M:%S} {a['ip'] or '-':15} {a['username'] or '-':12} "
                      f"{a['action']} {a['detail'] or ''}")
        else:
            print(__doc__)
            return 1
    except AuthError as e:
        sys.exit(str(e))
    return 0


if __name__ == "__main__":
    sys.exit(main())
