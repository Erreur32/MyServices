<p><a href="configuration.md">English</a> · <b>Français</b> · <a href="../README.fr.md">Retour au README</a></p>

# Configuration

Presque tout se règle dans la page (Sources de données et Administration, dans le menu). Fichiers et variables, pour mémoire :

| | |
|---|---|
| `./config` | `config.json`, `services-meta.json`, `secret.key`, `agent-tls.pem` (certificat du port https des agents, une fois ouvert), `ssh/` (clé de l'app, alias, `known_hosts`) |
| `./data` | la page produite, caches, état, `myservices.db` (comptes, historique, alertes) |
| `MYSERVICES_PORT` | port de la page (défaut `8090`) |
| `MYSERVICES_AGENT_PORT` | port https des agents, avec le certificat que MyServices fabrique lui-même, pour une installation sans nom de domaine (défaut : aucun ; 1024 à 65535). Une fois posé, il ne se change plus dans la page |
| `MYSERVICES_ALLOW` | réseaux autorisés à ouvrir la page (défaut : réseaux privés, boucle locale et `100.64.0.0/10`, utilisé par Tailscale et le CGNAT) |
| `MYSERVICES_TRUSTED_PROXIES` | adresse de votre proxy inverse telle que MyServices la voit : celle affichée pour votre propre session dans le Profil (plusieurs : séparées par des virgules ; par défaut : aucune). MyServices lit alors l'adresse du visiteur dans le `X-Forwarded-For` qu'il envoie, et les cookies de session ne partent qu'en HTTPS quand il dit que la page est en HTTPS (`X-Forwarded-Proto`). Une adresse IP ou un réseau, jamais un nom ; un réseau ne doit contenir que des proxys. Sans elle, tous les visiteurs derrière le proxy ont l'adresse du proxy et partagent sa limite de connexion |
| `MYSERVICES_HOST_USER` | compte SSH de l'alias `hote` (la machine hôte) |
| `MYSERVICES_COLLECT_AT` | horaire de la collecte, `minutes heures` (défaut `0,15,30,45 *`) ; idem avec `MYSERVICES_WATCH_AT`, `MYSERVICES_HEALTH_AT` et `MYSERVICES_BACKUPS_AT` |
| `MYSERVICES_COOKIE_SECURE` | `1` : les cookies de session ne partent qu'en HTTPS, toujours ; se connecter par une adresse `http://` ne marche alors plus. Inutile derrière un proxy déclaré (`MYSERVICES_TRUSTED_PROXIES`) ou quand MyServices sert lui-même du HTTPS : c'est alors automatique, et l'adresse simple du réseau local continue de marcher |
| `MYSERVICES_NETSCAN_EVERY` | heures entre deux recherches automatiques sur le réseau local (`6` par défaut, `0` la coupe) ; une fois posée, elle ne se change plus dans la page |
| `MYSERVICES_GITHUB_TOKEN` | jeton GitHub facultatif (à grain fin, « Public repositories (read-only) », aucun droit) pour les dernières versions des logiciels installés à la main ; sans lui, requêtes anonymes, peu nombreuses et gardées en cache. Mettre la valeur dans `.env` et décommenter sa ligne sous `environment:` dans le compose |
| `TZ` | fuseau horaire |

Le proxy inverse et les cookies en HTTPS seul se règlent aussi dans Administration › Comptes et accès › Sessions et proxy, aussitôt et sans redémarrage, quand leur variable n'est pas dans le compose (`MYSERVICES_COOKIE_SECURE=0` y coupe le réglage des cookies si vous ne pouvez plus vous connecter). Les horaires se modifient aussi à chaud dans Sources de données › Tâches et horaires, sauf ceux fixés par une variable. Un exemple complet : [`deploy/compose.example.yaml`](../deploy/compose.example.yaml).

## Dépannage

- **La page ne s'ouvre pas** : vérifiez le port (`MYSERVICES_PORT`, 8090 par défaut) et que votre réseau est autorisé (`MYSERVICES_ALLOW` : réseaux privés par défaut). `docker compose logs myservices` dit pourquoi il s'est arrêté.
- **Impossible de créer le compte admin** : le premier compte doit être créé dans les 30 minutes après le démarrage. `docker compose restart myservices`, puis rouvrez la page.
- **Une machine est « SSH refusé »** : la clé de l'app n'y est pas autorisée, ou le port est faux. Sources de données › Agents et SSH › Connexions SSH donne la commande à coller sur la machine.
- **Un agent reste muet** : sa carte (Sources de données › Agents et SSH › Agents) dit quand il a parlé pour la dernière fois. Un PC renommé doit être confirmé une fois (« Confirmer ce nom ») ; un jeton révoqué demande une nouvelle commande d'installation.
- **Un connecteur échoue** : Sources de données › Connecteurs › Mes connecteurs, bouton **Tester** : le message dit quoi faire (clé refusée, adresse fausse, version non testée).
- **Un bug** : ouvrez une issue avec le formulaire « Bug report », avec votre version (À propos, dans le menu du compte) et ce que la page a affiché.
