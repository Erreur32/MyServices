// The Network page's rows, whatever the source (UniFi equipment and clients, devices found by a scanner), and what needs a look among them.
import type { Snapshot } from "../api";
import type { ServiceStatus } from "../types";
import type { Issue } from "../components/PageFrame";
import { byCount, tx } from "./i18n";
import { unifiSystem, withSystem } from "./unifi";

export type Kind = "gear" | "wifi" | "wired" | "device";

type Gear = { name?: string | null; model?: string | null; type?: string | null; mac?: string | null; ip?: string | null; state?: string | null; version?: string | null;
  clients?: number | null; uptime?: number | null; online?: boolean; updatable?: boolean; upgradable?: boolean | null; upgrade_to_firmware?: string | null };
type Client = { name?: string | null; ip?: string | null; mac?: string | null; wired?: boolean | null; essid?: string | null; signal_dbm?: number | null;
  ap_mac?: string | null; switch_mac?: string | null; switch_port?: number | null };
type UnifiLists = { clients?: Client[]; devices?: Gear[] } | null | undefined;

/** One line of the page, whatever its source: the filters apply to all of them */
export interface Row {
  key: string; kind: Kind; name: string; ip: string; mac: string; up: boolean; source: string;
  vendor: string;        // maker or model
  via: string;           // access point or switch of a client
  detail: string;        // port, Wi-Fi network and signal, ping
  machine: string | null; // followed machine of that IP
  gear?: Gear;
  signal?: number | null; // Wi-Fi client: its signal, dBm
  ssid?: string;          // Wi-Fi client: its network
  port?: number;          // wired client: the port of its switch
}

export const WEAK_DBM = -75;   // a Wi-Fi link under this is poor (drops, low rate)

const mac = (m?: string | null) => (m || "").toLowerCase();
const gearUp = (g: Gear) => g.online ?? !/offline|disconnect|interrupt|isolat/i.test(String(g.state ?? "online"));

/** Rows of every source: UniFi equipment and clients (MynetworK and the UniFi connector merged by MAC, the direct connector last: fresher)
 * and the devices of the network inventory */
export function buildRows(snap: Snapshot, cards: ServiceStatus[]): Row[] {
  const net = snap.data.network ?? [];
  const followed = new Map(snap.data.machine_list.map((m) => [m.ip, m.name]));
  const lists: [string, UnifiLists][] = [...net.map((c): [string, UnifiLists] => [c.label, { clients: c.unifi?.clients as Client[] | undefined, devices: c.unifi?.devices?.map((d) => withSystem(d, c.unifi?.system ?? undefined)) }]),   // the gateway's own update is in the system summary
    ...cards.filter((c) => c.connector === "unifi").map((c): [string, UnifiLists] => [c.label, (c as ServiceStatus & { unifi?: UnifiLists }).unifi])];
  const gear = new Map<string, Gear & { source: string }>(), clients = new Map<string, Client & { source: string }>();
  for (const [source, u] of lists) {
    for (const d of u?.devices ?? []) { const k = mac(d.mac) || `${source}/${d.name}`; gear.set(k, { ...gear.get(k), ...d, updatable: d.updatable ?? d.upgradable ?? gear.get(k)?.updatable, source }); }
    for (const c of u?.clients ?? []) { const k = mac(c.mac) || `${c.ip}/${c.name}`; clients.set(k, { ...clients.get(k), ...c, source }); }
  }
  const nameOf = (m?: string | null) => (m && gear.get(mac(m))?.name) || "";
  const rows: Row[] = [...gear.entries()].map(([k, g]) => ({
    key: `g/${k}`, kind: "gear", name: g.name || g.mac || "?", ip: g.ip || "", mac: g.mac || "", up: gearUp(g), source: g.source,
    vendor: [g.model, g.type].filter(Boolean).join(" · "), via: "", detail: "", machine: (g.ip && followed.get(g.ip)) || null, gear: g,
  }));
  for (const [k, c] of clients) {
    const via = nameOf(c.wired ? c.switch_mac : c.ap_mac);
    rows.push({ key: `c/${k}`, kind: c.wired ? "wired" : "wifi", name: c.name || c.mac || "?", ip: c.ip || "", mac: c.mac || "", up: true, source: c.source,
      vendor: "", via: via || (c.wired ? tx("switch inconnu") : tx("borne inconnue")), machine: (c.ip && followed.get(c.ip)) || null, signal: c.wired ? null : c.signal_dbm,
      ssid: c.wired ? undefined : c.essid ?? undefined, port: c.wired ? c.switch_port ?? undefined : undefined,
      detail: c.wired ? (c.switch_port != null ? tx("port {0}", c.switch_port) : "") : [c.essid, c.signal_dbm != null ? `${c.signal_dbm} dBm` : ""].filter(Boolean).join(" · ") });
  }
  for (const c of net) for (const d of c.devices ?? []) {
    rows.push({ key: `d/${c.name}/${d.ip}`, kind: "device", name: d.hostname || "", ip: d.ip, mac: d.mac || "", up: d.status === "online", source: c.label,
      vendor: d.vendor || "", via: "", detail: d.ping_ms != null ? `${Math.round(d.ping_ms)} ms` : "", machine: followed.get(d.ip) || null });
  }
  return rows;
}

