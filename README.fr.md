<p align="center"><a href="README.md">English</a> · <b>Français</b></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.png">
    <img src="docs/logo-light.png" alt="MyServices" width="380">
  </picture>
</p>

<p align="center">
  <b>Tous les services et toutes les machines de votre réseau, sur une seule page, en lecture seule.</b><br>
  <sub>Il s'appuie sur les outils que vous utilisez déjà, sans les remplacer et sans jamais y écrire.<br>
  Là où aucun d'eux ne couvre une machine, MyServices la lit lui-même : par son agent Linux ou Windows, ou par SSH.</sub>
</p>

<p align="center">
  <a href="https://github.com/Erreur32/MyServices/releases/latest"><img alt="Version" src="https://img.shields.io/github/v/release/Erreur32/MyServices?label=version&color=3da9fc"></a>
  <img alt="Stade" src="https://img.shields.io/badge/stade-jeune%20mais%20fonctionnel-f59e0b">
  <img alt="Lecture seule" src="https://img.shields.io/badge/acc%C3%A8s-lecture%20seule-22c55e">
  <a href="https://github.com/Erreur32/MyServices/pkgs/container/myservices"><img alt="Image Docker" src="https://img.shields.io/badge/image-ghcr.io%2Ferreur32%2Fmyservices-2496ED?logo=docker&logoColor=white"></a>
  <img alt="Architectures" src="https://img.shields.io/badge/arch-amd64%20%7C%20arm64-555">
  <a href="https://github.com/Erreur32/MyServices/actions/workflows/docker-publish.yml"><img alt="Tests et image Docker" src="https://github.com/Erreur32/MyServices/actions/workflows/docker-publish.yml/badge.svg"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/Erreur32/MyServices"><img alt="OpenSSF Scorecard" src="https://api.scorecard.dev/projects/github.com/Erreur32/MyServices/badge"></a>
</p>

<p align="center">
  <img src="docs/screenshot-dashboard.png" alt="Page Accueil › Tableau de bord de MyServices : machines, services, réseau, sauvegardes et connecteurs d'un coup d'œil, ce qui est à traiter et ce qui a changé depuis hier (noms de domaine floutés)" width="900"><br>
  <sub>Accueil › Tableau de bord : ce qui demande un regard, ce qui a changé depuis hier, les dernières alertes envoyées (noms de domaine floutés).</sub>
</p>

<p align="center">
  <img src="docs/screenshot-history.png" alt="Page Accueil › Événements de MyServices : les événements sur 7 jours, par type et par jour, puis un par un (noms de domaine floutés)" width="900"><br>
  <sub>Accueil › Événements : ce qui est tombé, revenu, apparu ou disparu (noms de domaine floutés).</sub>
</p>

<p align="center">
  <img src="docs/screenshot-connectors.png" alt="Page Connecteurs › Mes connecteurs de MyServices : chaque outil relié avec son état, sa version et ses chiffres principaux (noms de domaine floutés)" width="900"><br>
  <sub>Connecteurs › Mes connecteurs : chaque outil relié, son état et ses chiffres principaux (noms de domaine floutés).</sub>
</p>

<p align="center">
  <img src="docs/screenshot-available.png" alt="Page Connecteurs › Disponibles de MyServices : la liste des outils qui peuvent être reliés" width="900"><br>
  <sub>Connecteurs › Disponibles : les outils que MyServices sait lire, ajoutés en quelques clics.</sub>
</p>

