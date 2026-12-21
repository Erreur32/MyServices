<p><b>English</b> · <a href="alerts.fr.md">Français</a> · <a href="../README.md">Back to the README</a></p>

# Alerts and diagrams

- **Channels**: Discord, Telegram, webhook.
- **Message format, per channel** (Discord, Telegram): detailed (Discord: one coloured card per event), compact (one line per event) or plain text; choose the elements shown (machine, IP, detail, time, link to the event in MyServices, outage length on returns), the card colours, a mention on a critical problem (Discord) and silent returns to normal (Telegram), with a live preview. The link needs `public_url` in the configuration. Scheduled reports (Notifications) follow the same format: one card or block per machine, coloured by its health, a field per sensor.
- **Alerts sent**: a sortable list of what left, kept 90 days, with « Clear all ».
- **Alerts**: rules choose which events (machine down, critical health, late backup, new service…) go to which channel, with a delay so the same alert is not repeated. Presets get you started.
- **Notifications**: messages you compose: a **report** of chosen machines and sensors at fixed times, or **live events** filtered by kind, machine or text. Ready-to-use examples can be added in one click, and "Send now" sends a real message.

Failures are confirmed over several passes before an alert is sent.

## Diagrams

Generated with [Archify](https://github.com/tt-a1i/archify) after each collection: the **network map**, **machine access** (every machine under SSH, agent, connector or no access), and **backups** (once backups are followed).

The **Diagrams** page also proposes ones you create with a click, built from what MyServices already knows: **network equipment and devices** (gateway, switches, Wi-Fi access points and what is plugged into each, read by MynetworK and UniFi), **services per machine**, **domains and their path** (under each NPM and each Apache) **virtual machines and containers** (Proxmox), **internal DNS resolution** and **who watches what**.

> The **Diagrams** page is still in development: it only shows on an image built locally, not in the published images yet.
