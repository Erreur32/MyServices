<p><a href="home-assistant.md">English</a> · <b>Français</b> · <a href="../README.fr.md">Retour au README</a></p>

# Home Assistant par MQTT : ce qu'il reçoit, cartes, automatisations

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