> ## Jeune, mais ça marche
>
> MyServices est un **jeune projet (`0.x`) qui fait déjà son travail** : il lit vos machines et vos services, montre leur état sur une seule
> page, garde un historique et lève des alertes. Il est maintenant ouvert à tous, et il **évolue encore vite** : les écrans, les réglages et
> les données enregistrées peuvent changer d'une version à l'autre.
>
> - **Ce qui est solide** : le cœur (collecte, santé, historique, alertes, comptes, API et MCP) et les connecteurs utilisés tous les jours sur
>   le réseau de l'auteur (environ 25, [en gras dans le tableau](docs/connectors.fr.md)).
> - **Ce qui est moins testé** : les autres connecteurs ont été écrits d'après la documentation de chaque service et essayés seulement contre
>   des serveurs simulés ; ils peuvent donc ne pas correspondre à toutes les versions ou installations. C'est pareil pour l'agent Windows
>   (un seul PC pour l'instant). Le [tableau des connecteurs](docs/connectors.fr.md) plus bas dit lesquels sont lesquels. Si l'un ne correspond pas à
>   votre vrai service, dites-le-nous.
> - **Il ne fait que lire** vos machines : l'essayer présente peu de risque. Gardez une copie de `config/` et `data/` avant chaque mise à
>   jour, et laissez-le sur votre réseau local (jamais exposé directement sur Internet).
> - **Les retours sont les bienvenus** : [questions et idées](https://github.com/Erreur32/MyServices/discussions), bugs et demandes de
>   connecteur (voir plus bas). Les pull requests ne sont pas encore traitées.
>
> Chaque version est étiquetée et publiée comme image Docker. Les numéros restent **sous la 2.0.0** tant que le projet n'est pas déclaré stable (`0.84.0`, `0.84.1`…).
> Détail : [CHANGELOG.md](CHANGELOG.md) (en anglais) · [RELEASE-NOTES.md](RELEASE-NOTES.md) (en anglais).

## Local uniquement, respect de la vie privée

**Toutes vos données restent sur votre machine.** Pas de cloud, pas d'abonnement, pas de compte chez nous, pas de télémétrie. MyServices n'envoie rien sur votre réseau à qui que ce soit.

Il ne sort que pour ce que vous voyez et choisissez : la recherche d'une nouvelle version (GitHub), les connecteurs que vous ajoutez pour un service en ligne, et les canaux de notification que vous activez (Discord, Telegram, webhook) et le serveur d'e-mail que vous réglez pour les messages des comptes. Les icônes des services sont lues directement sur vos services, jamais par un tiers. Les agents n'envoient qu'à votre propre MyServices, et leurs secrets restent sur chaque machine.

## En bref

MyServices rassemble les services de toutes les machines de votre réseau local et en montre l'état en direct, **sur une seule page**. Il
interroge l'API des outils que vous utilisez déjà (et la machine elle-même, par son agent Linux ou Windows, ou par SSH), recoupe leurs réponses et vous
signale ce qui demande votre attention.

- **Lecture seule** : rien n'est écrit sur ce qu'il observe.
- **Un seul conteneur** : collecte, veille, santé, sauvegardes, comptes, API et page web.
- Un **assistant de démarrage** : une décision à la fois, qui recommande la façon la plus simple de lire chaque machine, puis les connecteurs des applications reconnues.
- **Machines** lues par un petit agent (Linux et Windows), par SSH là où aucun agent ne peut être installé, par leur propre API (ESXi, NAS, box), ou simplement par ping.
- **Une règle simple** : l'agent lit la machine, les connecteurs lisent les applications. AdGuard Home, Nginx Proxy Manager et les autres ont chacun un connecteur que vous voyez, testez et pouvez couper.
- **Plus de 80 connecteurs** : Nginx Proxy Manager, AdGuard Home, Home Assistant, Proxmox, UniFi, MynetworK, Beszel, Ollama, Frigate… (lesquels sont éprouvés : voir [Connecteurs](docs/connectors.fr.md)).
- **Cadres en direct avec historique** : joignabilité, santé, processeur et mémoire, services, sauvegardes, et le débit de votre accès Internet (Freebox et UniFi), sur 24 heures, 3 jours ou 7 jours.
- **Un historique** de chaque événement, avec ce qui l'a détecté et d'où vient l'information.
- **Contrôles de santé** par machine : disques et SMART, mémoire, charge et température, services en échec, Docker, erreurs du noyau, partages réseau, mises à jour en attente ; chaque problème dit en mots, avec ses propres seuils par machine (voir [Contrôles de santé](docs/health-checks.fr.md)).
- **Le réseau de chaque machine** : son IP, les serveurs DNS qu'elle interroge vraiment, sa passerelle, et tous les noms DNS qui y mènent (NPM, Cloudflare, AdGuard, vhosts, PTR) avec leur état.
- **Binaires système** installés à la main : leur version face à la dernière publiée sur GitHub ; jamais mis à jour à votre place, la commande officielle est affichée.
- **Des icônes de services** : chaque service affiche son logo ou le favicon de son propre site, lu directement sur le service, jamais par un tiers.
- **Schémas** générés pour vous (réseau, accès aux machines, sauvegardes, et d'autres en un clic ; page en chantier, pas encore dans les images publiées).
- **Alertes et notifications** sur Discord, Telegram et webhook.
- Une **API REST** et un **serveur MCP** pour vos outils et assistants IA.
- **Home Assistant par MQTT** : après chaque passage, MyServices publie son état sur votre broker et Home Assistant crée tout seul les appareils et les capteurs (MQTT Discovery), en lecture seule.

## Ce qui est testé et fonctionne

Vérifié sur le vrai réseau de l'auteur (environ 20 machines et 200 services) :

- **Machines** : agent Linux, SSH sous Linux, agent Windows (un seul PC pour l'instant), ping et recherche réseau.
- **Services** : hôtes Nginx Proxy Manager, conteneurs Docker, services locaux, domaines et leurs icônes.
- **Suivi** : historique, disponibilité, contrôles de santé, règles d'alerte, et alertes sur Discord et Telegram.
- **Sauvegardes** : dossiers suivis par l'agent ou par SSH, et leurs copies sur un partage Freebox.
- **Accès** : comptes, API REST et serveur MCP.
- **Home Assistant par MQTT** : appareils et capteurs créés dans le Home Assistant de l'auteur (broker Mosquitto).
- **Connecteurs** : ceux [en gras dans le tableau](docs/connectors.fr.md).

Pas encore validé sur une vraie installation : les autres connecteurs, dont Proxmox et Veeam (en attente d'un testeur). Synology DSM a été confirmé par un utilisateur (DSM 7.1).

## Démarrage rapide (sur une machine de test)

```bash
mkdir -p /opt/myservices && cd /opt/myservices
curl -fsSLo docker-compose.yaml https://raw.githubusercontent.com/Erreur32/MyServices/main/deploy/compose.example.yaml
# facultatif : changer le port (8090 par défaut), voir la note plus bas
curl -fsSLo .env https://raw.githubusercontent.com/Erreur32/MyServices/main/deploy/env.example && nano .env      # modifier MYSERVICES_PORT
docker compose up -d
```

Ensuite :

1. Ouvrez **`http://<IP>:8090/`** **dans les 30 minutes** et créez le compte admin (passé ce délai : `docker compose restart myservices`, puis recommencez).
2. Suivez l'**assistant de démarrage**, qui s'ouvre tout seul la première fois : six courtes étapes (bienvenue, cette machine, le réseau, la façon de lire chaque machine, vos applications et leurs connecteurs, le résumé). Chaque étape se passe et se refait depuis le menu du compte, « Revoir l'assistant de démarrage ».
3. Installez l'agent sur vos machines Linux et vos PC Windows : **Sources de données › Agents et SSH › Agents**, bouton **+ Agent**, donne la commande à coller. Le SSH reste pour un Mac, un ESXi sans API, ou une machine où aucun agent ne peut être installé : la clé de l'app est dans **Connexions SSH**, juste à côté.
4. Reliez vos applications (AdGuard Home, Nginx Proxy Manager, Proxmox…) : **Sources de données › Connecteurs › Détectés à relier** propose celles qu'il a reconnues.
5. La page **Aide** (en bas du menu, ou menu du compte) explique chaque page.

> **L'application écoute sur le port `8090`.** C'est un réglage, pas une valeur figée : si le 8090 est déjà pris sur votre machine, mettez **`MYSERVICES_PORT=8095`** (ou un autre port libre) dans un fichier `.env` à côté de `docker-compose.yaml` (exemple : [`deploy/env.example`](deploy/env.example), téléchargé par le second `curl` ci-dessus), puis lancez `docker compose up -d` et ouvrez `http://<IP>:8095/`. Le conteneur utilise le réseau de l'hôte : modifier un `ports:` ne servirait à rien.

Image : `ghcr.io/erreur32/myservices` (amd64 et arm64). `:latest` suit le dernier tag, `:0.84.0` une version précise. Les images ne sont publiées que sur un tag de version, jamais sur une simple fusion.
Mise à jour : copiez d'abord `./config` et `./data`, lisez [MIGRATION.md](MIGRATION.md) pour la version visée (la plupart disent « Nothing to do »), puis `docker compose pull && docker compose up -d`. Réglages et données vivent dans ces deux volumes.

---

## Questions, idées, demandes de connecteur

- **Une question ou une idée** : [Discussions](https://github.com/Erreur32/MyServices/discussions).
- **Un bug** : ouvrir une issue avec le formulaire « Bug report » (le projet est en développement : vérifiez d'abord que vous avez la dernière image).
- **Un nouveau connecteur** (un service que MyServices devrait lire) : lire [Comment demander un connecteur](docs/CONNECTOR-REQUESTS.md)
  (en anglais), puis utiliser le formulaire d'issue « Connector request ».

Les pull requests ne sont pas encore traitées (voir l'avertissement en haut).

## Documentation

Chaque sujet a sa propre page, en français et en anglais :

| Sujet | Ce que l'on y trouve |
|---|---|
| [Le menu](docs/menu.fr.md) | chaque page et sous-page, groupe par groupe |
| [Machines et agents](docs/machines-and-agents.fr.md) | les agents Linux et Windows, le SSH, les connecteurs, le ping ; lequel choisir ; les options de l'agent |
| [Contrôles de santé](docs/health-checks.fr.md) | ce qui est contrôlé sur chaque machine, les seuils et comment les changer |
| [Connecteurs](docs/connectors.fr.md) | les plus de 80 connecteurs par famille, et lesquels sont éprouvés sur un vrai réseau |
| [Sauvegardes](docs/backups.fr.md) | dossiers, Veeam, Proxmox Backup Server, Synology, Home Assistant, partages d'une box ou d'un NAS |
| [Alertes et schémas](docs/alerts.fr.md) | canaux, format des messages, règles d'alerte, rapports programmés ; les schémas dessinés pour vous |
| [Accès et sécurité](docs/access-and-security.fr.md) | comptes, double authentification, blocage, réseaux autorisés, le conteneur |
| [Configuration](docs/configuration.fr.md) | volumes, variables d'environnement, dépannage |
| [API et MCP](docs/api-mcp.fr.md) | l'API REST, le serveur MCP, les jetons et leurs niveaux |
| [Home Assistant par MQTT](docs/home-assistant.fr.md) | ce que reçoit Home Assistant, cartes et automatisations prêtes à coller |
| [Développer](docs/development.fr.md) | build, tests, versions |

La page **Aide** de l'appli (en bas du menu, ou menu du compte) explique chaque écran.

## Licence

MIT : voir [LICENSE](LICENSE). Pour signaler une faille de sécurité, voir [SECURITY.md](SECURITY.md).
