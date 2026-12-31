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
type UnifiLists = { clients?: Client[]; devices?: Gear[] } | null;
type Read<T> = Map<string, T & { source: string }>;   // by MAC, with the source that told it last
type Followed = Map<string, string>;                  // address -> followed machine

/** One line of the page, whatever its source: the filters apply to all of them */
export interface Row {
  key: string; kind: Kind; name: string; ip: string; mac: string; up: boolean; source: string;
  vendor: string;        // maker or model
  via: string;           // access point or switch of a client
  detail: string;        // client: port, or Wi-Fi network and signal
  ping?: number | null;  // device online: the time it takes to answer, ms
  machine: string | null; // followed machine of that IP
  gear?: Gear;
  signal?: number | null; // Wi-Fi client: its signal, dBm
  ssid?: string;          // Wi-Fi client: its network
  port?: number;          // wired client: the port of its switch
}

export const WEAK_DBM = -75;   // a Wi-Fi link under this is poor (drops, low rate)

const mac = (m?: string | null) => (m || "").toLowerCase();
const gearUp = (g: Gear) => g.online ?? !/offline|disconnect|interrupt|isolat/i.test(String(g.state ?? "online"));

/** What each source says of UniFi: MynetworK first, then the UniFi connector (direct, so fresher) */
function unifiLists(snap: Snapshot, cards: ServiceStatus[]): [string, UnifiLists | undefined][] {
  const byNetwork = (snap.data.network ?? []).map((c): [string, UnifiLists] => [c.label,
    { clients: c.unifi?.clients as Client[] | undefined, devices: c.unifi?.devices?.map((d) => withSystem(d, c.unifi?.system ?? undefined)) }]);   // the gateway's own update is in the system summary
  const direct = cards.filter((c) => c.connector === "unifi").map((c): [string, UnifiLists | undefined] => [c.label, (c as ServiceStatus & { unifi?: UnifiLists }).unifi]);
  return [...byNetwork, ...direct];
}

/** The equipment and the clients of these lists, merged by MAC: the last source wins */
function mergeUnifi(lists: [string, UnifiLists | undefined][]): { gear: Read<Gear>; clients: Read<Client> } {
  const gear: Read<Gear> = new Map(), clients: Read<Client> = new Map();
  for (const [source, u] of lists) {
    for (const d of u?.devices ?? []) {
      const k = mac(d.mac) || `${source}/${d.name}`, before = gear.get(k);
      gear.set(k, { ...before, ...d, updatable: d.updatable ?? d.upgradable ?? before?.updatable, source });
    }
    for (const c of u?.clients ?? []) { const k = mac(c.mac) || `${c.ip}/${c.name}`; clients.set(k, { ...clients.get(k), ...c, source }); }
  }
  return { gear, clients };
}

const machineAt = (followed: Followed, ip?: string | null): string | null => (ip && followed.get(ip)) || null;

const gearRow = (k: string, g: Gear & { source: string }, followed: Followed): Row => ({
  key: `g/${k}`, kind: "gear", name: g.name || g.mac || "?", ip: g.ip || "", mac: g.mac || "", up: gearUp(g), source: g.source,
  vendor: [g.model, g.type].filter(Boolean).join(" · "), via: "", detail: "", machine: machineAt(followed, g.ip), gear: g,
});

type Link = Pick<Row, "kind" | "via" | "signal" | "ssid" | "port" | "detail">;
type NameOf = (m?: string | null) => string;   // the equipment behind a MAC, "" when it is not known

const wiredLink = (c: Client, nameOf: NameOf): Link => ({ kind: "wired", via: nameOf(c.switch_mac) || tx("switch inconnu"), signal: null, ssid: undefined, port: c.switch_port ?? undefined,
  detail: c.switch_port == null ? "" : tx("port {0}", c.switch_port) });

const wifiLink = (c: Client, nameOf: NameOf): Link => ({ kind: "wifi", via: nameOf(c.ap_mac) || tx("borne inconnue"), signal: c.signal_dbm, ssid: c.essid ?? undefined, port: undefined,
  detail: [c.essid, c.signal_dbm == null ? "" : `${c.signal_dbm} dBm`].filter(Boolean).join(" · ") });

const clientRow = (k: string, c: Client & { source: string }, followed: Followed, nameOf: NameOf): Row => ({
  key: `c/${k}`, name: c.name || c.mac || "?", ip: c.ip || "", mac: c.mac || "", up: true, source: c.source, vendor: "", machine: machineAt(followed, c.ip),
  ...(c.wired ? wiredLink(c, nameOf) : wifiLink(c, nameOf)),
});

/** The devices a scanner of the network found */
const deviceRows = (snap: Snapshot, followed: Followed): Row[] => (snap.data.network ?? []).flatMap((c) => (c.devices ?? []).map((d): Row => (
  { key: `d/${c.name}/${d.ip}`, kind: "device", name: d.hostname || "", ip: d.ip, mac: d.mac || "", up: d.status === "online", source: c.label,
    vendor: d.vendor || "", via: "", detail: "", ping: d.status === "online" ? d.ping_ms ?? null : null, machine: machineAt(followed, d.ip) })));

/** Rows of every source: UniFi equipment and clients (MynetworK and the UniFi connector merged by MAC, the direct connector last: fresher)
 * and the devices of the network inventory */
export function buildRows(snap: Snapshot, cards: ServiceStatus[]): Row[] {
  const followed: Followed = new Map(snap.data.machine_list.map((m) => [m.ip, m.name]));
  const { gear, clients } = mergeUnifi(unifiLists(snap, cards));
  const nameOf: NameOf = (m) => (m && gear.get(mac(m))?.name) || "";
  return [...[...gear].map(([k, g]) => gearRow(k, g, followed)), ...[...clients].map(([k, c]) => clientRow(k, c, followed, nameOf)), ...deviceRows(snap, followed)];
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