export const isWeak = (r: Row): boolean => r.kind === "wifi" && r.signal != null && r.signal < WEAK_DBM;

const list = (rows: Row[], text: (r: Row) => string = (r) => r.name) => rows.map(text).join(", ");
const newer = (r: Row) => (r.gear?.upgrade_to_firmware ? `${r.name} (${r.gear.version ?? "?"} → ${r.gear.upgrade_to_firmware})` : r.name);

/** The UniFi equipment to look at: offline first, then the updates on offer, one line each */
export function gearIssues(rows: Row[], snap: Snapshot): Issue[] {
  const gear = rows.filter((r) => r.kind === "gear"), down = gear.filter((r) => !r.up), old = gear.filter((r) => r.up && r.gear?.updatable);
  const out: Issue[] = [];
  if (down.length) out.push({ key: "gear-down", sev: "bad", title: byCount(down.length, tx("{0} équipement hors ligne", down.length), tx("{0} équipements hors ligne", down.length)), detail: list(down) });
  if (old.length) out.push({ key: "gear-update", sev: "warn", title: byCount(old.length, tx("{0} équipement à mettre à jour", old.length), tx("{0} équipements à mettre à jour", old.length)), detail: list(old, newer) });
  if (unifiSystem(snap.data.network ?? [])?.update_available) out.push({ key: "unifi-app", sev: "warn", title: tx("Mise à jour de l'application UniFi Network"), detail: "" });
  return out;
}

/** Everything to look at on the network, red first, each with the page that shows it: a source failing, the equipment, what the connectors of the network report.
 *  The weak Wi-Fi links are the last line: `openWeak` filters the list on them. */
export function networkIssues(rows: Row[], snap: Snapshot, cards: ServiceStatus[], openWeak: () => void): Issue[] {
  const weak = rows.filter(isWeak);
  const out: Issue[] = [
    ...[...(snap.data.network ?? []), ...cards.filter((c) => c.connector !== "freebox")].filter((c) => !c.ok).map((c): Issue => (   // the Freebox is read by one of the sources already listed
      { key: `src/${c.connector}/${c.name}`, sev: "bad", title: c.label, detail: c.stale ? `${c.message} (${tx("dernier relevé gardé")})` : c.message ?? "", href: "#settings/connectors" })),
    ...gearIssues(rows, snap).map((i) => ({ ...i, href: "#network/unifi" })),
    ...cards.filter((c) => c.ok && c.connector !== "unifi").flatMap((c) => (c.problems ?? []).map((p): Issue => ({ key: `net/${c.name}/${p}`, sev: "warn", title: p, detail: c.label, href: c.box ? "#network/box" : "#services/all" }))),
  ];
  if (weak.length) out.push({ key: "weak", sev: "warn", title: byCount(weak.length, tx("{0} client en Wi-Fi faible", weak.length), tx("{0} clients en Wi-Fi faible", weak.length)), detail: list(weak, (r) => `${r.name} (${r.signal} dBm, ${r.via})`), open: openWeak });
  return out.sort((a, b) => Number(b.sev === "bad") - Number(a.sev === "bad"));
}
