// The UniFi equipment as a tree: the gateway, then under each device the ones plugged into it. From the same reading as the cards (GET unifi/cards),
// with what only the system summary tells (temperature of the gateway, firmware on offer).
import { TYPE_ORDER } from "./cardLayout";
import type { UnifiDevice } from "../types";
import { mnDeviceId, type MnDevice } from "../vendor/unifi-device-card/mynetwork-adapter";

/** Mb/s -> « 100 Mb/s », « 2,5 Gb/s » */
export const linkSpeed = (mbps: number | null): string => {
  if (mbps == null) return "-";
  return mbps >= 1000 ? `${String(mbps / 1000).replace(".", ",")} Gb/s` : `${mbps} Mb/s`;
};

export interface GearUplink { to: string | null; port: number | null; speed: number | null; radio: boolean }   // to: null for the Internet side of the gateway
export interface GearRow {
  id: string; name: string; model: string; type: MnDevice["type"]; up: boolean; depth: number; place: number;   // place: its rank in the tree
  uplink: GearUplink | null; cpu: number | null; mem: number | null; temp: number | null;
  ports: { up: number; total: number } | null; poe: number | null;   // poe: watts given to what is plugged in, null without a PoE port
  clients: number | null; uptime: number | null; version: string; update: string | null;   // update: the version on offer, "" when it is not named
}

type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
const obj = (v: unknown): Raw => (v && typeof v === "object" ? v as Raw : {});
const text = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v) : "");
const macOf = (v: unknown): string => (typeof v === "string" ? v.toLowerCase() : "");

function uplinkOf(d: Raw, type: MnDevice["type"], names: Map<string, string>): GearUplink | null {
  const u = obj(d.uplink), to = names.get(macOf(u.uplink_mac)), speed = num(u.speed) || null;
  if (to !== undefined) return { to, port: num(u.uplink_remote_port), speed, radio: u.type === "wireless" };
  return type === "gateway" ? { to: null, port: num(u.port_idx), speed, radio: false } : null;
}

const portsOf = (d: Raw): Raw[] => (Array.isArray(d.port_table) ? d.port_table.map(obj) : []);

function poeOf(ports: Raw[]): number | null {
  const poe = ports.filter((p) => p.port_poe === true || num(p.poe_power) != null);
  return poe.length ? poe.reduce((sum, p) => sum + (num(p.poe_power) ?? 0), 0) : null;
}

const updateOf = (d: Raw, more?: UnifiDevice): string | null => (d.upgradable === true || more?.upgradable ? text(d.upgrade_to_firmware ?? more?.upgrade_to_firmware) : null);

function rowOf(d: Raw, mn: MnDevice, more: UnifiDevice | undefined, names: Map<string, string>): GearRow {
  const stats = obj(d["system-stats"]), ports = portsOf(d), up = num(d.state) === 1;
  const live = (v: number | null) => (up ? v : null);   // what an offline device last said is no longer true
  return {
    id: mn.id, name: mn.name, model: mn.model, type: mn.type, up, depth: 0, place: 0, uplink: uplinkOf(d, mn.type, names),
    cpu: live(num(stats.cpu)), mem: live(num(stats.mem)), temp: live(num(d.general_temperature) ?? num(obj(stats.temps).CPU) ?? num(more?.temperature)),
    ports: up && mn.type !== "access_point" && ports.length ? { up: ports.filter((p) => p.up).length, total: ports.length } : null, poe: live(poeOf(ports)),
    clients: live(num(d.num_sta)), uptime: live(num(d.uptime)), version: text(d.version), update: updateOf(d, more),
  };
}

/** The devices in the order of the tree. `shown`: the devices the cards can name (the others are left out); `known`: the ones of the collection */
export function gearTree(raw: Raw[], shown: MnDevice[], known: UnifiDevice[]): GearRow[] {
  const pairs = raw.flatMap((d) => { const mn = shown.find((x) => x.id === mnDeviceId(d)); return mn ? [{ d, mn, mac: macOf(d.mac) }] : []; });
  const names = new Map(pairs.map((x) => [x.mac, x.mn.name]));
  const nodes = pairs.map(({ d, mn, mac }) => ({
    mac, parent: macOf(obj(d.uplink).uplink_mac), row: rowOf(d, mn, known.find((k) => macOf(k.mac) === mac), names),
  })).sort((a, b) => TYPE_ORDER[a.row.type] - TYPE_ORDER[b.row.type] || a.row.name.localeCompare(b.row.name));
  const out: GearRow[] = [], seen = new Set<string>();
  const walk = (n: (typeof nodes)[number], depth: number) => {
    if (seen.has(n.mac)) return;
    seen.add(n.mac);
    out.push({ ...n.row, depth, place: out.length });
    for (const child of nodes) if (child.parent === n.mac) walk(child, depth + 1);
  };
  for (const n of nodes) if (!names.has(n.parent)) walk(n, 0);
  for (const n of nodes) walk(n, 0);   // two devices that name each other: still listed
  return out;
}
