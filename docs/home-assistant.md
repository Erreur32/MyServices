<p><b>English</b> · <a href="home-assistant.fr.md">Français</a> · <a href="../README.md">Back to the README</a></p>

# Home Assistant over MQTT: what it receives, cards, automations

**Turn it on**: **Administration › Integrations › Home Assistant (MQTT)**. Enter the broker (Mosquitto…), an account and its password, click « Test connection », then turn the switch on. Home Assistant creates the devices by itself (MQTT Discovery), no YAML. Read only: Home Assistant never acts on MyServices.

**What Home Assistant receives** (Settings › Devices and services › MQTT):
- One **MyServices** device: last pass, scheduled collection, network health, services up and down, machines followed and online, backups late, updates waiting, agents to update, fail2ban bans over 24 h, active threats and firewall problems (group « Security »), and an update entity for MyServices itself.
- One device **per machine** (model « Machine suivie »): online, restart required, processor, memory, fullest disk, temperature, containers running, unhealthy, stopped and restarting, packages waiting, services running and down, failed system services, failed SSH logins over 24 h, IP address, last reading.
- One **update** entity per program installed by hand and per MyServices agent, on its machine's device. No « Install » button.
- Entity IDs come from the machine's name and the sensor's name: `binary_sensor.jarvis_en_ligne`, `sensor.jarvis_processeur`, `sensor.myservices_services_tombes`, `update.dev_uv`…
- Lists come as attributes: `containers_stopped_names`, `systemd_units`.

**Cards**: they need two cards from HACS, **Device Card** (homeassistant-extras, gives `custom:integration-card`) and **auto-entities**. In a dashboard: pencil › « + Add card » › « Manual », paste one block, save.

```yaml
# Every machine, each like its device page (a new machine shows up by itself)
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
# The MyServices summary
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
# Every update waiting, all machines
type: custom:auto-entities
card:
  type: entities
  title: Updates waiting
filter:
  include:
    - domain: update
      device_manufacturer: MyServices
      state: "on"
sort:
  method: name
show_empty: false
```

`inverse_percent` turns the bars red when the value is high (a full disk is not green).

**Automations**: four to paste in **Settings › Automations › Create › Edit in YAML** (one at a time, without the leading `-`), or in `automations.yaml`. Replace the machine name with yours, and `notify.notify` with your phone (`notify.mobile_app_…`).

```yaml
# A machine stays offline for 5 minutes
- alias: "MyServices: Jarvis offline"
  triggers:
    - trigger: state
      entity_id: binary_sensor.jarvis_en_ligne
      to: "off"
      for: "00:05:00"
  actions:
    - action: notify.notify
      data:
        message: "Jarvis has been offline for 5 minutes"

# A container restarts in a loop for 10 minutes
- alias: "MyServices: container restarting on Jarvis"
  triggers:
    - trigger: numeric_state
      entity_id: sensor.jarvis_conteneurs_qui_redemarrent
      above: 0
      for: "00:10:00"
  actions:
    - action: notify.notify
      data:
        message: "{{ states('sensor.jarvis_conteneurs_qui_redemarrent') }} container(s) restarting on Jarvis"

# More than 50 failed SSH logins over 24 h
- alias: "MyServices: SSH attempts on Tower"
  triggers:
    - trigger: numeric_state
      entity_id: sensor.tower_echecs_de_connexion_ssh_24_h
      above: 50
  actions:
    - action: notify.notify
      data:
        message: "{{ trigger.to_state.state }} failed SSH logins on Tower over 24 h"

# One more service down (not each pass while the count stays the same)
- alias: "MyServices: one more service down"
  triggers:
    - trigger: state
      entity_id: sensor.myservices_services_tombes
  conditions:
    - condition: template
      value_template: "{{ trigger.to_state.state | int(0) > trigger.from_state.state | int(0) }}"
  actions:
    - action: notify.notify
      data:
        message: "Services down: {{ trigger.from_state.state }} → {{ trigger.to_state.state }}"
```

The names of the stopped containers and of the failed system services are in the sensors' attributes (`containers_stopped_names`, `systemd_units`), to put in a message. Everything is read only: Home Assistant never acts on MyServices.
