// Counters of the home page's right column that are worked out from what the snapshot already holds: the network equipment, the
// connectors and agents, the virtual machines, and what needs an update.
import type { Snapshot } from "../api";
import { advice, cloudflareZones } from "./cloudflare";
import { deviceRows, house } from "./domotique";
import { counted } from "./fail2ban";
import { machineFail2ban, readF2b } from "./machineFail2ban";
import { tapoSummary } from "./tapo";
import { toolPrefsNow, toolRows, updatesCount } from "./installedTools";

/** UniFi equipment: « connected », or « 1 » as older versions of MynetworK relay it */
const UNIFI_ON = new Set(["1", "connected"]);
export function networkCounts(snap: Snapshot): { devices: number; online: number } {
  const list = (snap.data.network ?? []).flatMap((c) => c.unifi?.devices ?? []);
  return { devices: list.length, online: list.filter((d) => UNIFI_ON.has(String(d.state))).length };
}

/** Connectors that answer or not, and the machines read by a Windows agent */
export function connectorCounts(snap: Snapshot): { ok: number; failing: number; agents: number; failingTypes: string[] } {
  const list = snap.data.connectors ?? [], down = list.filter((c) => !c.ok);
  return { ok: list.filter((c) => c.ok).length, failing: down.length, failingTypes: [...new Set(down.map((c) => c.type))], agents: snap.data.machine_list.filter((m) => !m.disabled && m.agent).length };
}

/** Virtual machines and containers of the hypervisors: running, stopped, nodes down, and the "problems" some tools report (templates left out) */
export function virtualCounts(snap: Snapshot): { guests: number; running: number; stopped: number; nodesDown: number; problems: number } {
  const list = snap.data.virtualization ?? [];
  const guests = list.flatMap((c) => c.guests ?? []).filter((g) => !g.template);
  const running = guests.filter((g) => g.status === "running").length;
  return {
    guests: guests.length, running, stopped: guests.length - running,
    nodesDown: list.flatMap((c) => c.nodes ?? []).filter((n) => !n.online).length,
    problems: list.reduce((n, c) => n + (c.problems?.length ?? 0), 0),
  };
}

/** Machines with packages to update, machines asking for a restart, containers with a newer image (Dockhand and Dozzle can report the same one: once) */
export function upkeepCounts(snap: Snapshot): { updates: number; reboot: number; containers: number; tools: number } {
  const hosts = snap.health?.hosts ?? [];
  const seen = (snap.data.containers ?? []).flatMap((c) => c.environments ?? []).flatMap((e) => e.updates.map((u) => `${e.name}/${u.container ?? u.image}`));
  return { updates: hosts.filter((h) => (h.apt?.upgradable ?? 0) > 0).length, reboot: hosts.filter((h) => h.reboot_required).length, containers: new Set(seen).size,
    tools: updatesCount(toolRows(snap.health, toolPrefsNow())) };   // programs installed by hand with a newer stable release
}

/** The Cloudflare domains: those that serve, those with something to improve (each counted once), threats and visitors over the period read */
export function cloudflareCounts(snap: Snapshot): { domains: number; active: number; toImprove: number; threats: number; visitors: number } {
  const zones = cloudflareZones(snap);
  return {
    domains: zones.length, active: zones.filter((z) => z.status === "active" && !z.paused).length,
    toImprove: new Set(advice(zones).filter((a) => a.tone === "warn").flatMap((a) => a.who)).size,
    threats: zones.reduce((n, z) => n + (z.traffic?.threats ?? 0), 0), visitors: zones.reduce((n, z) => n + (z.traffic?.visitors ?? 0), 0),
  };
}

/** Wazuh on the statistics page: only when a Wazuh connector is set and answers (never an empty frame). Its agents, and with its indexer
 *  the serious alerts of the last 24 h and the critical vulnerabilities; without the indexer, the agents never connected instead */
export function wazuhCounts(snap: Snapshot): { active: number; total: number; disconnected: number; never: number; serious: number | null; critical: number | null } | null {
  const w = (snap.data.services_status ?? []).find((s) => s.connector === "wazuh" && s.ok && !s.stale && s.agents);
  if (!w?.agents) return null;
  const vulns = Object.values(w.machines ?? {}).map((m) => m.vulns).filter((v) => !!v);
  return { active: w.agents.active, total: w.agents.total, disconnected: w.agents.disconnected, never: w.agents.never,
           serious: w.alerts ? w.alerts.serious : null, critical: vulns.length ? vulns.reduce((n, v) => n + v!.critical, 0) : null };
}

/** The devices of the house (no camera), as the Domotique overview lists them, and the points it shows */
export function houseCounts(snap: Snapshot): { devices: number; online: number; offline: number; lowBattery: number; problems: number } {
  const rows = deviceRows(snap), of = (tone: string) => rows.filter((r) => r.tone === tone).length;
  return { devices: rows.length, online: rows.length - of("bad"), offline: of("bad"), lowBattery: of("warn"), problems: house(snap).problems.length + (tapoSummary(snap)?.problems.length ?? 0) };
}

/** Fail2ban: the connectors that read it (BanviewR) give the totals, else the machines' own reading (the same bans: never added up), null without any */
export function fail2banCounts(snap: Snapshot): { jails: number; banned: number; day: number | null; threats: number; rising: number } | null {
  const sources = counted(snap.data.security), machines = readF2b(machineFail2ban(snap.health));
  if (!sources.length && !machines.length) return null;
  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0), told = sources.filter((c) => c.banned_now != null);
  return {
    jails: sources.length ? sum(sources.map((c) => c.jails?.length ?? 0)) : sum(machines.map((m) => m.jails.length)),
    banned: told.length ? sum(told.map((c) => c.banned_now ?? 0)) : sum(machines.map((m) => m.total)),
    day: sources.length ? sum(sources.map((c) => c.bans_24h ?? 0)) : null,
    threats: sum(sources.map((c) => c.threats?.length ?? 0)), rising: machines.filter((m) => m.state === "rising").length,
  };
}
