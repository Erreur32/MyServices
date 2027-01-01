<p><a href="menu.md">English</a> · <b>Français</b> · <a href="../README.fr.md">Retour au README</a></p>

# Le menu

Un menu à gauche réunit toutes les pages, en six groupes ; les vues d'une page sont ses sous-pages, rangées dessous, chacune avec son adresse. Ce qui demande votre attention est le filtre « Alertes » de chaque liste (Sécurité : son Diagnostic) ; une pastille rouge ou jaune sur le Diagnostic de chaque rubrique dit qu'il y a quelque chose à regarder. Une entrée apparaît dès que sa source est reliée.

| Groupe | Pages |
|---|---|
| **En bref** | **Accueil** : tableau de bord (ce qui demande votre attention), Événements (de 24 h à un an, en points, barres, courbe ou carte de chaleur), Disponibilité (une machine qui a redémarré pendant une coupure, d'après son heure de démarrage, donne un seul événement « Machine redémarrée » et des « redémarrages » en gris, comptés comme disponibles), avec l'onglet Parc en chiffres (les compteurs de chaque sujet, qui ouvrent la page déjà filtrée) |
| **Infrastructure** | **Machines** (toutes les machines, chacune avec sa page et ses réglages), **Réseau** (UniFi, box internet, scan, équipements et appareils, diagnostic), **DNS** (tous les serveurs DNS : diagnostic, domaines avec chaque nom vérifié face à NPM, Apache ou nginx, enregistrements), **Trafic web** (ce que Nginx Proxy Manager a reçu : diagnostic, sites, adresses actives ; et les visiteurs comptés par Rybbit ou Umami), **Cloudflare** (vue d'ensemble, trafic, réglages des domaines, sécurité, serveur et cache, requêtes DNS), **Virtualisation** |
| **Applications** | **Services** (hôtes NPM et services locaux, chacun avec sa page ; binaires système ; en déclarer un par « + Service »), **Domotique et caméras** (diagnostic, caméras, enregistrements, flux, Frigate, Netatmo, Tapo), **IA et agents** (diagnostic, modèles, agents et MCP, GPU), **Schémas** (en chantier, pas encore dans les images publiées) |
| **Protection** | **Sécurité** (diagnostic, sites exposés, accès SSH, ports du réseau, certificats, Fail2ban, Wazuh), **Sauvegardes** (diagnostic avec les machines, jeux avec « Chercher les copies », ajouter des sauvegardes) |
| **Sources de données** | **Connecteurs** (les miens, disponibles, détectés à relier, lus par agents et SSH), **Agents et SSH** (les agents, les connexions SSH et la clé SSH de l'app), **Découverte** (les machines trouvées mais pas suivies, avec le mode automatique et ce qu'il y a à faire ; les nouveaux services, à suivre ou non), **Tâches et horaires** |
| **Administration** | **Notifications** (canaux, messages, envois), **Comptes et accès**, **Intégrations** (API et MCP, Home Assistant par MQTT), **Application** (mises à jour, e-mail, export et import, requêtes, journal d'audit, journaux, informations) |

Profil, Aide et À propos sont dans le menu du compte, en haut à droite.

Chaque filtre est un interrupteur : un clic le coupe, un autre le rallume ; plusieurs peuvent être actifs ensemble.
