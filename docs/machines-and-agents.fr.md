<p><a href="machines-and-agents.md">English</a> · <b>Français</b> · <a href="../README.fr.md">Retour au README</a></p>

# Machines et agents

Une machine peut être suivie de trois façons, qui se combinent. La première source qui répond fait foi, les suivantes complètent ce qu'elle n'a pas lu (l'ordre se règle machine par machine).

1. **MyServices lui-même**, rien d'autre à installer :
   - **SSH** (Linux) : MyServices se connecte avec **sa propre clé** (montrée dans Sources de données › Agents et SSH › Connexions SSH) et lit la santé, Docker, les services en écoute et les serveurs web. Vous l'autorisez sur chaque machine avec une commande. Un compte dédié non root, dans les groupes `docker` et `adm`, est le plus sûr.
   - **Agent** (Windows ou Linux) : un petit script en lecture seule (PowerShell en tâche planifiée, ou Python en minuteur systemd) envoie la santé de la machine, ses disques, ses ports, ses services, son matériel et ses conteneurs Docker. Rien à ouvrir côté PC.
2. **Services externes déjà installés sur le réseau** (connecteurs) : si vous faites déjà tourner Beszel, Proxmox, Uptime Kuma, MynetworK… MyServices lit leur API avec une clé en lecture seule. Rien n'est installé sur la machine.
3. **Ping et recherche réseau** : indiquent seulement si une machine est allumée et quelles applis y répondent. La première recherche sur le réseau local se lance toute seule, puis se répète à la fréquence choisie. En mode manuel, vous choisissez les machines à suivre ; en mode automatique, les plus utiles sont ajoutées pour vous.

> **Lequel choisir ? Une règle simple.**
> - **Un PC Windows ou une machine Linux** : l'agent. Il relit la machine toutes les 5 minutes par défaut et l'envoie lui-même, sans clé SSH sur la machine.
> - **SSH** : pour un Mac (pas d'agent macOS), un ESXi sans API, ou si l'agent ne peut pas être installé. Un accès déjà en place continue de marcher. Sources de données › Agents et SSH › Connexions SSH dit, machine par machine, si le SSH sert encore.
> - **Une box, une passerelle, une appli** (Freebox, UniFi, Home Assistant...) : le connecteur, pas d'agent.
>
> SSH, agent et connecteurs peuvent tourner ensemble sur une même machine. La santé vient de l'agent tant qu'il répond (le SSH prend le relais s'il se tait) ; un connecteur ajoute ce que lui seul connaît (machines virtuelles, clients réseau, GPU...), affiché en un badge par outil.

## Agent ou services externes ? Ce que l'agent lit déjà

L'agent Windows est un seul petit script. Le tableau montre ce qu'il lit sur un PC et les outils externes qu'il faudrait pour obtenir la même chose. La colonne externe indique ce que ces outils couvrent en général pour cette liste, pas toutes leurs fonctions ; vérifiez leur documentation.

| Ce qui est lu | Agent MyServices (Windows) | Outils externes qui le remplaceraient |
|---|---|---|
| Charge CPU et mémoire | Oui | Beszel, windows_exporter (Prometheus), Netdata |
| Occupation des disques, par lecteur | Oui | Beszel, windows_exporter, Netdata |
| Santé des disques physiques ; usure, erreurs de lecture, température et heures avec la case « disques » (`MSV_SMART`) | Oui | Beszel (SMART), windows_exporter |
| Durée de fonctionnement et dernier démarrage | Oui | Beszel, windows_exporter |
| Ports TCP en écoute et leur programme | Oui | Peu par défaut ; TCPView à la main |
| Services automatiques arrêtés en erreur | Oui | windows_exporter, agent Zabbix |
| Erreurs système graves (disque, NTFS, WHEA), arrêts brutaux et écrans bleus, 24 h | Oui | Graylog, Loki avec Alloy, Wazuh |
| Tâches planifiées dont le dernier passage a échoué (hors Microsoft) | Oui | agent Zabbix, PRTG |
| Dossiers de sauvegarde : noms, tailles, dates, avec la case « sauvegardes » (`MSV_BACKUP_DIRS`) | Oui | Veeam ONE, Backup Radar |
| Échecs de connexion (nombre, 24 h) | Oui (compte administrateur) | Wazuh, Graylog, transfert des journaux Windows |
| Mises à jour Windows en attente | Oui | WSUS, Intune, PDQ Deploy, Lansweeper |
| Redémarrage nécessaire | Oui | Gestionnaires de correctifs |
| Matériel : fabricant, modèle, BIOS, CPU, cœurs, RAM, GPU | Oui | GLPI avec FusionInventory, Lansweeper, Snipe-IT |
| Cartes réseau et adresse IPv4 | Oui (pas d'adresse MAC) | GLPI, Lansweeper ; MynetworK pour la MAC et le fabricant |
| Services en cours | Oui (jusqu'à 300) | windows_exporter, agent Zabbix |
| Conteneurs Docker du PC : nom, image, ports, état, alerte quand l'un s'arrête ou est en mauvaise santé | Oui | Dockhand ou Portainer (API Docker exposée), Dozzle |
| Présence : allumé, en veille ou muet | Oui (l'agent se signale lui-même) | Uptime Kuma (ping ou port), MynetworK |
| Installation | Un script, une tâche planifiée, une seule connexion sortante vers MyServices | Un service par outil, son propre compte ou sa clé, un port à ouvrir sur le réseau |

Pour les machines Linux, l'agent Linux (Python 3.6+, systemd) donne les mêmes informations : choisir **Linux** à l'installation de l'agent (page de la machine, onglet **Accès**), puis coller la commande dans un terminal de la machine. Le SSH les donne aussi, sans rien installer, là où l'agent est impossible.

**L'agent lit la machine, les connecteurs lisent les applications.** AdGuard Home, Nginx Proxy Manager, Proxmox VE… ont chacun un connecteur visible, que l'on peut couper, lu par leur API ou par l'agent. L'agent (v25 et suivantes) laisse de côté les applications qu'aucun connecteur ne demande.


## Agent Windows : installation, sécurité, mises à jour

**Installation.** Ouvrez la page du PC (Machines › Toutes les machines, puis le PC), onglet **Accès**, puis « Installer l'agent Windows ». MyServices affiche une commande d'une ligne, avec le jeton, **une seule fois**. Collez-la dans un PowerShell **administrateur** sur le PC. L'installateur télécharge l'agent depuis MyServices, écrit ses réglages, crée la tâche planifiée *MyServices Agent* (exécutée en SYSTEM au démarrage, à l'ouverture de session et toutes les 5 minutes par défaut ; `-Minutes` change cela) et envoie un premier relevé. Seuls SYSTEM et les Administrateurs peuvent lire le dossier de l'agent (`C:\ProgramData\MyServices-Agent`), car le jeton s'y trouve. Pour le retirer : lancez l'installateur avec `-Uninstall`, puis révoquez le jeton dans ce même onglet **Accès**.

**Ce qu'il fait et ne fait pas.** L'agent lit seulement le PC et **envoie** son relevé à MyServices (rien n'est ouvert sur le PC). Il n'exécute aucune commande reçue du serveur, n'écoute sur aucun port et n'installe rien d'autre.

**Jeton et limites.**
- Un jeton par machine, montré une seule fois ; seule son empreinte SHA-256 est gardée. Un nouveau jeton pour la même machine révoque l'ancien. Le jeton n'ouvre qu'une route (envoyer son propre relevé) : il est refusé partout ailleurs, et les jetons d'API ou de MCP sont refusés sur cette route.
- Un relevé par minute et par agent (au-delà : réponse « déjà reçu », relevé ignoré). Après 10 jetons inconnus venus d'une adresse en 15 minutes, ses mauvais jetons sont refusés sans vérification jusqu'à la fin de la fenêtre ; un bon jeton passe toujours (les jetons révoqués ne comptent pas).
- Le nom du PC vu au premier relevé est retenu. Un relevé sous un autre nom (PC renommé, ou jeton copié sur un autre PC) est refusé tant que vous n'avez pas cliqué sur **Confirmer ce nom** sur la carte de l'agent ; l'événement est écrit au journal d'audit.
- Comme le reste de MyServices, la page et la route de l'agent ne répondent qu'aux réseaux autorisés par `MYSERVICES_ALLOW`. Une exception : l'adresse publique d'une machine qui a un agent actif joint les routes de l'agent (relevé et scripts d'installation), rien d'autre, jusqu'à la révocation de l'agent. Le HTTP simple convient sur un réseau local de confiance ; derrière un proxy inverse, donnez à l'agent l'adresse HTTPS.

**Mises à jour.** La carte de l'agent affiche sa version. **Mettre à jour maintenant** ou l'interrupteur **Automatique** par agent (coupé par défaut) fait récupérer le nouveau script à MyServices au prochain relevé. Avant de se remplacer, l'agent contrôle le SHA-256, la signature de l'auteur (la clé publique est dans le script avec lequel il a été installé) et que la version est plus récente : un script modifié sur le serveur, même piraté, est refusé.

**Qui accepte les mises à jour.** « Mises à jour automatiques » est cochée par défaut dans la page (`MSV_UPDATES=1`) : l'agent prend les nouveaux scripts, signés par l'auteur, et refuse un script non signé. Décochée, ou dans une commande écrite à la main sans elle, un agent nouvellement installé les refuse. Sinon, ses mises à jour se font en lançant une nouvelle commande sur la machine (Sources de données › Agents et SSH › Agents, « Régénérer le jeton », flèches en rond). Les agents installés avant ce choix continuent de les accepter ; `MSV_UPDATES=0` les fait refuser.

**Cases de Windows.** « Disques » (`$env:MSV_SMART = '1'`, cochée par défaut pour un nouvel agent) ajoute les compteurs de fiabilité de chaque disque physique. « Sauvegardes » (`$env:MSV_BACKUP_DIRS = 'D:\Backups,E:\Save'`) liste ces dossiers toutes les 6 h (noms, tailles, dates, jamais le contenu) ; la page Sauvegardes les propose ensuite et applique elle-même le motif et la profondeur de chaque emplacement suivi : MyServices ne peut jamais demander un autre dossier au PC. `$env:MSV_BACKUPS = '0'` l'arrête. Relancer l'installateur sans elles garde les choix déjà faits.

**Commande d'installation.** Elle porte un code qui sert une seule fois, pendant 15 minutes, jamais le jeton de l'agent.

**Relevés chiffrés sans nom de domaine.** Avec un domaine et un certificat devant MyServices, donnez cette adresse https aux agents : rien d'autre à faire. Sans domaine, ouvrez le **port https des agents** en bas de la page Agents (ou `MYSERVICES_AGENT_PORT`) : MyServices fabrique son propre certificat, les commandes d'installation passent alors par ce port et portent son empreinte, et chaque machine n'accepte que ce serveur. Ce port ne répond qu'aux agents, à rien d'autre. Ouvrez-le dans le pare-feu du serveur ; un agent déjà installé en http change avec « Régénérer le jeton ». Le certificat est dans `config/agent-tls.pem` : sauvegardez-le avec `secret.key`, un nouveau couperait ces agents.

**Sauvegardes.** Cochez la case sauvegardes à la création de l'agent (`MSV_BACKUPS=1` dans la commande) : un script root posé par l'installation lit les dossiers suivis (noms, tailles, dates, jamais le contenu) et refuse tout dossier absent de la liste gardée sur la machine, `/etc/myservices-agent/backup-dirs`. `/home/backup`, `/var/backups`, `/backup` et `/backups` y sont ; `MSV_BACKUP_DIRS=/a,/b` en ajoute d'autres. Nouveaux dossiers, sauvegardes Proxmox et copies sont trouvés de la même façon, et le SSH reste le relais.

**Proxmox VE, adguardhome-sync, borgmatic.** Sur un hôte Proxmox, `MSV_SUDO=1` (toujours dans la commande) pose aussi un script root qui lance `pvesh` en lecture seule. adguardhome-sync demande seulement l'accès à Docker. `MSV_BORGMATIC=1`, ajouté à la main dans la commande, ajoute un minuteur root toutes les 6 h, car Borg ne peut pas tourner dans le bac à sable de l'agent ; choisissez ensuite « Par l'agent de la machine » dans le connecteur borgmatic.

**DNS local.** Qui lit quoi :

| Votre DNS | Lu par | Ce qu'il faut |
|---|---|---|
| AdGuard Home | son connecteur (API) | le compte de son interface |
| Technitium | son connecteur (API) | un jeton |
| Pi-hole, dnsmasq, Unbound, BIND, CoreDNS | l'agent de la machine, par le connecteur **DNS local (par l'agent)** | la commande que donne le connecteur (`MSV_ADD=dns`) |

Sur la machine, un script root trouve le DNS, natif ou en Docker, et n'envoie que ses enregistrements et ses règles. Il ne tourne que si un connecteur le demande. AdGuard Home peut aussi être lu par l'agent, ou par SSH, si vous ne voulez pas donner son compte. Le connecteur **Pi-hole** (version 6) donne ses statistiques, pas ses enregistrements.

**Hyperviseurs.** L'agent lit KVM, Incus et LXD. Proxmox et ESXi se lisent mieux par leur connecteur (API, accès en lecture seule) ; l'agent ne lit un hôte Proxmox que tant que cette API ne répond pas. VirtualBox est lu par SSH.

**Nginx Proxy Manager.** Il se lit par son connecteur, avec son API : directement quand MyServices joint le port d'administration (81), sinon par SSH. Il faut un compte NPM réservé à MyServices, en « View Only », sans double authentification. Le trafic web est une autre lecture : il vient des journaux, par le droit Docker de l'agent.

**NPM déjà lu par un agent.** La lecture continue, mais l'agent ne le lira plus dans une prochaine version : ouvrez son connecteur et choisissez « Passer à l'API » (les listes sont les mêmes). Le tableau de bord donne ensuite la commande qui retire le droit (`MSV_DROP=npm`).

**Garder npm-api.sh à jour** (script posé par l'agent, chemin laissé vide) :
- Rien à faire : quand une nouvelle version de MyServices embarque un npm-api.sh plus récent, l'agent le remplace à son relevé suivant (toutes les 5 min par défaut), du moment que l'agent lui-même est à jour (mise à jour automatique, ou « Mettre à jour maintenant »).
- Le script vient de votre serveur MyServices, pas d'Internet, et son empreinte est vérifiée deux fois (à la construction de l'image, puis par l'agent).
- L'ancien script reste à côté (`npm-api.sh.bak`) et revient tout seul si NPM ne répond plus. `npm-api.conf` (le compte NPM) n'est jamais touché : pas de mot de passe à redonner.
- Pour garder votre script tel quel, décochez « Mettre à jour npm-api.sh automatiquement » dans le connecteur et recollez sa commande (`MSV_NPM_AUTO=0`) ; un bouton le met alors à jour une fois, quand vous le voulez.
- **Pour vérifier** : les réglages du connecteur NPM. `npm-api.sh v3.7.2` : à jour ; `npm-api.sh v3.6.9 → v3.7.2` : pris au prochain relevé ; un bouton `npm-api.sh v3.7.2` : sa mise à jour automatique est coupée. Le survol de la ligne donne le détail.
- Une copie posée par vous (`MSV_NPM=<chemin>`) n'est jamais remplacée : le connecteur et un bandeau de l'accueil disent quand elle est en retard; la tenir à jour reste à vous. Une copie rangée dans un dossier que le compte de l'agent ne peut pas lire affiche `npm-api.sh ?`.

**macOS.** Pas d'agent pour macOS : un Mac est lu par SSH.

## Options de la commande de l'agent

Cochées dans la page en faisant la commande (Sources de données › Agents et SSH › Agents), ou posées à la main devant la commande. Agent Linux sauf mention contraire.

| Option | Ce qu'elle fait |
|---|---|
| `MSV_MINUTES` | minutes entre deux relevés (5 par défaut ; Windows : `-Minutes`) |
| `MSV_UPDATES=1` | accepter les nouveaux scripts proposés par le serveur (signés par l'auteur) |
| `MSV_AUTO=1` | coché par défaut : active sudo, santé des disques et sauvegardes seulement si la machine les a (aucun droit root donné pour rien) ; un DNS local s'ajoute par la commande que donne son connecteur ; Docker reste à cocher à la main |
| `MSV_DOCKER=1` | ajouter le compte de l'agent au groupe `docker`, pour lire les conteneurs |
| `MSV_SMART=1` | santé des disques par `smartctl` (règle sudo exacte par disque) ; `MSV_ADD=smart` l'ajoute à un agent déjà installé |
| `MSV_ADD=dns` ou `backups` | ajoute une lecture à un agent déjà installé, jeton et options gardés (`backups` avec `MSV_BACKUP_DIRS=/a,/b` : dossiers ajoutés à ceux qu'il peut lire) |
| `MSV_DROP=dns,npm,pve,fail2ban` | retire ces droits à un agent déjà installé, le reste est gardé |
| `MSV_SUDO=1` | toujours dans la commande de la page : lectures root en lecture seule, chaque règle seulement si l'outil est là : ports (`ss`), needrestart, fail2ban, Proxmox (`pvesh`), KVM, Incus, LXD |
| `MSV_BACKUPS=1`, `MSV_BACKUP_DIRS` | dossiers de sauvegarde, d'après la liste gardée sur la machine |
| `MSV_BORGMATIC=1` | borgmatic, par un minuteur root toutes les 6 h (à la main seulement, plus de case dans la page) |
| `MSV_DNS=1` | serveurs DNS locaux (AdGuard Home, Pi-hole, dnsmasq, Unbound, BIND, CoreDNS) |
| `MSV_NPM`, `MSV_NPM_AUTO=0` | l'ancienne façon de lire Nginx Proxy Manager, bientôt retirée : passer par son connecteur |
| `MSV_UNINSTALL=1` | retirer l'agent (Windows : `-Uninstall`) |


Les machines trouvées mais pas suivies, les clés SSH à autoriser et les agents pas encore installés sont listés dans **Sources de données › Découverte** et comptés dans la cloche de l'en-tête.

## Le réseau de chaque machine

L'onglet **Réseau** de la page d'une machine montre son IP locale, les serveurs DNS qu'elle interroge vraiment (lus par `resolvectl`, sinon dans `resolv.conf`, avec une alerte quand une machine du LAN ne passe par aucun de vos AdGuard), sa passerelle et ses interfaces ; puis tous les noms DNS qui y mènent (Nginx Proxy Manager, Cloudflare, réécritures AdGuard, vhosts, nom de la machine, PTR), avec leur état. Un nom Cloudflare dit si l'adresse est cachée (proxied) ou visible (DNS seul), et un nom qui arrive à la box sans host NPM derrière est signalé. Les adresses Cloudflare ne sont jamais gardées : seulement une empreinte liée à votre installation, pour les rapprocher de vos machines.

## Binaires système

Les logiciels installés à la main (`curl | bash`, binaire téléchargé) sont listés avec leur version face à la dernière version stable publiée sur GitHub, et si leur service tourne. Ils ne sont jamais mis à jour à votre place : la commande officielle est affichée, à lancer vous-même. Un jeton GitHub (`MYSERVICES_GITHUB_TOKEN`, voir [Configuration](configuration.fr.md)) est facultatif.
