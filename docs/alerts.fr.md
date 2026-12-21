<p><a href="alerts.md">English</a> · <b>Français</b> · <a href="../README.fr.md">Retour au README</a></p>

# Alertes et schémas

- **Canaux** : Discord, Telegram, webhook.
- **Mise en forme des messages, par canal** (Discord, Telegram) : détaillé (Discord : une carte colorée par événement), compact (une ligne par événement) ou texte brut ; choix des éléments affichés (machine, IP, détail, heure, lien vers l'événement dans MyServices, durée de la coupure sur les retours), des couleurs des cartes, d'une mention sur une panne critique (Discord) et des retours à la normale sans sonnerie (Telegram), avec un aperçu en direct. Le lien demande `public_url` dans la configuration. Les rapports programmés (Notifications) suivent le même format : une carte ou un bloc par machine, coloré selon sa santé, un champ par capteur.
- **Alertes envoyées** : liste triable de ce qui est parti, gardée 90 jours, avec « Tout effacer ».
- **Alertes** : des règles choisissent quels événements (machine hors ligne, santé critique, sauvegarde en retard, nouveau service…) partent sur quel canal, avec un délai pour ne pas répéter la même alerte. Des préréglages aident à démarrer.
- **Notifications** : des messages que vous composez : un **rapport** de machines et de capteurs choisis à heure fixe, ou des **événements en direct** filtrés par type, machine ou texte. Des exemples prêts à l'emploi s'ajoutent en un clic, et « Envoyer maintenant » envoie un vrai message.

Les pannes sont confirmées sur plusieurs passages avant qu'une alerte parte.

## Schémas

Générés avec [Archify](https://github.com/tt-a1i/archify) après chaque collecte : la **carte du réseau**, l'**accès aux machines** (chaque machine sous SSH, agent, connecteur ou aucun accès), et les **sauvegardes** (dès que des sauvegardes sont suivies).

La page **Schémas** en propose aussi que vous créez en un clic, construits avec ce que MyServices sait déjà : **équipements et appareils du réseau** (passerelle, switchs, bornes Wi-Fi et ce qui est branché sur chacun, lus par MynetworK et UniFi), **services par machine**, **domaines et leur chemin** (sous chaque NPM et chaque Apache) **machines virtuelles et conteneurs** (Proxmox), **résolution DNS interne** et **qui surveille quoi**.

> La page **Schémas** est encore en chantier : elle n'apparaît que sur une image construite sur place, pas encore dans les images publiées.
