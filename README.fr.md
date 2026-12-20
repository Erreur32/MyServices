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
  Là où aucun d'eux ne couvre une machine, MyServices la lit lui-même : par SSH, par son agent Windows ou par l'API de l'appli.</sub>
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
  <img src="docs/screenshot-machines.png" alt="Page « Toutes les machines » de MyServices, avec le menu de gauche : chaque machine avec ses sources, son système, ses services, sa santé, CPU, mémoire, disque, GPU et uptime (noms de domaine et adresse publique floutés)" width="900"><br>
  <sub>Machines › Toutes les machines : toutes les machines du réseau d'un coup d'œil, quel que soit l'outil qui les lit (noms de domaine et adresse publique floutés).</sub>
</p>

<p align="center">
  <img src="docs/screenshot-history.png" alt="Page Accueil › Événements de MyServices : les événements sur 24 h (noms de domaine et adresse publique floutés)" width="900"><br>
  <sub>Accueil › Événements : ce qui est tombé, revenu, apparu ou disparu (noms de domaine et adresse publique floutés).</sub>
</p>

> ## Jeune, mais ça marche
>
> MyServices est un **jeune projet (`0.x`) qui fait déjà son travail** : il lit vos machines et vos services, montre leur état sur une seule
> page, garde un historique et lève des alertes. Il est maintenant ouvert à tous, et il **évolue encore vite** : les écrans, les réglages et
> les données enregistrées peuvent changer d'une version à l'autre.
>
> - **Ce qui est solide** : le cœur (collecte, santé, historique, alertes, comptes, API et MCP) et les connecteurs utilisés tous les jours sur
>   le réseau de l'auteur (environ 25, [en gras dans le tableau](#connecteurs)).
> - **Ce qui est moins testé** : les autres connecteurs ont été écrits d'après la documentation de chaque service et essayés seulement contre
>   des serveurs simulés ; ils peuvent donc ne pas correspondre à toutes les versions ou installations. C'est pareil pour l'agent Windows
>   (un seul PC pour l'instant). Le [tableau des connecteurs](#connecteurs) plus bas dit lesquels sont lesquels. Si l'un ne correspond pas à
>   votre vrai service, dites-le-nous.
> - **Il ne fait que lire** vos machines : l'essayer présente peu de risque. Gardez une copie de `config/` et `data/` avant chaque mise à
>   jour, et laissez-le sur votre réseau local (jamais exposé directement sur Internet).
> - **Les retours sont les bienvenus** : [questions et idées](https://github.com/Erreur32/MyServices/discussions), bugs et demandes de
>   connecteur (voir plus bas). Les pull requests ne sont pas encore traitées.
>
> Chaque version est étiquetée et publiée comme image Docker. Les numéros restent **sous la 2.0.0** tant que le projet n'est pas déclaré stable (`0.70.0`, `0.70.1`…).
> Détail : [CHANGELOG.md](CHANGELOG.md) (en anglais) · [RELEASE-NOTES.md](RELEASE-NOTES.md) (en anglais).

## Local uniquement, respect de la vie privée

**Toutes vos données restent sur votre machine.** Pas de cloud, pas d'abonnement, pas de compte chez nous, pas de télémétrie. MyServices n'envoie rien sur votre réseau à qui que ce soit.

Il ne sort que pour ce que vous voyez et choisissez : la recherche d'une nouvelle version (GitHub), les connecteurs que vous ajoutez pour un service en ligne, et les canaux de notification que vous activez (Telegram, Discord, e-mail). Les icônes des services sont lues directement sur vos services, jamais par un tiers. Les agents n'envoient qu'à votre propre MyServices, et leurs secrets restent sur chaque machine.

## En bref

MyServices rassemble les services de toutes les machines de votre réseau local et en montre l'état en direct, **sur une seule page**. Il
interroge l'API des outils que vous utilisez déjà (ou la machine elle-même, par SSH ou par son agent Windows), recoupe leurs réponses et vous
signale ce qui demande votre attention.

- **Lecture seule** : rien n'est écrit sur ce qu'il observe.
- **Un seul conteneur** : collecte, veille, santé, sauvegardes, comptes, API et page web.
- Un **assistant de démarrage** : une décision à la fois, qui recommande la façon la plus simple de lire chaque machine.
- **Machines** lues par SSH (Linux), par un agent PowerShell (Windows), par l'API d'une appli, ou simplement par ping.
- **Plus de 80 connecteurs** : Nginx Proxy Manager, AdGuard Home, Home Assistant, Proxmox, UniFi, MynetworK, Beszel, Ollama, Frigate… (lesquels sont éprouvés : voir [Connecteurs](#connecteurs)).
- **Cadres en direct avec historique** : joignabilité, santé, processeur et mémoire, services, sauvegardes, et le débit de votre accès Internet (Freebox et UniFi), sur 24 heures, 3 jours ou 7 jours.
- **Un historique** de chaque événement, avec ce qui l'a détecté et d'où vient l'information.
- **Contrôles de santé** par machine : disques et SMART, mémoire, charge et température, services en échec, Docker, erreurs du noyau, partages réseau, mises à jour en attente ; chaque problème dit en mots, avec ses propres seuils par machine (voir [Contrôles de santé](#controles-de-sante)).
- **Le réseau de chaque machine** (onglet Réseau de sa page) : son IP locale, les serveurs DNS qu'elle interroge vraiment (lus par `resolvectl`, sinon dans `resolv.conf`, avec une alerte quand une machine du LAN ne passe par aucun de vos AdGuard), sa passerelle et ses interfaces ; puis tous les noms DNS qui y mènent (Nginx Proxy Manager, Cloudflare, réécritures AdGuard, vhosts, nom de la machine, PTR), avec leur état. Un nom Cloudflare dit si l'adresse est cachée (proxied) ou visible (DNS seul), et un nom qui arrive à la box sans host NPM derrière est signalé. Les adresses Cloudflare ne sont jamais gardées : seulement une empreinte liée à votre installation, pour les rapprocher de vos machines.
- **Binaires système** (logiciels installés à la main : `curl | bash`, binaire téléchargé) : leur version face à la dernière version stable publiée sur GitHub, et si leur service tourne. Jamais mis à jour à votre place : la commande officielle est affichée, à lancer vous-même.
- **Des icônes de services** : chaque service affiche son logo ou le favicon de son propre site, lu directement sur le service, jamais par un tiers.
- **Schémas** générés pour vous (réseau, accès aux machines, sauvegardes, alertes, et d'autres en un clic).
- **Alertes et notifications** sur Discord, Telegram et webhook.
- Une **API REST** et un **serveur MCP** pour vos outils et assistants IA.
- **Home Assistant par MQTT** : après chaque passage, MyServices publie son état sur votre broker et Home Assistant crée tout seul les appareils et les capteurs (MQTT Discovery), en lecture seule.

## Ce qui est testé et fonctionne

Vérifié sur le vrai réseau de l'auteur (environ 20 machines et 200 services) :

- **Machines** : SSH sous Linux, agent Linux, agent Windows (un seul PC pour l'instant), ping et recherche réseau.
- **Services** : hôtes Nginx Proxy Manager, conteneurs Docker, services locaux, domaines et leurs icônes.
- **Suivi** : historique, disponibilité, contrôles de santé, règles d'alerte, et alertes sur Discord et Telegram.
- **Sauvegardes** : dossiers suivis par SSH, et leurs copies sur un partage Freebox.
- **Accès** : comptes, API REST et serveur MCP.
- **Home Assistant par MQTT** : appareils et capteurs créés dans le Home Assistant de l'auteur (broker Mosquitto).
- **Connecteurs** : ceux [en gras dans le tableau](#connecteurs).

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
2. Suivez l'**assistant de démarrage**, qui s'ouvre tout seul la première fois : cinq courtes étapes (bienvenue, cette machine, le réseau, la façon de lire chaque machine, et la suite). Chaque étape se passe et se refait depuis le menu du compte, « Revoir l'assistant de démarrage ».
3. Autorisez l'app sur vos machines Linux : sa clé SSH et la commande d'une ligne sont dans **Collecte › Agents et SSH › Connexions SSH**. Pour un PC Windows (ou une machine Linux sans SSH), installez l'agent depuis la page de la machine, onglet **Accès**.
4. La page **Aide** (menu du compte, en haut à droite) explique chaque page.

> **L'application écoute sur le port `8090`.** C'est un réglage, pas une valeur figée : si le 8090 est déjà pris sur votre machine, mettez **`MYSERVICES_PORT=8095`** (ou un autre port libre) dans un fichier `.env` à côté de `docker-compose.yaml` (exemple : [`deploy/env.example`](deploy/env.example), téléchargé par le second `curl` ci-dessus), puis lancez `docker compose up -d` et ouvrez `http://<IP>:8095/`. Le conteneur utilise le réseau de l'hôte : modifier un `ports:` ne servirait à rien.

Image : `ghcr.io/erreur32/myservices` (amd64 et arm64). `:latest` suit le dernier tag, `:0.70.0` une version précise, `:main` le dernier commit de la branche `main`.
Mise à jour : copiez d'abord `./config` et `./data`, lisez [MIGRATION.md](MIGRATION.md) pour la version visée (la plupart disent « Nothing to do »), puis `docker compose pull && docker compose up -d`. Réglages et données vivent dans ces deux volumes.

---

## Questions, idées, demandes de connecteur

- **Une question ou une idée** : [Discussions](https://github.com/Erreur32/MyServices/discussions).
- **Un bug** : ouvrir une issue avec le formulaire « Bug report » (le projet est en développement : vérifiez d'abord que vous avez la dernière image).
- **Un nouveau connecteur** (un service que MyServices devrait lire) : lire [Comment demander un connecteur](docs/CONNECTOR-REQUESTS.md)
  (en anglais), puis utiliser le formulaire d'issue « Connector request ».

Les pull requests ne sont pas encore traitées (voir l'avertissement en haut).

## En savoir plus

<details>
<summary><b>Ce que l'on voit : le menu</b></summary>

Un menu à gauche réunit toutes les pages, en six groupes ; les vues d'une page sont ses sous-pages, rangées dessous, chacune avec son adresse. Ce qui demande votre attention est le filtre « Alertes » de chaque liste (Sécurité : sa Vue d'ensemble). Une entrée apparaît dès que sa source est reliée.

| Groupe | Pages |
|---|---|
| **En bref** | **Accueil** : tableau de bord (ce qui demande votre attention), Événements (de 24 h à un an, en points, barres, courbe ou carte de chaleur), Disponibilité (une machine qui a redémarré pendant une coupure, d'après son heure de démarrage, donne un seul événement « Machine redémarrée » et des « redémarrages » en gris, comptés comme disponibles), Parc en chiffres (les compteurs de chaque sujet, qui ouvrent la page déjà filtrée) |
| **Infrastructure** | **Machines** (toutes les machines, chacune avec sa page et ses réglages ; appareils vus par vos outils mais pas suivis), **Réseau** (UniFi, box internet, scan, équipements et appareils, diagnostic), **DNS** (AdGuard Home : serveurs, détails), **Cloudflare** (vue d'ensemble, trafic, domaines côte à côte, sécurité, serveur et cache, DNS, chaque nom proxifié vérifié face à NPM, Apache ou nginx), **Virtualisation** |
| **Applications** | **Services** (hôtes NPM et services locaux, chacun avec sa page ; nouveaux services ; binaires système ; en déclarer un par « + Service »), **Vidéo et caméras** (vue d'ensemble, caméras, flux, enregistrements, Frigate), **Domotique** (vue d'ensemble, Netatmo, Tapo ; les caméras sont dans Vidéo et caméras), **IA et agents** (vue d'ensemble, modèles, agents et MCP, GPU), **Schémas** |
| **Protection** | **Sécurité** (vue d'ensemble, sites exposés, accès SSH, ports du réseau, certificats, Fail2ban, trafic web, Wazuh), **Sauvegardes** (par machine, jeux avec « Chercher les copies », ajouter des sauvegardes) |
| **Collecte** | **Connecteurs** (les miens, disponibles, détectés à relier, lus par agents et SSH), **Agents et SSH** (les agents, les connexions SSH et la clé SSH de l'app), **Découverte** (mode automatique, à faire, autres suggestions), **Tâches et horaires** |
| **Administration** | **Notifications** (canaux, règles d'alerte, mes notifications, exemples, derniers envois), **Comptes et accès**, **Intégrations** (API et MCP, Home Assistant par MQTT), **Application** (mises à jour, e-mail, export et import, requêtes, journal d'audit, journaux, informations) |

Profil, Aide et À propos sont dans le menu du compte, en haut à droite.

Chaque filtre est un interrupteur : un clic le coupe, un autre le rallume ; plusieurs peuvent être actifs ensemble.

</details>

<details>
<summary><b>Comment les machines sont lues</b></summary>

Une machine peut être suivie de trois façons, qui se combinent. La première source qui répond fait foi, les suivantes complètent ce qu'elle n'a pas lu (l'ordre se règle machine par machine).

1. **MyServices lui-même**, rien d'autre à installer :
   - **SSH** (Linux) : MyServices se connecte avec **sa propre clé** (montrée dans Collecte › Agents et SSH › Connexions SSH) et lit la santé, Docker, les services en écoute et les serveurs web. Vous l'autorisez sur chaque machine avec une commande. Un compte dédié non root, dans les groupes `docker` et `adm`, est le plus sûr.
   - **Agent** (Windows ou Linux) : un petit script en lecture seule (PowerShell en tâche planifiée, ou Python en minuteur systemd) envoie la santé de la machine, ses disques, ses ports, ses services, son matériel et ses conteneurs Docker. Rien à ouvrir côté PC.
2. **Services externes déjà installés sur le réseau** (connecteurs) : si vous faites déjà tourner Beszel, Proxmox, Uptime Kuma, MynetworK… MyServices lit leur API avec une clé en lecture seule. Rien n'est installé sur la machine.
3. **Ping et recherche réseau** : indiquent seulement si une machine est allumée et quelles applis y répondent. La première recherche sur le réseau local se lance toute seule, puis se répète à la fréquence choisie. En mode manuel, vous choisissez les machines à suivre ; en mode automatique, les plus utiles sont ajoutées pour vous.

> **Lequel choisir ? Une règle simple.**
> - **Un PC Windows ou une machine Linux** : l'agent. Il relit la machine toutes les 5 minutes par défaut et l'envoie lui-même, sans clé SSH sur la machine.
> - **SSH** : gardé pour ce que l'agent ne lit pas (sauvegardes, Proxmox ou ESXi, NPM, AdGuard), pour un Mac (pas d'agent macOS), ou si l'agent ne peut pas être installé. Collecte › Agents et SSH › Connexions SSH dit, machine par machine, si le SSH sert encore.
> - **Une box, une passerelle, une appli** (Freebox, UniFi, Home Assistant...) : le connecteur, pas d'agent.
>
> SSH, agent et connecteurs peuvent tourner ensemble sur une même machine. La santé vient de l'agent tant qu'il répond (le SSH prend le relais s'il se tait) ; un connecteur ajoute ce que lui seul connaît (machines virtuelles, clients réseau, GPU...), affiché en un badge par outil.

<details>
<summary><b>Agent ou services externes ? Ce que l'agent lit déjà</b></summary>

L'agent Windows est un seul petit script. Le tableau montre ce qu'il lit sur un PC et les outils externes qu'il faudrait pour obtenir la même chose. La colonne externe indique ce que ces outils couvrent en général pour cette liste, pas toutes leurs fonctions ; vérifiez leur documentation.

| Ce qui est lu | Agent MyServices (Windows) | Outils externes qui le remplaceraient |
|---|---|---|
| Charge CPU et mémoire | Oui | Beszel, windows_exporter (Prometheus), Netdata |
| Occupation des disques, par lecteur | Oui | Beszel, windows_exporter, Netdata |
| Santé des disques physiques | Oui | Beszel (SMART), windows_exporter |
| Durée de fonctionnement et dernier démarrage | Oui | Beszel, windows_exporter |
| Ports TCP en écoute et leur programme | Oui | Peu par défaut ; TCPView à la main |
| Services automatiques arrêtés en erreur | Oui | windows_exporter, agent Zabbix |
| Erreurs système graves (disque, NTFS, WHEA), 24 h | Oui | Graylog, Loki avec Alloy, Wazuh |
| Échecs de connexion (nombre, 24 h) | Oui (compte administrateur) | Wazuh, Graylog, transfert des journaux Windows |
| Mises à jour Windows en attente | Oui | WSUS, Intune, PDQ Deploy, Lansweeper |
| Redémarrage nécessaire | Oui | Gestionnaires de correctifs |
| Matériel : fabricant, modèle, BIOS, CPU, cœurs, RAM, GPU | Oui | GLPI avec FusionInventory, Lansweeper, Snipe-IT |
| Cartes réseau et adresse IPv4 | Oui (pas d'adresse MAC) | GLPI, Lansweeper ; MynetworK pour la MAC et le fabricant |
| Services en cours | Oui (jusqu'à 300) | windows_exporter, agent Zabbix |
| Conteneurs Docker du PC : nom, image, ports, état | Oui | Dockhand ou Portainer (API Docker exposée), Dozzle |
| Présence : allumé, en veille ou muet | Oui (l'agent se signale lui-même) | Uptime Kuma (ping ou port), MynetworK |
| Installation | Un script, une tâche planifiée, une seule connexion sortante vers MyServices | Un service par outil, son propre compte ou sa clé, un port à ouvrir sur le réseau |

Pour les machines Linux, l'agent Linux (Python 3.6+, systemd) donne les mêmes informations : choisir **Linux** à l'installation de l'agent (page de la machine, onglet **Accès**), puis coller la commande dans un terminal de la machine. Le SSH les donne aussi, sans rien installer, et reste nécessaire pour les sauvegardes, Proxmox ou ESXi, NPM et AdGuard.

</details>

<details>
<summary><b>Agent Windows : installation, sécurité, mises à jour</b></summary>

**Installation.** Ouvrez la page du PC (Machines › Toutes les machines, puis le PC), onglet **Accès**, puis « Installer l'agent Windows ». MyServices affiche une commande d'une ligne, avec le jeton, **une seule fois**. Collez-la dans un PowerShell **administrateur** sur le PC. L'installateur télécharge l'agent depuis MyServices, écrit ses réglages, crée la tâche planifiée *MyServices Agent* (exécutée en SYSTEM au démarrage, à l'ouverture de session et toutes les 5 minutes par défaut ; `-Minutes` change cela) et envoie un premier relevé. Seuls SYSTEM et les Administrateurs peuvent lire le dossier de l'agent (`C:\ProgramData\MyServices-Agent`), car le jeton s'y trouve. Pour le retirer : lancez l'installateur avec `-Uninstall`, puis révoquez le jeton dans ce même onglet **Accès**.

**Ce qu'il fait et ne fait pas.** L'agent lit seulement le PC et **envoie** son relevé à MyServices (rien n'est ouvert sur le PC). Il n'exécute aucune commande reçue du serveur, n'écoute sur aucun port et n'installe rien d'autre.

**Jeton et limites.**
- Un jeton par machine, montré une seule fois ; seule son empreinte SHA-256 est gardée. Un nouveau jeton pour la même machine révoque l'ancien. Le jeton n'ouvre qu'une route (envoyer son propre relevé) : il est refusé partout ailleurs, et les jetons d'API ou de MCP sont refusés sur cette route.
- Un relevé par minute et par agent (au-delà : réponse « déjà reçu », relevé ignoré). Après 10 jetons inconnus venus d'une adresse en 15 minutes, ses mauvais jetons sont refusés sans vérification jusqu'à la fin de la fenêtre ; un bon jeton passe toujours (les jetons révoqués ne comptent pas).
- Le nom du PC vu au premier relevé est retenu. Un relevé sous un autre nom (PC renommé, ou jeton copié sur un autre PC) est refusé tant que vous n'avez pas cliqué sur **Confirmer ce nom** sur la carte de l'agent ; l'événement est écrit au journal d'audit.
- Comme le reste de MyServices, la page et la route de l'agent ne répondent qu'aux réseaux autorisés par `MYSERVICES_ALLOW`. Une exception : l'adresse publique d'une machine qui a un agent actif joint les routes de l'agent (relevé et scripts d'installation), rien d'autre, jusqu'à la révocation de l'agent. Le HTTP simple convient sur un réseau local de confiance ; derrière un proxy inverse, donnez à l'agent l'adresse HTTPS.

**Mises à jour.** La carte de l'agent affiche sa version. **Mettre à jour maintenant** ou l'interrupteur **Automatique** par agent (coupé par défaut) fait récupérer le nouveau script à MyServices au prochain relevé ; l'agent contrôle le SHA-256 et la syntaxe avant de se remplacer. Le script n'est pas signé : MyServices est la seule source de confiance.

**Mises à jour.** Une machine où l'agent vient d'être installé refuse les scripts que ce serveur propose : un serveur piraté ne pourrait rien y installer. Ses mises à jour se font alors en lançant une nouvelle commande sur la machine (Réglages › Agents, « Nouvelle commande »). Cochez « Accepter les nouveaux scripts » en faisant la commande (`MSV_UPDATES=1`) pour laisser l'agent se mettre à jour seul. Les agents installés avant ce choix continuent de les accepter ; `MSV_UPDATES=0` les fait refuser. Les mises à jour sont aussi signées par l'auteur, dès qu'une version porte la clé publique : un agent refuse alors un script modifié sur le serveur.

**Commande d'installation.** Elle porte un code qui sert une seule fois, pendant 15 minutes, jamais le jeton de l'agent.

**Relevés chiffrés sans nom de domaine.** Avec un domaine et un certificat devant MyServices, donnez cette adresse https aux agents : rien d'autre à faire. Sans domaine, ouvrez le **port https des agents** en bas de la page Agents (ou `MYSERVICES_AGENT_PORT`) : MyServices fabrique son propre certificat, les commandes d'installation passent alors par ce port et portent son empreinte, et chaque machine n'accepte que ce serveur. Ce port ne répond qu'aux agents, à rien d'autre. Ouvrez-le dans le pare-feu du serveur ; un agent déjà installé en http change avec une « Nouvelle commande ». Le certificat est dans `config/agent-tls.pem` : sauvegardez-le avec `secret.key`, un nouveau couperait ces agents.

**Sauvegardes.** Cochez la case sauvegardes à la création de l'agent (`MSV_BACKUPS=1` dans la commande) : un script root posé par l'installation lit les dossiers suivis (noms, tailles, dates, jamais le contenu) et refuse tout dossier absent de la liste gardée sur la machine, `/etc/myservices-agent/backup-dirs`. `/home/backup`, `/var/backups`, `/backup` et `/backups` y sont ; `MSV_BACKUP_DIRS=/a,/b` en ajoute d'autres. Nouveaux dossiers, sauvegardes Proxmox et copies sont trouvés de la même façon, et le SSH reste le relais.

**Proxmox VE, adguardhome-sync, borgmatic.** Sur un hôte Proxmox, la case sudo (`MSV_SUDO=1`) pose aussi un script root qui lance `pvesh` en lecture seule. adguardhome-sync demande seulement l'accès à Docker. La case borgmatic (`MSV_BORGMATIC=1`) ajoute un minuteur root toutes les 6 h, car Borg ne peut pas tourner dans le bac à sable de l'agent ; choisissez ensuite « Par l'agent de la machine » dans le connecteur borgmatic.

**DNS local.** Cochez la case DNS à la création de l'agent (`MSV_DNS=1`) : un script root trouve AdGuard Home, Pi-hole, dnsmasq, Unbound et BIND sur la machine, natifs ou en Docker, et n'envoie que leurs enregistrements et règles. Un AdGuard déjà suivi n'a alors plus besoin du SSH ; pour les autres, ajoutez le connecteur **DNS local (par l'agent)**. Technitium est lu par son API.

**Hyperviseurs.** Avec la case sudo cochée, l'agent lit KVM, Incus et LXD. VirtualBox, Proxmox et ESXi restent lus par SSH ou par leur API.

**Nginx Proxy Manager.** Sur une machine qui a [npm-api.sh](https://github.com/Erreur32/nginx-proxy-manager-Bash-API), cochez la case NPM à la création de l'agent et donnez le chemin du script (`MSV_NPM=<chemin>`), ou laissez-le vide pour le faire poser (`MSV_NPM=install`, le compte NPM étant demandé dans le terminal et gardé sur la machine ; donnez l'adresse de NPM si ce n'est pas `127.0.0.1:81`, l'installation vérifie que NPM y répond) et choisissez le mode de connecteur **Par l'agent de la machine** : l'agent lit NPM avec le compte propriétaire du script (règles sudo exactes), MyServices n'a besoin ni du SSH ni d'un compte NPM, et seules les lignes des configurations avancées utiles aux contrôles quittent la machine.

**Garder npm-api.sh à jour** (script posé par l'agent, chemin laissé vide) :
- Rien à faire : quand une nouvelle version de MyServices embarque un npm-api.sh plus récent, l'agent le remplace à son relevé suivant (toutes les 15 min par défaut), du moment que l'agent lui-même est à jour (mise à jour automatique, ou « Mettre à jour maintenant »).
- Le script vient de votre serveur MyServices, pas d'Internet, et son empreinte est vérifiée deux fois (à la construction de l'image, puis par l'agent).
- L'ancien script reste à côté (`npm-api.sh.bak`) et revient tout seul si NPM ne répond plus. `npm-api.conf` (le compte NPM) n'est jamais touché : pas de mot de passe à redonner.
- Pour garder votre script tel quel, décochez « Mettre à jour npm-api.sh automatiquement » en faisant la commande de l'agent (`MSV_NPM_AUTO=0`) ; un bouton le met alors à jour une fois, quand vous le voulez.
- **Pour vérifier** : Collecte › Agents et SSH › Agents, sous l'état de mise à jour de l'agent. `npm-api.sh v3.7.2` : à jour ; `npm-api.sh v3.6.9 → v3.7.2` : pris au prochain relevé ; un bouton `npm-api.sh v3.7.2` : sa mise à jour automatique est coupée. Le survol de la ligne donne le détail.
- Une copie posée par vous (`MSV_NPM=<chemin>`) n'est jamais remplacée : la page Agents et un bandeau de l'accueil disent quand elle est en retard; la tenir à jour reste à vous. Une copie rangée dans un dossier que le compte de l'agent ne peut pas lire affiche `npm-api.sh ?`.

**macOS.** Pas d'agent pour macOS : un Mac est lu par SSH.

</details>

Les machines trouvées mais pas suivies, les clés SSH à autoriser et les agents pas encore installés sont listés dans **Collecte › Découverte** et comptés dans la cloche de l'en-tête.

</details>

<details>
<a id="controles-de-sante"></a>
<summary><b>Contrôles de santé</b></summary>

Chaque machine suivie reçoit un niveau (OK, à surveiller, critique) et, sur sa page, un cadre « À surveiller » qui dit pourquoi en mots simples, le plus grave d'abord. Lue par SSH toutes les 2 heures par défaut (Collecte › Tâches et horaires), ou par son agent toutes les 5 minutes.

| Contrôlé | Passe « à surveiller » ou « critique » quand |
|---|---|
| Disques | un disque dépasse son seuil (80 % et 90 % utilisés par défaut) ; un défaut SMART, un SSD à 80 % de sa vie (ou 50 % avec moins de 18 mois restants à ce rythme), des secteurs illisibles |
| Mémoire, charge, température | mémoire au-delà de 90 % / 97 % ; charge au-delà de 1,5 / 3 fois le nombre de cœurs ; un processeur qui reste chaud plus de dix minutes (un pic bref ne compte pas) |
| Services | unités et minuteries systemd en échec ; applis PM2 arrêtées ; conteneurs Docker arrêtés, en défaut ou qui redémarrent en boucle |
| Noyau | erreurs du journal du noyau (`journalctl -k`, erreurs seulement). Les lignes qui ne viennent que d'un partage Samba dont le serveur ne répond pas sont nommées « partage Samba injoignable », pas erreurs du noyau |
| Stockage | une grappe RAID dégradée, un pool ZFS en mauvais état, un partage réseau monté sur la machine qui ne répond pas |
| Système | beaucoup de connexions SSH refusées en 24 h, heure non synchronisée, mises à jour en attente, redémarrage requis, mises à jour automatiques qui ne passent plus |

**Réglages de chaque machine** (sa page › Réglages › Options) : seuils disque et mémoire, seuil de température du processeur, durée pendant laquelle une erreur du noyau reste « à surveiller » après son dernier message (6 h par défaut, de 1 à 12 h), messages noyau connus qui n'avertissent plus, et conteneurs autorisés à rester arrêtés. Sur le journal du noyau lui-même, chaque ligne peut être mise de côté jusqu'à un message plus récent, ou « toujours ignorée ».

</details>

<details>
<a id="connecteurs"></a>
<summary><b>Connecteurs (plus de 80)</b></summary>

Un connecteur laisse MyServices lire un outil par son API, **en lecture seule** : donnez-lui une clé ou un compte qui ne peut rien modifier. Collecte › Connecteurs › Mes connecteurs les liste, teste chacun (bouton **Tester**) et montre ce que la dernière collecte a lu. La sous-page **Détectés à relier** propose ceux qu'il a reconnus sur votre réseau, avec le formulaire déjà rempli ; **Déjà lus par SSH ou agent** liste les outils qu'une machine suivie donne déjà.

| Famille | Connecteurs |
|---|---|
| **Web et proxys** | **Nginx Proxy Manager**, **Web-Check**, Traefik, Caddy, Apache (mod_status) |
| **Applis** | **Home Assistant**, **Netatmo**, **Tapo**, **Nextcloud**, Jellyfin, **Tautulli**, Overseerr / Jellyseerr, Sonarr / Radarr / Prowlarr…, Bazarr, qBittorrent, Transmission, ntfy |
| **DNS** | **AdGuard Home**, **Cloudflare**, Pi-hole, Technitium DNS, DNS local par l'agent (AdGuard Home, Pi-hole, dnsmasq, Unbound, BIND) |
| **Supervision** | **Beszel**, **Uptime Kuma**, **Dozzle**, **Glances**, **LogviewR**, Prometheus, Healthchecks, Netdata, Pulse, **Speedtest Tracker**, Webmin, Umami, **Rybbit** |
| **Réseau** | **MynetworK** (UniFi et Freebox par lui), **UniFi Network** (direct), Tailscale / Headscale, OPNsense, NetAlertX, Box internet (UPnP IGD), FRITZ!Box, SFR Box, Livebox, Vodafone Station, Sagemcom F@st, Bbox, Swisscom Internet-Box, Compal Connect Box, Telekom Speedport, Technicolor Homeware, T-Mobile Home Internet, Hitron CODA, Verizon Fios, Arris SURFboard, Virgin Media Hub 5 / Ziggo SmartWifi, OpenWrt, MikroTik RouterOS, Asus (AsusWRT / Merlin), TP-Link Archer (ces quatre routeurs : pas encore testés sur un vrai routeur) |
| **Sécurité** | **Wazuh**, CrowdSec, BanviewR (Fail2ban : bannissements, statistiques sur 30 jours, pare-feu et ensembles ipset) |
| **Virtualisation et conteneurs** | **Dockhand**, Proxmox VE, Proxmox Datacenter Manager, VMware vCenter, VMware ESXi (sans vCenter), Portainer, Arcane, Unraid |
| **Stockage et sauvegardes** | Proxmox Backup Server, Veeam Backup & Replication, Veeam pour Microsoft 365, Backrest, borgmatic, UrBackup, TrueNAS, Synology DSM, dossier distant (FTP, FTPS, Samba) |
| **Énergie** | Onduleur (NUT) |
| **IA** | **Hermes Agent**, **GpuViewR**, **Ollama**, llama.cpp, **Open WebUI**, API compatible OpenAI (vLLM, LM Studio, LocalAI, KoboldCpp, LiteLLM) |
| **Vidéo et caméras** | **Frigate**, Shinobi, Reolink, ONVIF (la plupart des caméras IP), go2rtc, MediaMTX, Owncast |
| **Canaux** | Discord, Telegram, webhook |

> **En gras : utilisés tous les jours sur le réseau de l'auteur.** Les autres ont été écrits d'après la documentation de chaque service et
> **essayés seulement contre des serveurs simulés** : ils devraient marcher, mais la plupart n'ont pas encore rencontré une vraie installation
> (Proxmox et Veeam attendent un testeur). Synology DSM a été confirmé par un utilisateur sous DSM 7.1 (ses tâches Hyper Backup restent à
> confirmer). Si l'un ne correspond pas à votre vrai service, dites-le dans une issue.

Écrire un connecteur : [docs/CONNECTEURS.md](docs/CONNECTEURS.md). Idées d'autres connecteurs : [docs/IDEES-CONNECTEURS.md](docs/IDEES-CONNECTEURS.md).

</details>

<details>
<summary><b>Sauvegardes</b></summary>

Sauvegardes › Ajouter des sauvegardes montre les **sources** en tuiles (cliquez sur l'une : son assistant s'ouvre sous les tuiles) :

- **Dossiers sur mes machines** : trouvés par SSH aux endroits habituels (`/home/backup` est suivi automatiquement) ; vous cochez ceux à surveiller.
- **Veeam Backup & Replication** : API REST (port 9419) avec un compte en lecture seule (rôle *Veeam Backup Viewer*) ; vous choisissez les jobs à suivre.
- **Proxmox Backup Server** : groupes de sauvegarde (une VM, un conteneur ou un hôte par magasin) lus avec le jeton du connecteur existant (rôle *DatastoreAudit*).
- **Synology (Hyper Backup)** : les tâches Hyper Backup d'un NAS, lues avec le compte du connecteur Synology DSM existant (utilisateur en lecture seule) ; vous cochez les tâches à suivre, et chacune montre la date et le résultat de son dernier passage (un passage en échec, interrompu ou en retard déclenche une alerte ; une cible cloud ou distante compte comme copie hors machine). Routes écrites d'après l'API web de DSM, à confirmer sur un vrai NAS.
- **Home Assistant** : sa sauvegarde automatique, avec le jeton du connecteur existant. En option, avec le module communautaire **ha-mcp** installé dans Home Assistant (ce n'est *pas* le MCP natif de Home Assistant), collez son adresse dans le connecteur : MyServices lit alors aussi la liste réelle des sauvegardes (date, taille, chiffrée ou non, où chacune est copiée), les réparations, le contrôle de la configuration et les intégrations en erreur. Il ne lance que six lectures fixes et n'installe, ne supprime ni ne restaure rien ; activez aussi le mode lecture seule de ha-mcp.

- **Un dossier sur une box ou un NAS (FTP, FTPS, Samba)**, le plus simple, rien à préparer sur l'hôte : un compte saisi dans la page (mot de passe gardé chiffré) permet à MyServices de parcourir un dossier partagé et de le suivre, comme sauvegarde à part entière ou comme **copie de** une autre sauvegarde. Rien n'est écrit sur la box.
- **Un partage déjà monté sur la machine qui fait tourner MyServices** (Freebox, NAS) : le conteneur le lit en **lecture seule**, sans aucun compte stocké dans MyServices. Montez le partage sur l'hôte (par exemple `/mnt/nas`, avec `/etc/fstab` ou un automount systemd), puis ajoutez une ligne aux volumes de votre fichier compose :

  ```text
  # /etc/fstab de l'hôte : lecture seule, avec le compte dans un fichier lisible par root seul ; uid=10001 est l'utilisateur du conteneur
  //nas.local/backups  /mnt/nas  cifs  ro,credentials=/root/.smbcredentials,uid=10001,nofail,x-systemd.automount  0  0
  ```

  ```yaml
      volumes:
        - /mnt/nas:/mnt/nas:ro,rslave   # lecture seule ; rslave suit le montage / démontage d'un automount
  ```

  Recréez le conteneur (`docker compose up -d --force-recreate`), puis déclarez la box comme une machine avec `"mount": "/mnt/nas"` dans `backups-meta.json`. Le compte du partage n'a besoin que du droit de lecture. Préférez le montage quand le partage est déjà monté sur l'hôte ; préférez le compte quand il ne l'est pas.

Pour chaque sauvegarde suivie, vous fixez l'âge au-delà duquel une alerte part, et si une copie sur une autre machine est exigée. Les tâches cron et timers qui ressemblent à des sauvegardes sont listées à part.

</details>

<details>
<summary><b>Alertes et notifications</b></summary>

- **Canaux** : Discord, Telegram, webhook.
- **Mise en forme des messages, par canal** (Discord, Telegram) : détaillé (Discord : une carte colorée par événement), compact (une ligne par événement) ou texte brut ; choix des éléments affichés (machine, IP, détail, heure, lien vers l'événement dans MyServices, durée de la coupure sur les retours), des couleurs des cartes, d'une mention sur une panne critique (Discord) et des retours à la normale sans sonnerie (Telegram), avec un aperçu en direct. Le lien demande `public_url` dans la configuration. Les rapports programmés (Notifications) suivent le même format : une carte ou un bloc par machine, coloré selon sa santé, un champ par capteur.
- **Alertes envoyées** : liste triable de ce qui est parti, gardée 90 jours, avec « Tout effacer ».
- **Alertes** : des règles choisissent quels événements (machine hors ligne, santé critique, sauvegarde en retard, nouveau service…) partent sur quel canal, avec un délai pour ne pas répéter la même alerte. Des préréglages aident à démarrer.
- **Notifications** : des messages que vous composez : un **rapport** de machines et de capteurs choisis à heure fixe, ou des **événements en direct** filtrés par type, machine ou texte. Des exemples prêts à l'emploi s'ajoutent en un clic, et « Envoyer maintenant » envoie un vrai message.

Les pannes sont confirmées sur plusieurs passages avant qu'une alerte parte.

</details>

<details>
<summary><b>Schémas</b></summary>

Générés avec [Archify](https://github.com/tt-a1i/archify) après chaque collecte : la **carte du réseau**, l'**accès aux machines** (chaque machine sous SSH, agent, connecteur ou aucun accès), les **sauvegardes** et la **chaîne d'alertes**.

La page **Schémas** en propose aussi que vous créez en un clic, construits avec ce que MyServices sait déjà : **équipements et appareils du réseau** (passerelle, switchs, bornes Wi-Fi et ce qui est branché sur chacun, lus par MynetworK et UniFi), **services par machine**, **domaines et leur chemin** (sous chaque NPM et chaque Apache) et **machines virtuelles et conteneurs** (Proxmox).

</details>

<details>
<summary><b>Sécurité et accès</b></summary>

- **Lecture seule par construction** : les connecteurs ne font que lire (appels d'API ou commandes de lecture par SSH) : un POST sert seulement à se connecter ou à lancer une requête que certaines API imposent. Mots de passe et jetons sont stockés chiffrés (`enc:v1`) et jamais renvoyés à la page ; la clé SSH privée reste dans `config/ssh` (mode 600) et n'est jamais montrée.
- **Comptes** : comptes locaux (admin ou lecture seule), règles de mot de passe, liste des sessions, journal d'audit (filtrable, export CSV).
- **Mots de passe et codes faux** : 5 pour un compte depuis une adresse, 20 depuis une adresse, 100 pour un compte en 30 minutes, puis plus rien n'est accepté pendant 15 minutes. `docker compose exec myservices python3 -m msv.tools.manage unlock <nom>` débloque un compte aussitôt. Derrière un proxy inverse, déclarez-le dans `MYSERVICES_TRUSTED_PROXIES` pour que les visiteurs soient comptés à part ; `MYSERVICES_ALLOW` s'applique alors au visiteur comme au proxy.
- **Double authentification** (au choix, par compte, dans le Profil) : un code à 6 chiffres donné par une appli (Google Authenticator, Aegis, 2FAS, un gestionnaire de mots de passe) après le mot de passe, réglé avec un QR code ; dix codes de secours à usage unique ; un admin peut la couper pour un autre compte dont le téléphone est perdu, et `python3 -m msv.tools.manage otp-off <nom>` dans le conteneur le fait depuis le serveur. La clé est gardée chiffrée, chaque code ne sert qu'une fois. Les jetons d'API et de MCP ne changent pas.
- **Réseau** : la page ne répond par défaut qu'aux réseaux privés et à la boucle locale (`MYSERVICES_ALLOW` pour changer). Ne l'exposez pas sur Internet ; passez par un VPN ou un proxy avec authentification pour un accès à distance, et déclarez ce proxy (`MYSERVICES_TRUSTED_PROXIES`).
- **Le conteneur** : l'app tourne sous l'utilisateur `10001` (jamais root). Le conteneur démarre en root seulement le temps de donner `./config` et `./data` à ce compte, puis passe dessus sans plus aucune capacité noyau ; système de fichiers en lecture seule, `no-new-privileges`, pas de socket Docker (l'hôte est lu par SSH comme les autres).
- **Garde-fou avant commit et push** : `bash scripts/install-hooks.sh` refuse jetons, mots de passe, clés, `config.json`, `.env`, bases de données et images non relues.

</details>

<details>
<summary><b>Configuration</b></summary>

Presque tout se règle dans la page (Réglages). Fichiers et variables, pour mémoire :

| | |
|---|---|
| `./config` | `config.json`, `services-meta.json`, `secret.key`, `agent-tls.pem` (certificat du port https des agents, une fois ouvert), `ssh/` (clé de l'app, alias, `known_hosts`) |
| `./data` | la page produite, caches, état, `myservices.db` (comptes, historique, alertes) |
| `MYSERVICES_PORT` | port de la page (défaut `8090`) |
| `MYSERVICES_AGENT_PORT` | port https des agents, avec le certificat que MyServices fabrique lui-même, pour une installation sans nom de domaine (défaut : aucun ; 1024 à 65535). Une fois posé, il ne se change plus dans la page |
| `MYSERVICES_ALLOW` | réseaux autorisés à ouvrir la page (défaut : réseaux privés et boucle locale) |
| `MYSERVICES_TRUSTED_PROXIES` | adresse de votre proxy inverse telle que MyServices la voit : celle affichée pour votre propre session dans le Profil (plusieurs : séparées par des virgules ; par défaut : aucune). MyServices lit alors l'adresse du visiteur dans le `X-Forwarded-For` qu'il envoie, et les cookies de session ne partent qu'en HTTPS quand il dit que la page est en HTTPS (`X-Forwarded-Proto`). Une adresse IP ou un réseau, jamais un nom ; un réseau ne doit contenir que des proxys. Sans elle, tous les visiteurs derrière le proxy ont l'adresse du proxy et partagent sa limite de connexion |
| `MYSERVICES_HOST_USER` | compte SSH de l'alias `hote` (la machine hôte) |
| `MYSERVICES_COLLECT_AT` | horaire de la collecte, `minutes heures` (défaut `0,15,30,45 *`) ; idem avec `MYSERVICES_WATCH_AT`, `MYSERVICES_HEALTH_AT` et `MYSERVICES_BACKUPS_AT` |
| `MYSERVICES_COOKIE_SECURE` | `1` : les cookies de session ne partent qu'en HTTPS, toujours ; se connecter par une adresse `http://` ne marche alors plus. Inutile derrière un proxy déclaré (`MYSERVICES_TRUSTED_PROXIES`) ou quand MyServices sert lui-même du HTTPS : c'est alors automatique, et l'adresse simple du réseau local continue de marcher |
| `MYSERVICES_NETSCAN_EVERY` | heures entre deux recherches automatiques sur le réseau local (`6` par défaut, `0` la coupe) ; une fois posée, elle ne se change plus dans la page |
| `MYSERVICES_GITHUB_TOKEN` | jeton GitHub facultatif (à grain fin, « Public repositories (read-only) », aucun droit) pour les dernières versions des logiciels installés à la main ; sans lui, requêtes anonymes, peu nombreuses et gardées en cache. Mettre la valeur dans `.env` et décommenter sa ligne sous `environment:` dans le compose |
| `TZ` | fuseau horaire |

Le proxy inverse et les cookies en HTTPS seul se règlent aussi dans Réglages › Comptes et accès › Sessions et proxy, aussitôt et sans redémarrage, quand leur variable n'est pas dans le compose (`MYSERVICES_COOKIE_SECURE=0` y coupe le réglage des cookies si vous ne pouvez plus vous connecter). Les horaires se modifient aussi à chaud dans Collecte › Tâches et horaires, sauf ceux fixés par une variable. Un exemple complet : [`deploy/compose.example.yaml`](deploy/compose.example.yaml).

</details>

<details>
<summary><b>API et MCP</b></summary>

Une API REST (`/api/v1/…`, documentation OpenAPI à `/api/v1/docs`) et un **serveur MCP** (`/mcp`, jeton `msv_mcp_`) laissent vos outils et assistants IA lire les mêmes données. Créez des jetons dans Administration › Intégrations › API et MCP, avec la durée de validité de votre choix : **read** (par défaut), **runs** (lecture + demander une collecte ou une relecture des logiciels installés) ou **admin** (réglages compris ; une durée est obligatoire et votre mot de passe est demandé). Chaque outil MCP a son interrupteur.

Fail2ban en un appel : `GET /api/v1/fail2ban` et l'outil MCP `get_fail2ban` (le fail2ban de chaque machine, puis chaque source LogviewR ou BanviewR avec ses statistiques et le pare-feu lu par BanviewR ; `counted` dit quels chiffres comptent quand les deux lisent le même fail2ban).

Réglages des services et de la sécurité pour un assistant : l'outil MCP `services_config` (admin, coupé tant qu'on ne l'allume pas, comme les autres outils `*_config`) : nouveaux services à suivre ou ignorer, point « À vérifier » dit normal, domaines jamais soumis à « public ? », services masqués de « À surveiller », points de sécurité ignorés, choix sur les logiciels installés à la main. Un jeton d'API admin atteint les mêmes routes.

Compteurs de requêtes : l'outil MCP `get_requests` donne les appels de chaque connecteur, route par route, avec la moyenne par heure depuis le démarrage du serveur (ce que montre Application › Requêtes).

Les mises à jour de tout le réseau en un appel : `GET /api/v1/updates` et l'outil MCP `get_updates` (MyServices lui-même, paquets système et redémarrages requis, agents MyServices, images de conteneurs plus récentes, services lus par connecteur, logiciels installés à la main ; un résumé chiffré d'abord, `only=` choisit les sections). Les logiciels installés à la main, machine par machine : `GET /api/v1/tools` et l'outil MCP `list_installed_tools` (chaque agent avec le serveur auquel il se rapporte, et quand chaque machine a été relue) ; `refresh_installed_tools` (jeton **runs**) les relit aussitôt. Les agents MyServices : `GET /api/v1/agents/overview` et `list_agents` (état, silencieux d'abord, version, mise à jour bloquée ; rien de leur jeton). Docker par machine : `GET /api/v1/containers` et `list_containers` (arrêtés avec leur image, malades, qui redémarrent, les plus gourmands). La disponibilité : `GET /api/v1/availability` et `get_availability` (les pires d'abord, filtres `below=` et `kind=`, les cases par jour seulement sur demande). `list_events` filtre aussi par `machine` et `source`. `get_backups` liste aussi les dossiers de sauvegarde trouvés sur les machines et suivis par aucun jeu (`local_dirs`). Tous, sauf `refresh_installed_tools`, sont en lecture seule et ouverts à un jeton **read**.

Icônes des services pour un autre outil (LogviewR, BanviewR) : `GET /api/v1/favicons` donne chaque domaine (chaque alias NPM, pas seulement le premier) et chaque service `ip:port` avec son fichier d'icône et sa provenance (`site`, `npm`, `manual`), avec un `ETag` (envoyer `If-None-Match` pour recevoir un `304` quand rien n'a changé) ; l'image elle-même est `GET /api/v1/favicon/<fichier>` (le nom est l'empreinte de son contenu : elle se garde sans limite). Les deux sont ouverts à un jeton **read**. Les icônes sont lues seulement sur le service lui-même, ou par NPM avec le nom du domaine, jamais auprès d'un service d'icônes extérieur.

</details>

<details>
<summary><b>Home Assistant par MQTT : ce qu'il reçoit, cartes, automatisations</b></summary>

**L'allumer** : **Administration › Intégrations › Home Assistant (MQTT)**. Saisissez le broker (Mosquitto…), un compte et son mot de passe, cliquez sur « Tester la connexion », puis allumez l'interrupteur. Home Assistant crée tout seul les appareils (MQTT Discovery), sans YAML. Lecture seule : Home Assistant n'agit jamais sur MyServices.

**Ce que Home Assistant reçoit** (Paramètres › Appareils et services › MQTT) :
- Un appareil **MyServices** : dernier passage, collecte programmée, santé du réseau, services en ligne et tombés, machines suivies et en ligne, sauvegardes en retard, mises à jour disponibles, agents à mettre à jour, bannissements fail2ban sur 24 h, menaces actives et problèmes du pare-feu (groupe « Sécurité »), et une entité de mise à jour pour MyServices lui-même.
- Un appareil **par machine** (modèle « Machine suivie ») : en ligne, redémarrage requis, processeur, mémoire, disque le plus plein, température, conteneurs en marche, malades, arrêtés et qui redémarrent, paquets à mettre à jour, services en marche et tombés, services système en échec, échecs de connexion SSH sur 24 h, adresse IP, dernière lecture.
- Une entité **mise à jour** par logiciel installé à la main et par agent MyServices, sur l'appareil de sa machine. Sans bouton « Installer ».
- Les identifiants viennent du nom de la machine et de celui du capteur : `binary_sensor.jarvis_en_ligne`, `sensor.jarvis_processeur`, `sensor.myservices_services_tombes`, `update.dev_uv`…
- Les listes sont en attributs : `containers_stopped_names`, `systemd_units`.

**Cartes** : il faut deux cartes de HACS, **Device Card** (homeassistant-extras, qui fournit `custom:integration-card`) et **auto-entities**. Dans un tableau de bord : crayon › « + Ajouter une carte » › « Manuel », collez un bloc, enregistrez.

```yaml
# Toutes les machines, chacune comme sa page d'appareil (une nouvelle machine apparaît toute seule)
type: custom:integration-card
integration: mqtt
title: Machines
include_devices: "{{ integration_entities('mqtt') | map('device_id') | reject('none') | unique | select('is_device_attr', 'model', 'Machine suivie') | list }}"
sort_devices:
  type: name
columns: 3
features:
  - compact
  - hide_device_model
inverse_percent:
  - sensor.*_disque_le_plus_plein
  - sensor.*_memoire
  - sensor.*_processeur
```

```yaml
# Le résumé MyServices
type: custom:auto-entities
card:
  type: entities
  title: MyServices
filter:
  include:
    - device: MyServices
sort:
  method: name
```

```yaml
# Toutes les mises à jour en attente, toutes machines
type: custom:auto-entities
card:
  type: entities
  title: Mises à jour en attente
filter:
  include:
    - domain: update
      device_manufacturer: MyServices
      state: "on"
sort:
  method: name
show_empty: false
```

`inverse_percent` fait passer les barres au rouge quand la valeur est haute (un disque plein n'est pas vert).

**Automatisations** : quatre à coller dans **Paramètres › Automatisations › Créer › Modifier en YAML** (une à la fois, sans le `-` du début), ou dans `automations.yaml`. Remplacez le nom de la machine par le vôtre, et `notify.notify` par votre téléphone (`notify.mobile_app_…`).

```yaml
# Une machine reste hors ligne 5 minutes
- alias: "MyServices : Jarvis hors ligne"
  triggers:
    - trigger: state
      entity_id: binary_sensor.jarvis_en_ligne
      to: "off"
      for: "00:05:00"
  actions:
    - action: notify.notify
      data:
        message: "Jarvis est hors ligne depuis 5 minutes"

# Un conteneur redémarre en boucle depuis 10 minutes
- alias: "MyServices : conteneur qui redémarre sur Jarvis"
  triggers:
    - trigger: numeric_state
      entity_id: sensor.jarvis_conteneurs_qui_redemarrent
      above: 0
      for: "00:10:00"
  actions:
    - action: notify.notify
      data:
        message: "{{ states('sensor.jarvis_conteneurs_qui_redemarrent') }} conteneur(s) qui redémarrent sur Jarvis"

# Plus de 50 échecs de connexion SSH sur 24 h
- alias: "MyServices : tentatives SSH sur Tower"
  triggers:
    - trigger: numeric_state
      entity_id: sensor.tower_echecs_de_connexion_ssh_24_h
      above: 50
  actions:
    - action: notify.notify
      data:
        message: "{{ trigger.to_state.state }} échecs de connexion SSH sur Tower en 24 h"

# Un service tombé de plus (pas à chaque passage tant que le nombre ne bouge pas)
- alias: "MyServices : un service tombé de plus"
  triggers:
    - trigger: state
      entity_id: sensor.myservices_services_tombes
  conditions:
    - condition: template
      value_template: "{{ trigger.to_state.state | int(0) > trigger.from_state.state | int(0) }}"
  actions:
    - action: notify.notify
      data:
        message: "Services tombés : {{ trigger.from_state.state }} → {{ trigger.to_state.state }}"
```

Les noms des conteneurs arrêtés et des services système en échec sont dans les attributs des capteurs (`containers_stopped_names`, `systemd_units`), à mettre dans un message. Tout est en lecture seule : Home Assistant n'agit jamais sur MyServices.

</details>

<details>
<summary><b>Dépannage</b></summary>

- **La page ne s'ouvre pas** : vérifiez le port (`MYSERVICES_PORT`, 8090 par défaut) et que votre réseau est autorisé (`MYSERVICES_ALLOW` : réseaux privés par défaut). `docker compose logs myservices` dit pourquoi il s'est arrêté.
- **Impossible de créer le compte admin** : le premier compte doit être créé dans les 30 minutes après le démarrage. `docker compose restart myservices`, puis rouvrez la page.
- **Une machine est « SSH refusé »** : la clé de l'app n'y est pas autorisée, ou le port est faux. Collecte › Agents et SSH › Connexions SSH donne la commande à coller sur la machine.
- **Un agent reste muet** : sa carte (Collecte › Agents et SSH › Agents) dit quand il a parlé pour la dernière fois. Un PC renommé doit être confirmé une fois (« Confirmer ce nom ») ; un jeton révoqué demande une nouvelle commande d'installation.
- **Un connecteur échoue** : Collecte › Connecteurs › Mes connecteurs, bouton **Tester** : le message dit quoi faire (clé refusée, adresse fausse, version non testée).
- **Un bug** : ouvrez une issue avec le formulaire « Bug report », avec votre version (À propos, dans le menu du compte) et ce que la page a affiché.

</details>

<details>
<summary><b>Développer</b></summary>

```bash
docker build -t myservices:dev .
docker run --rm --entrypoint python -v $PWD:/src:ro -w /src myservices:dev -m unittest discover -s tests
cd front && npm ci && npm test && npm run dev      # :5180
```

Versions : `python3 scripts/release.py` vérifie que la version, les deux README, le journal des changements et les notes de version sont d'accord ; `release.py patch|minor|X.Y.Z` en applique une nouvelle partout (il ne commit, ne tague et ne pousse rien).

</details>

> La documentation complète (installation détaillée, chaque connecteur, API et MCP) sera écrite à mesure que le projet mûrit ; la page **Aide** (menu du compte, en haut à droite) couvre aujourd'hui les premiers pas.

## Licence

MIT : voir [LICENSE](LICENSE). Pour signaler une faille de sécurité, voir [SECURITY.md](SECURITY.md).
