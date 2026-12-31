// Network › Equipment and devices, on the common page frame: the clients of UniFi and the devices a scanner found, one tab each
// (#network/list/clients, #network/list/devices). The Internet access and the UniFi equipment have their own pages: here, only a line when one needs a look.
import { Cable, Monitor, Wifi } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import type { Snapshot } from "../api";
import { HistoryTile, useNetworkHistory } from "../components/HistoryTile";
import { PageFrame } from "../components/PageFrame";
import { ServiceCard } from "../components/ServiceStatusCards";
import { StatTile } from "../components/StatTile";
import { Badge, Cards, ChipButton, Count, Dim, Empty, Table, Td, Th } from "../components/ui";
import { ViewTabs, type TabDef } from "../components/ViewTabs";
import { ListCard, useListFilters } from "../components/ListFilters";
import { useFilter, useSort, type Facet, type Selected } from "../lib/filter";
import { ipKey } from "../lib/format";
import { plural, tx } from "../lib/i18n";
import { WEAK_DBM, isWeak, networkIssues, type Row } from "../lib/networkRows";
import { pingText, pingTone } from "../lib/ping";
import { useStoredFlag } from "../lib/storedFlag";
import type { Period, TilePoint } from "../lib/tileHistory";
import type { ServiceStatus } from "../types";

type Tab = "clients" | "devices";
const TABS: readonly TabDef<Tab>[] = [["clients", tx("Clients"), Wifi], ["devices", tx("Appareils"), Monitor]];
const WEAK: Selected = { alert: ["on"] }, OFFLINE: Selected = { state: ["down"] }, UNFOLLOWED: Selected = { state: ["up"], followed: ["no"] };
const sameSel = (a: Selected, b: Selected) => JSON.stringify(a) === JSON.stringify(b);

const kindName = (kind: string) => (kind === "wired" ? tx("Client filaire") : tx("Client wifi"));

const FOLLOWED: Facet<Row> = { key: "followed", label: tx("Suivi"), get: (r) => (r.machine ? "yes" : "no"), name: (v) => (v === "yes" ? tx("machine suivie") : tx("pas suivie")), order: ["yes", "no"] };
const CLIENT_FACETS: Facet<Row>[] = [
  { key: "alert", label: tx("Alertes"), get: (r) => (isWeak(r) ? "on" : ""), name: () => tx("signal faible"), tone: () => "warn" },
  { key: "kind", label: tx("Type"), get: (r) => r.kind, name: kindName, order: ["wifi", "wired"] },
  { key: "via", label: tx("Borne ou switch"), get: (r) => r.via },
  FOLLOWED,
];
const DEVICE_FACETS: Facet<Row>[] = [
  { key: "state", label: tx("État"), get: (r) => (r.up ? "up" : "down"), name: (v) => (v === "up" ? tx("en ligne") : tx("hors ligne")), order: ["up", "down"], tone: (v) => (v === "up" ? "ok" : "off") },
  FOLLOWED,
  { key: "vendor", label: tx("Fabricant ou modèle"), get: (r) => r.vendor },
  { key: "source", label: tx("Source"), get: (r) => r.source },
];
const textOf = (r: Row) => [r.name, r.ip, r.mac, r.vendor, r.via, r.detail, r.machine ?? ""].join(" ");

/** What a column sorts on: the alphabet, the address in order, the numbers from the highest */
function keyOf(r: Row, k: string): string | number {
  if (k === "ip") return ipKey(r.ip);
  if (k === "state") return Number(!r.up);
  if (k === "signal") return r.signal ?? 0;
  if (k === "ping") return r.ping ?? -1;   // no reading: after the fastest
  if (k === "port") return r.port ?? 999;   // no port told: last
  if (k === "machine") return r.machine ?? "~";
  return (r[k as "name" | "kind" | "via" | "vendor" | "mac" | "ssid"] ?? "").toLowerCase();
}

const open = (t: Tab) => { location.hash = `network/list/${t}`; };

type OnMachine = (ip: string) => void;

/** A name, a button to the services of the machine when it is a followed one */
function Name({ r, onMachine, children }: Readonly<{ r: Row; onMachine: OnMachine; children: ReactNode }>) {
  return r.machine ? <button type="button" onClick={() => onMachine(r.ip)} className="text-left font-semibold hover:text-link" title={tx("Voir ses services")}>{children}</button> : <span className="font-semibold">{children}</span>;
}

