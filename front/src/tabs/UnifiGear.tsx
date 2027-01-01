// The first tab of Network › UniFi: one line per device, in the order of the cabling (the gateway, then under each device what is plugged into it).
// The « Cards » tab draws the same devices port by port; what is wrong with a port or a cable is told by the diagnostic.
import { CornerDownRight } from "lucide-react";
import { useMemo } from "react";
import type { Snapshot } from "../api";
import { Badge, Dim, Empty, TableCard } from "../components/ui";
import { appIcon, modelIcon } from "../lib/appIcons";
import { useSort } from "../lib/filter";
import { dur } from "../lib/format";
import { plural, tx } from "../lib/i18n";
import { unifiDevices, unifiSystem, withSystem } from "../lib/unifi";
import { useCardsDoc } from "../lib/unifiCardsDoc";
import { gearTree, linkSpeed, type GearRow } from "../lib/unifiGear";
import { createMynetworkHass } from "../vendor/unifi-device-card/mynetwork-adapter";

const BUSY = 90;   // %, as in the diagnostic
const watts = (n: number): string => `${n.toLocaleString(undefined, { maximumFractionDigits: 1 })} W`;

function keyOf(r: GearRow, k: string): string | number {
  switch (k) {
    case "uplink": return (r.uplink?.to ?? "").toLowerCase();
    case "load": return Math.max(r.cpu ?? -1, r.mem ?? -1);
    case "ports": return r.ports?.up ?? -1;
    case "version": return r.version;
    case "temp": case "poe": case "clients": case "uptime": return r[k] ?? -1;
    default: return r.place;
  }
}

/** The name, set in under the device it is plugged into while the list follows the cabling */
function Name({ r, depth }: Readonly<{ r: GearRow; depth: number }>) {
  const logo = modelIcon(r.model) ?? appIcon(["unifi"]);
  return (
    <span className="flex min-w-0 items-center gap-2" style={{ paddingLeft: `${depth * 1.25}rem` }}>
      {depth > 0 && <CornerDownRight size={14} className="shrink-0 text-dim" aria-hidden />}
      {logo && <img src={logo} alt="" className="h-5 w-5 shrink-0 object-contain" />}
      <span className="min-w-0"><b className="block truncate font-semibold" title={r.name}>{r.name}</b><span className="block truncate text-xs text-dim">{r.model}</span></span>
      {!r.up && <Badge tone="bad">{tx("hors ligne")}</Badge>}
    </span>
  );
}

function Uplink({ u }: Readonly<{ u: GearRow["uplink"] }>) {
  if (!u) return <Dim>-</Dim>;
  const how = [u.radio ? tx("par radio") : u.port != null && tx("port {0}", u.port), u.speed && linkSpeed(u.speed)].filter(Boolean).join(" · "), to = u.to ?? tx("Internet");
  return <><span className="block truncate" title={to}>{to}</span><span className="block truncate text-xs text-dim">{how}</span></>;
}

const Percent = ({ label, value }: Readonly<{ label: string; value: number | null }>) => (
  <span className="block whitespace-nowrap text-xs tabular-nums"><Dim>{label}</Dim> <b className={value != null && value >= BUSY ? "text-warn" : "font-semibold"}>{value == null ? "-" : `${Math.round(value)} %`}</b></span>
);

const Version = ({ r }: Readonly<{ r: GearRow }>) => (
  <span className="text-xs"><span className="block truncate font-mono" title={r.version}>{r.version || "-"}</span>{r.update != null && <Badge tone="warn">{r.update ? `→ ${r.update}` : tx("mise à jour")}</Badge>}</span>
);

export function GearTable({ rows }: Readonly<{ rows: GearRow[] }>) {
  const { sorted, ...sort } = useSort(rows, keyOf, "tree"), tree = sort.key === "tree" && sort.asc;
  const withTemp = rows.some((r) => r.temp != null), withPoe = rows.some((r) => r.poe != null);   // a column nobody fills is left out
  const cell = (v: string | null) => (v == null ? <Dim>-</Dim> : <span className="whitespace-nowrap tabular-nums">{v}</span>);
  return (
    <TableCard zebra title={tx("Équipements")} tone="info" count={rows.length} sort={sort} tableWidth="min-w-[1040px]" rowKeys={sorted.map((r) => r.id)}
      cols={[{ label: tx("Équipement"), k: "tree", className: "w-[24%]" }, { label: tx("Relié à"), k: "uplink", className: "w-[17%]" }, { label: tx("Charge"), k: "load" },
        ...(withTemp ? [{ label: tx("Temp."), k: "temp" }] : []), { label: tx("Ports"), k: "ports" }, ...(withPoe ? [{ label: "PoE", k: "poe" }] : []),
        { label: tx("Clients"), k: "clients" }, { label: tx("Allumé depuis"), k: "uptime", className: "w-[13%]" }, { label: tx("Version"), k: "version", className: "w-[13%]" }]}
      rows={sorted.map((r) => [
        <Name key="n" r={r} depth={tree ? r.depth : 0} />, <Uplink key="u" u={r.uplink} />,
        <div key="l"><Percent label={tx("proc.")} value={r.cpu} /><Percent label={tx("mém.")} value={r.mem} /></div>,
        ...(withTemp ? [cell(r.temp == null ? null : `${Math.round(r.temp)} °C`)] : []),
        <span key="p" title={r.ports ? plural(r.ports.total - r.ports.up, "port libre", "ports libres") : undefined}>{cell(r.ports && `${r.ports.up} / ${r.ports.total}`)}</span>,
        ...(withPoe ? [cell(r.poe == null ? null : watts(r.poe))] : []),
        cell(r.clients == null ? null : String(r.clients)), cell(r.uptime == null ? null : dur(r.uptime)), <Version key="v" r={r} />,
      ])}
      footer={<>{tx("Ports lents, câbles et erreurs :")} <a href="#network/diagnostic" className="font-semibold text-link hover:underline">{tx("Diagnostic")}</a></>} />
  );
}

export function UnifiGear({ snap }: Readonly<{ snap: Snapshot }>) {
  const { doc, failed } = useCardsDoc();
  const rows = useMemo(() => {
    const net = snap.data.network ?? [], sys = unifiSystem(net), raw = doc?.devices ?? [];
    return gearTree(raw, createMynetworkHass(raw).devices, unifiDevices(net).map((d) => withSystem(d, sys)));
  }, [doc, snap.data.network]);
  if (!doc) return failed ? <Empty>{tx("Lecture des équipements impossible pour l'instant.")}</Empty> : null;
  if (!rows.length) return <Empty>{doc.error || tx("Aucun équipement UniFi lisible : il faut MynetworK 0.11.1 ou plus relié à UniFi (ou le contrôleur UniFi lu directement).")}</Empty>;
  return <GearTable rows={rows} />;
}
