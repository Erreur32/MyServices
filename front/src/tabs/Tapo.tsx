// « Domotique › Tapo », on the common brand page: the consumption, then the plugs with their power and energy, and the other devices.
import { Lightbulb, Plug, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { Snapshot } from "../api";
import { BrandPage } from "../components/BrandPage";
import { NameCell } from "../components/PageFrame";
import { SparkLine } from "../components/SparkLine";
import { StatTile } from "../components/StatTile";
import { Badge, Empty, GradientFill, TableCard } from "../components/ui";
import { useSort } from "../lib/filter";
import { ipNum } from "../lib/format";
import { LOCALE, plural, tx } from "../lib/i18n";
import { tapoGroups, tapoIssues, tapoSummary, wifiBars } from "../lib/tapo";
import type { TapoDevice } from "../types";

const n = (v: number, digits = 0) => v.toLocaleString(LOCALE, { maximumFractionDigits: digits });
const energy = (wh: number | null | undefined, digits: number): string => (wh == null ? "-" : `${n(wh / 1000, digits)} kWh`);

function State({ d }: Readonly<{ d: TapoDevice }>) {
  if (!d.online) return <Badge tone="bad">{tx("Hors ligne")}</Badge>;
  if (d.error) return <Badge tone="bad" title={d.error}>{tx("Lecture impossible")}</Badge>;
  if (d.battery_low) return <Badge tone="warn">{tx("Pile faible")}</Badge>;
  if (d.on == null) return <Badge tone="ok">{tx("En ligne")}</Badge>;
  return <Badge tone={d.on ? "ok" : "off"}>{d.on ? tx("Allumée") : tx("Éteinte")}</Badge>;
}

/** The address, with the Wi-Fi signal in four bars */
function Address({ d }: Readonly<{ d: TapoDevice }>) {
  const bars = wifiBars(d.rssi);
  return (
    <span className="flex items-center gap-2 font-mono text-xs">{d.ip || "-"}
      {d.rssi != null && (
        <span className="inline-flex h-3.5 items-end gap-0.5" role="img" aria-label={tx("Signal Wi-Fi {0} dBm", d.rssi)} title={tx("Signal Wi-Fi {0} dBm", d.rssi)}>
          {[4, 7, 10, 14].map((h, i) => <i key={h} className={`w-[3px] rounded-[1px] ${i < bars ? "bg-link" : "bg-muted/25"}`} style={{ height: h }} />)}
        </span>
      )}
    </span>
  );
}

/** The power now, its bar on the same scale for every plug: `top` is the one that draws the most */
function Power({ d, top }: Readonly<{ d: TapoDevice; top: number }>) {
  if (d.power_w == null) return <span className="text-dim">-</span>;
  return (
    <span className="flex items-center gap-3" title={tx("Barre pleine : {0} W", n(top))}>
      <b className="w-16 shrink-0 text-right font-mono text-base tabular-nums">{n(d.power_w)} W</b>
      <span className="block h-3 flex-1 overflow-hidden rounded-full border border-line bg-bg2"><GradientFill pct={(100 * d.power_w) / top} /></span>
    </span>
  );
}

/** What a device other than a plug says: temperature, humidity, brightness */
const measuresOf = (d: TapoDevice): string => [d.temperature != null && `${n(d.temperature, 1)}°`, d.humidity != null && `${n(d.humidity)} %`, d.brightness != null && tx("luminosité {0} %", d.brightness)].filter(Boolean).join(" · ");

/** What a column of the tables sorts on: the devices in trouble first */
function tapoKey(d: TapoDevice, k: string): string | number {
  switch (k) {
    case "ip": return d.ip ? ipNum(d.ip) : -1;
    case "state": return Number(d.online && !d.error) + Number(!d.battery_low);
    case "power_w": case "today_wh": case "month_wh": case "peak_w": return d[k] ?? -1;
    default: return d.name.toLowerCase();
  }
}

const deviceCell = (d: TapoDevice, icon: LucideIcon) => <NameCell key="n" icon={icon} name={d.name} sub={[d.model, d.parent, d.fw && tx("micrologiciel {0}", d.fw.split(" ")[0])].filter(Boolean).join(" · ")} />;

const MIN_SCALE_W = 100;   // a few watts alone do not fill the bar

function Plugs({ list }: Readonly<{ list: TapoDevice[] }>) {
  const { sorted, ...sort } = useSort(list, tapoKey, "");
  const top = Math.max(MIN_SCALE_W, ...list.map((d) => d.power_w ?? 0));
  const cells = (d: TapoDevice): ReactNode[] => [
    deviceCell(d, Plug), <State key="s" d={d} />, <Power key="w" d={d} top={top} />,
    <SparkLine key="c" points={d.series} label={(lo, hi) => tx("Puissance de {0} sur 24 h : de {1} à {2} W", d.name, n(lo), n(hi))} />,
    energy(d.today_wh, 2), energy(d.month_wh, 1), d.peak_w == null ? "-" : `${n(d.peak_w)} W`, <Address key="a" d={d} />,
  ];
  return <TableCard title={tx("Prises connectées")} tone="info" zebra sort={sort} tableWidth="min-w-[960px]"
    cols={[{ label: tx("Prise"), k: "name", className: "w-[18%]" }, { label: tx("État"), k: "state", className: "w-28" }, { label: tx("Puissance"), k: "power_w", className: "w-[26%]" }, { label: tx("Courbe 24 h"), className: "w-[16%]" },
      { label: tx("Aujourd'hui"), k: "today_wh", className: "w-28" }, { label: tx("Ce mois"), k: "month_wh", className: "w-28" }, { label: tx("Maximum 24 h"), k: "peak_w", className: "w-24" }, { label: tx("Adresse"), k: "ip", className: "w-44" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((d) => d.id)} />;
}

function Others({ list }: Readonly<{ list: TapoDevice[] }>) {
  const { sorted, ...sort } = useSort(list, tapoKey, "");
  return <TableCard title={tx("Autres appareils")} tone="info" zebra sort={sort} tableWidth="min-w-[640px]"
    cols={[{ label: tx("Appareil"), k: "name", className: "w-[36%]" }, { label: tx("État"), k: "state", className: "w-32" }, { label: tx("Mesures") }, { label: tx("Adresse"), k: "ip", className: "w-44" }]}
    rows={sorted.map((d) => [deviceCell(d, Lightbulb), <State key="s" d={d} />, measuresOf(d) || "-", <Address key="a" d={d} />])} rowKeys={sorted.map((d) => d.id)} />;
}

export function Tapo({ snap, part = "" }: Readonly<{ snap: Snapshot; part?: string }>) {
  const s = tapoSummary(snap)!, g = tapoGroups(snap), lit = g.plugs.filter((d) => d.on && d.power_w != null).length;
  return (
    <BrandPage snap={snap} name="Tapo" logo="tapo" connector="tapo" base="domotique/tapo" part={part} devices={g.home.length} cameras={g.cameras.length} issues={tapoIssues(snap)}
      figures={g.plugs.length > 0 && <>
        {s.watts !== null && <StatTile n={`${n(s.watts)} W`} label={tx("Consommation maintenant")} sub={plural(lit, "prise allumée", "prises allumées")} />}
        {s.today_kwh !== null && <StatTile n={`${n(s.today_kwh, 2)} kWh`} label={tx("Aujourd'hui")} sub={tx("depuis minuit")} />}
        {s.month_kwh !== null && <StatTile n={`${n(s.month_kwh, 1)} kWh`} label={tx("Ce mois")} sub={tx("depuis le 1er")} />}
      </>}
      tabs={[
        { id: "plugs", label: tx("Prises"), icon: Plug, n: g.plugs.length, body: () => <Plugs list={g.plugs} /> },
        { id: "others", label: tx("Autres appareils"), icon: Lightbulb, n: g.others.length, body: () => <Others list={g.others} /> },
      ]}
      empty={<Empty>{tx("Aucun appareil Tapo lu pour le moment.")}</Empty>} />
  );
}