const State = ({ up }: Readonly<{ up: boolean }>) => <Badge tone={up ? "ok" : "off"}>{up ? tx("en ligne") : tx("hors ligne")}</Badge>;
const Link = ({ r }: Readonly<{ r: Row }>) => <span className={`whitespace-nowrap text-xs ${isWeak(r) ? "text-warn" : "text-muted"}`}>{r.detail || "-"}</span>;

/** How fast an address answers, in the colour of its state */
const Ping = ({ ms }: Readonly<{ ms?: number | null }>) => (ms == null ? <Dim>-</Dim> : <Badge tone={pingTone(ms)}>{pingText(ms)}</Badge>);

const TALL = 30;   // rows past which a frame scrolls instead of growing
const CELL = "truncate px-3 py-1.5";

/** The clients of one access point or switch: a small table as tall as its rows, its columns at the same widths in every frame. The ports in order, the names from A. */
function ClientGroup({ rows, onMachine }: Readonly<{ rows: Row[]; onMachine: OnMachine }>) {
  const { kind, via } = rows[0], wired = kind === "wired", Icon = wired ? Cable : Wifi;
  const sort = useSort(rows, keyOf, wired ? "port" : "name");
  return (
    <section className="mb-3 break-inside-avoid overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
      <h2 className="flex items-center gap-2 border-b border-line/60 bg-bg px-3 py-2.5 text-sm"><Icon size={16} className="shrink-0 text-link" aria-hidden /><b className="truncate" title={via}>{via}</b><Dim>{wired ? tx("Filaire") : tx("Wifi")}</Dim><span className="ml-auto"><Count n={rows.length} tone="off" /></span></h2>
      <div className={rows.length > TALL ? "max-h-[70vh] overflow-y-auto" : ""}>
        <table className="w-full table-fixed border-collapse text-sm">
          <thead><tr>
            <Th k="name" sort={sort}>{tx("Client")}</Th><Th k="ip" sort={sort} className="w-32">IP</Th>
            {!wired && <Th k="ssid" sort={sort} className="hidden w-32 sm:table-cell">{tx("Réseau")}</Th>}
            <Th k={wired ? "port" : "signal"} sort={sort} className="w-24">{wired ? tx("Port") : tx("Signal")}</Th>
          </tr></thead>
          <tbody>
            {sort.sorted.map((r) => (
              <tr key={r.key} className="border-t border-line/50 even:bg-bg/50 hover:bg-bg2/50">
                <td className={CELL} title={r.name}><Name r={r} onMachine={onMachine}>{r.name}</Name></td>
                <td className={`${CELL} font-mono text-xs text-muted`}>{r.ip || "-"}</td>
                {!wired && <td className={`${CELL} hidden text-muted sm:table-cell`} title={r.ssid}>{r.ssid || "-"}</td>}
                <td className={`${CELL} font-mono text-xs ${isWeak(r) ? "text-warn" : "text-muted"}`}>{wired ? r.port ?? "-" : signalText(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const signalText = (r: Row) => (r.signal == null ? "-" : `${r.signal} dBm`);

/** A frame per access point or switch, the busiest first, in as many columns as the page can hold */
function ClientGroups({ rows, onMachine }: Readonly<{ rows: Row[]; onMachine: OnMachine }>) {
  const groups = new Map<string, Row[]>();
  for (const r of rows) groups.set(`${r.kind}/${r.via}`, [...(groups.get(`${r.kind}/${r.via}`) ?? []), r]);
  return <div className="gap-3 p-3 pb-0 [columns:29rem]">{[...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([key, list]) => <ClientGroup key={key} rows={list} onMachine={onMachine} />)}</div>;
}

function ClientTable({ rows, onMachine }: Readonly<{ rows: Row[]; onMachine: OnMachine }>) {
  const sort = useSort(rows, keyOf, "name");
  return <>
    <Table bare head={<><Th k="name" sort={sort}>{tx("Client")}</Th><Th k="ip" sort={sort}>IP</Th><Th k="kind" sort={sort}>{tx("Type")}</Th><Th k="via" sort={sort}>{tx("Borne ou switch")}</Th><Th k="signal" sort={sort}>{tx("Signal ou port")}</Th></>}>
      {sort.sorted.map((r) => (
        <tr key={r.key} className="even:bg-bg/50 hover:bg-bg2/50">
          <Td><Name r={r} onMachine={onMachine}>{r.name}</Name></Td><Td className="font-mono text-xs">{r.ip || "-"}</Td><Td>{kindName(r.kind)}</Td><Td>{r.via}</Td><Td><Link r={r} /></Td>
        </tr>
      ))}
    </Table>
    <div className="p-3 md:hidden"><Cards>
      {sort.sorted.map((r) => (
        <div key={r.key} className="flex items-start justify-between gap-2 rounded-2xl border border-line bg-card p-3.5 text-sm">
          <span className="min-w-0"><Name r={r} onMachine={onMachine}>{r.name}</Name><span className="block text-xs text-dim">{[r.ip, r.via].filter(Boolean).join(" · ")}</span></span><Link r={r} />
        </div>
      ))}
    </Cards></div>
  </>;
}

export function DeviceTable({ rows, onMachine }: Readonly<{ rows: Row[]; onMachine: OnMachine }>) {
  const sort = useSort(rows, keyOf, "ip");
  const machine = (r: Row) => (r.machine ? <Name r={r} onMachine={onMachine}>{r.machine}</Name> : <Dim>{tx("pas suivie")}</Dim>);
  return <>
    <Table bare head={<><Th k="name" sort={sort}>{tx("Nom")}</Th><Th k="ip" sort={sort}>IP</Th><Th k="state" sort={sort}>{tx("État")}</Th><Th k="ping" sort={sort}>{tx("Latence")}</Th><Th k="vendor" sort={sort}>{tx("Fabricant")}</Th><Th k="mac" sort={sort}>MAC</Th><Th k="machine" sort={sort}>{tx("Machine")}</Th></>}>
      {sort.sorted.map((r) => (
        <tr key={r.key} className={`even:bg-bg/50 hover:bg-bg2/50 ${r.up ? "" : "text-muted"}`}>
          <Td>{r.name || <Dim>-</Dim>}</Td><Td className="whitespace-nowrap font-mono text-xs">{r.ip}</Td><Td><State up={r.up} /></Td><Td className="whitespace-nowrap tabular-nums"><Ping ms={r.ping} /></Td>
          <Td>{r.vendor || <Dim>-</Dim>}</Td><Td className="font-mono text-xs text-dim">{r.mac || "-"}</Td><Td>{machine(r)}</Td>
        </tr>
      ))}
    </Table>
    <div className="p-3 md:hidden"><Cards>
      {sort.sorted.map((r) => (
        <div key={r.key} className="rounded-2xl border border-line bg-card p-3.5 text-sm">
          <div className="flex items-start justify-between gap-2"><span className="min-w-0"><b className="block truncate">{r.name || r.ip}</b><Dim>{[r.ip, r.vendor].filter(Boolean).join(" · ")}</Dim></span><span className="flex shrink-0 items-center gap-1.5">{r.ping != null && <Ping ms={r.ping} />}<State up={r.up} /></span></div>
          <div className="mt-1.5">{machine(r)}</div>
        </div>
      ))}
    </Cards></div>
  </>;
}

/** The tab of the address, when it has rows; else the first that has some */
function tabOf(route: string, clients: Row[], devices: Row[]): Tab {
  const asked = route.split("/")[2];
  if (asked === "devices" && devices.length) return "devices";
  return clients.length ? "clients" : "devices";
}

/** The list of the tab, as it is asked for */
function Rows({ tab, flat, rows, onMachine }: Readonly<{ tab: Tab; flat: boolean; rows: Row[]; onMachine: OnMachine }>) {
  if (!rows.length) return <p className="px-4 py-6 text-sm text-muted">{tx("Rien pour ce filtre.")}</p>;
  if (tab === "devices") return <DeviceTable rows={rows} onMachine={onMachine} />;
  return flat ? <ClientTable rows={rows} onMachine={onMachine} /> : <ClientGroups rows={rows} onMachine={onMachine} />;
}

/** The sources that list neither clients nor devices; the box and UniFi have their own page */
function SourceCards({ cards }: Readonly<{ cards: ServiceStatus[] }>) {
  const alone = cards.filter((c) => !c.box && c.connector !== "unifi");
  if (!alone.length) return <Empty>{tx("Aucun client ni appareil lu pour l'instant.")}</Empty>;
  return <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">{alone.map((c) => <ServiceCard key={`${c.connector}/${c.name}`} s={c} />)}</div>;
}

/** The figures of the page, each one filtering the list it counts */
function Figures({ clients, devices, at, hours, on, pick }: Readonly<{
  clients: Row[]; devices: Row[]; at: string; hours: Period; on: (t: Tab, sel: Selected) => boolean; pick: (t: Tab, sel: Selected) => void;
}>) {
  const weak = clients.filter(isWeak).length, wifi = clients.filter((r) => r.kind === "wifi").length, up = devices.filter((r) => r.up).length, unfollowed = devices.filter((r) => r.up && !r.machine).length;
  const hist = useNetworkHistory(hours, at), now = Math.floor(Date.now() / 1000), first = (p: TilePoint) => p[1];
  return <>
    {clients.length > 0 && <HistoryTile n={clients.length} label={tx("Clients")} fact={tx("{0} wifi · {1} filaires", wifi, clients.length - wifi)} kind="curve" points={hist?.clients ?? null} hours={hours} now={now} figure={first} fmt={(p) => plural(p[1], "client")} goodHigh onClick={() => pick("clients", {})} pressed={on("clients", {})} />}
    {wifi > 0 && <StatTile n={weak} label={tx("Wi-Fi faible")} sub={tx("sous {0} dBm", WEAK_DBM)} tone={weak ? "warn" : "ok"} onClick={() => pick("clients", WEAK)} pressed={on("clients", WEAK)} />}
    {devices.length > 0 && <HistoryTile n={`${up}/${devices.length}`} label={tx("Appareils en ligne")} fact={tx("{0} hors ligne", devices.length - up)} kind="curve" dips={false} points={hist?.devices ?? null} hours={hours} now={now} figure={first} fmt={(p) => `${p[1]}/${p[2]}`} goodHigh onClick={() => pick("devices", OFFLINE)} pressed={on("devices", OFFLINE)} />}
    {devices.length > 0 && <StatTile n={unfollowed} label={tx("Pas suivis")} sub={tx("en ligne, sans machine")} onClick={() => pick("devices", UNFOLLOWED)} pressed={on("devices", UNFOLLOWED)} />}
  </>;
}

export function NetworkList({ snap, rows, cards, head, route, hours, alert, onMachine }: Readonly<{
  snap: Snapshot; rows: Row[]; cards: ServiceStatus[]; head: ReactNode; route: string; hours: Period; alert: boolean; onMachine: OnMachine;
}>) {
  const clients = useMemo(() => rows.filter((r) => r.kind === "wifi" || r.kind === "wired"), [rows]), devices = useMemo(() => rows.filter((r) => r.kind === "device"), [rows]);
  const weak = clients.filter(isWeak).length;
  const fc = useFilter(clients, CLIENT_FACETS, textOf, alert && weak ? WEAK : {}), fd = useFilter(devices, DEVICE_FACETS, textOf);
  const [flat, setFlat] = useStoredFlag("ms.network.clientsFlat", false);
  const tab = tabOf(route, clients, devices), f = tab === "clients" ? fc : fd;
  const shape = tab === "clients" && <><ChipButton on={!flat} label={tx("Par borne ou switch")} onClick={() => setFlat(false)} /><ChipButton on={flat} label={tx("Liste")} onClick={() => setFlat(true)} /></>;
  const filters = useListFilters(f, { placeholder: tab === "clients" ? tx("Nom, IP, MAC, borne ou switch…") : tx("Nom, IP, MAC, fabricant…"), menus: ["via", "vendor"], aside: shape });
  const pick = (t: Tab, sel: Selected) => {   // a tile: opens its tab on what it counts, a second click shows everything again
    const g = t === "clients" ? fc : fd;
    g.setQuery("");
    g.setSel(tab === t && sameSel(g.sel, sel) ? {} : sel);
    open(t);
  };
  const on = (t: Tab, sel: Selected) => tab === t && sameSel((t === "clients" ? fc : fd).sel, sel);
  const issues = networkIssues(rows, snap, cards, () => { fc.setQuery(""); fc.setSel(WEAK); open("clients"); });
  if (!clients.length && !devices.length)   // a source with neither (OPNsense, Tailscale…): its card is all there is to show
    return <PageFrame head={head} issues={issues}><SourceCards cards={cards} /></PageFrame>;
  return (
    <PageFrame head={head} issues={issues} figures={<Figures clients={clients} devices={devices} at={snap.data.generated} hours={hours} on={on} pick={pick} />}
      tabs={clients.length > 0 && devices.length > 0 && <ViewTabs label={tx("Équipements et appareils")} views={TABS} view={tab} dots={weak ? { clients: "warn" } : {}} marks={{ clients: <Count n={clients.length} tone="off" />, devices: <Count n={devices.length} tone="off" /> }} onPick={open} />}>
      <ListCard title={tab === "clients" ? tx("Clients") : tx("Appareils")} n={f.shown.length} tools={filters.tools} panel={filters.panel}><Rows tab={tab} flat={flat} rows={f.shown} onMachine={onMachine} /></ListCard>
    </PageFrame>
  );
}
