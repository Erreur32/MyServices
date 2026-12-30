<p><a href="health-checks.md">English</a> · <b>Français</b> · <a href="../README.fr.md">Retour au README</a></p>

# Contrôles de santé

Chaque machine suivie reçoit un niveau (OK, à surveiller, critique) et, sur sa page, un cadre « À surveiller » qui dit pourquoi en mots simples, le plus grave d'abord. Lue par SSH toutes les 2 heures par défaut (Sources de données › Tâches et horaires), ou par son agent toutes les 5 minutes.

| Contrôlé | Passe « à surveiller » ou « critique » quand |
|---|---|
| Disques | un disque dépasse son seuil (80 % et 90 % utilisés par défaut) ; un défaut SMART, un SSD à 80 % de sa vie (critique à 95 %) (ou 50 % avec moins de 18 mois restants à ce rythme), des secteurs illisibles |
| Mémoire, charge, température | mémoire au-delà de 90 % / 97 % ; charge au-delà de 1,5 / 3 fois le nombre de cœurs ; un processeur qui reste chaud plus de dix minutes (un pic bref ne compte pas) ; sous Windows, un processeur occupé au-delà de 90 % plus de dix minutes |
| Services | unités et minuteries systemd en échec ; applis PM2 arrêtées ; conteneurs Docker arrêtés, en défaut ou qui redémarrent en boucle |
| Noyau | erreurs du journal du noyau (`journalctl -k`, erreurs seulement). Les lignes qui ne viennent que d'un partage Samba dont le serveur ne répond pas sont nommées « partage Samba injoignable », pas erreurs du noyau |
| Stockage | une grappe RAID dégradée, un pool ZFS en mauvais état, un partage réseau monté sur la machine qui ne répond pas |
| Système | beaucoup de connexions SSH refusées en 24 h, heure non synchronisée, mises à jour en attente, redémarrage requis, mises à jour automatiques qui ne passent plus |

**Réglages de chaque machine** (sa page › Réglages › Options) : seuils disque et mémoire, seuil de température du processeur, durée pendant laquelle une erreur du noyau reste « à surveiller » après son dernier message (6 h par défaut, de 1 à 12 h), messages noyau connus qui n'avertissent plus, et conteneurs autorisés à rester arrêtés. Sur le journal du noyau lui-même, chaque ligne peut être mise de côté jusqu'à un message plus récent, ou « toujours ignorée ». Une tâche planifiée (Windows) ou une minuterie (Linux) en échec porte « Ignorer » sur sa ligne du cadre « À surveiller » (admins) : elle ne compte plus sur cette machine, et reste listée sous le cadre avec « Réactiver ». Ces réglages valent aussi pour Windows : les erreurs de son journal système (disque, NTFS, matériel) suivent la même durée et les mêmes messages connus, et ses conteneurs Docker (`docker.exe`) sont surveillés comme sous Linux.

**Services à plusieurs ports** : quand un conteneur Docker répond derrière son domaine, un autre de ses ports devenu muet le met « À vérifier », pas « En panne », et n'envoie pas d'alerte de panne. Les ports qui sont le rôle même d'un service (DNS, web, messagerie, SSH, bases de données, MQTT…) comptent toujours comme une panne. Pour décider vous-même, sur n'importe quel service : sa page › Réglages › « Rôle du port » (Automatique, Essentiel, Secondaire).
