<p><a href="menu.md">English</a> · <b>Français</b> · <a href="../README.fr.md">Retour au README</a></p>

# Le menu

Un menu à gauche réunit toutes les pages, en six groupes ; les vues d'une page sont ses sous-pages, rangées dessous, chacune avec son adresse. Ce qui demande votre attention est le filtre « Alertes » de chaque liste (Sécurité : sa Vue d'ensemble). Une entrée apparaît dès que sa source est reliée.

| Groupe | Pages |
|---|---|
| **En bref** | **Accueil** : tableau de bord (ce qui demande votre attention), Événements (de 24 h à un an, en points, barres, courbe ou carte de chaleur), Disponibilité (une machine qui a redémarré pendant une coupure, d'après son heure de démarrage, donne un seul événement « Machine redémarrée » et des « redémarrages » en gris, comptés comme disponibles), avec l'onglet Parc en chiffres (les compteurs de chaque sujet, qui ouvrent la page déjà filtrée) |
| **Infrastructure** | **Machines** (toutes les machines, chacune avec sa page et ses réglages ; Découverte : les appareils trouvés mais pas suivis, le mode automatique, à faire, autres suggestions), **Réseau** (UniFi, box internet, scan, équipements et appareils, diagnostic), **DNS** (tous les serveurs DNS : vue d'ensemble, domaines, enregistrements), **Cloudflare** (vue d'ensemble, trafic, domaines côte à côte, sécurité, serveur et cache, DNS, chaque nom proxifié vérifié face à NPM, Apache ou nginx), **Virtualisation** |
| **Applications** | **Services** (hôtes NPM et services locaux, chacun avec sa page ; nouveaux services ; binaires système ; en déclarer un par « + Service »), **Vidéo et caméras** (vue d'ensemble, caméras, flux, enregistrements, Frigate), **Domotique** (vue d'ensemble, Netatmo, Tapo ; les caméras sont dans Vidéo et caméras), **IA et agents** (vue d'ensemble, modèles, agents et MCP, GPU), **Schémas** (en chantier, pas encore dans les images publiées) |
| **Protection** | **Sécurité** (vue d'ensemble, sites exposés, accès SSH, ports du réseau, certificats, Fail2ban, trafic web, Wazuh), **Sauvegardes** (par machine, jeux avec « Chercher les copies », ajouter des sauvegardes) |
| **Collecte** | **Connecteurs** (les miens, disponibles, détectés à relier, lus par agents et SSH), **Agents et SSH** (les agents, les connexions SSH et la clé SSH de l'app), **Tâches et horaires** |
| **Administration** | **Notifications** (canaux, règles d'alerte, mes notifications, exemples, derniers envois), **Comptes et accès**, **Intégrations** (API et MCP, Home Assistant par MQTT), **Application** (mises à jour, e-mail, export et import, requêtes, journal d'audit, journaux, informations) |

Profil, Aide et À propos sont dans le menu du compte, en haut à droite.

Chaque filtre est un interrupteur : un clic le coupe, un autre le rallume ; plusieurs peuvent être actifs ensemble.
