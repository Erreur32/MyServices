// Network › Internet box: one sheet per box. At the top which box it is (photo or logo, brand, model), its state and its rates; then a strip of
// facts, the curves, and a card per subject for what is not said above. Whatever was not read has no line. A Freebox read through MynetworK also gives its fibre, Wi-Fi, disk and VMs.
import type { ReactNode } from "react";
import { Gauge, HardDrive, Layers, Network as NetworkIcon, Router, Thermometer, Wifi } from "lucide-react";
import { DetailRow, DetailSection } from "../components/DetailSection";
import { useNetworkHistory } from "../components/HistoryTile";
import { PeriodSwitch } from "../components/PeriodSwitch";
import { RateChart } from "../components/RateChart";
import { Badge, Dim, GradientFill } from "../components/ui";
import { appIcon, modelIcon } from "../lib/appIcons";
import { boxBrand, boxFacts, boxRate, boxState, currentRates, lineShare } from "../lib/box";
import { bytes } from "../lib/format";
import { tx } from "../lib/i18n";
import type { Period, TilePoint } from "../lib/tileHistory";
import type { BoxReading, FreeboxInfo, NetworkConnector, ServiceStatus } from "../types";
import { DriveStatus, FreeboxFibreSection, FreeboxNetwork, FreeboxVmSection, FreeboxWifi } from "./Machines";

const COLORS = { down: "rgb(var(--link))", up: "rgb(var(--apache))" };
/** What the sheet already says from the box's own fields: the other facts of a card get a section of their own */
const SAID = ["Ligne", "Débit actuel", "Débit max", "Connectée depuis", "Mise à jour", "Appareils", "Appareils actifs", "Wi-Fi", "Température", "Température max"];
/** What the cards of a Freebox say in full */
const SAID_FREEBOX = ["Allumée depuis", "Ventilateur", "Stockage", "Fibre", "Machines virtuelles"];
const TONE_CLASS: Record<string, string> = { bad: "text-bad", warn: "text-warn" };

/** A direction at the top of the sheet: the rate in use in large, the line's own rate, and the share in use */
function Rate({ label, text, rate, max, color }: Readonly<{ label: string; text?: string; rate: number | null; max: number | null; color: string }>) {
  const pct = lineShare(rate, max), top = boxRate(max);
  if (!text && !top) return null;
  return (
    <div>
      <div className="flex items-baseline gap-3 whitespace-nowrap">
        <span className="w-24 text-sm text-muted">{label}</span><b className="font-mono text-2xl leading-tight">{text ?? "-"}</b>{top && <span className="ml-auto text-sm text-dim">/ {top}</span>}
      </div>
      {pct != null && <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-bg2" title={tx("Part de la capacité de la ligne utilisée en ce moment")}><span className="block h-full rounded-full" style={{ width: `${Math.max(1.5, pct)}%`, background: color }} /></div>}
    </div>
  );
}

function Hero({ c, b, publicIp, uptime }: Readonly<{ c: ServiceStatus; b: BoxReading; publicIp: string | null; uptime?: number }>) {
  const state = boxState(b), brand = boxBrand(c.connector, b.model), logo = appIcon([brand ?? "", c.label]), picture = modelIcon(b.model) ?? logo;
  const [down, up] = currentRates(b), facts = boxFacts(b, publicIp, uptime);
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-card shadow-sm">
      <div className="grid items-center gap-x-7 gap-y-5 p-5 sm:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="grid h-40 place-items-center rounded-xl border border-line/60 bg-gradient-to-b from-field/70 to-bg">
          {picture ? <img src={picture} alt={b.model ?? c.label} className="max-h-28 w-36 object-contain drop-shadow-lg" /> : <Router size={72} strokeWidth={1.2} aria-hidden className="text-link" />}
        </div>
        <div className="min-w-0">
          {brand && <div className="mb-1 flex items-center gap-2 font-semibold text-muted">{logo && <img src={logo} alt="" className="size-5 object-contain" />}{brand}</div>}
          <h2 className="truncate text-2xl font-bold leading-tight" title={b.model ?? c.name}>{b.model ?? c.name}</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {state && <Badge tone={state.tone}><i className="inline-block size-2 rounded-full bg-current" />{state.label}</Badge>}
            {c.stale && <Badge tone="warn">{tx("Périmé")}</Badge>}
          </div>
          <div className="mt-2 text-xs"><Dim>{c.label}</Dim></div>
        </div>
        <div className="flex flex-col gap-4 sm:col-span-2 xl:col-span-1">
          <Rate label={tx("Descendant")} text={down} rate={b.down_bps} max={b.line_down_bps} color={COLORS.down} />
          <Rate label={tx("Montant")} text={up} rate={b.up_bps} max={b.line_up_bps} color={COLORS.up} />
          {b.connected === false && <p className="text-sm text-muted">{tx("La ligne est coupée : pas de débit en ce moment.")}</p>}
        </div>
      </div>
      {facts.length > 0 && (
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-px border-t border-line bg-line/60">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0 bg-card px-4 py-2.5">
              <dt className="truncate text-xs text-muted">{f.label}</dt>
              <dd className={`truncate font-mono font-semibold ${f.tone ? TONE_CLASS[f.tone] : ""}`} title={f.value}>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Every sensor and fan: the strip at the top only gives the hottest */
function HeatSection({ sys }: Readonly<{ sys?: FreeboxInfo["system"] }>) {
  const sensors = sys?.sensors ?? [], fans = sys?.fans ?? [];
  if (!sensors.length && !fans.length) return null;
  return (
    <DetailSection icon={Thermometer} title={tx("Températures et ventilateurs")} tone="link">
      {sensors.map((s) => <DetailRow key={s.id ?? s.name} k={s.name ?? s.id ?? tx("Température")}><span className="font-mono">{Math.round(s.value)} °C</span></DetailRow>)}
      {fans.map((f) => <DetailRow key={f.id ?? f.name} k={f.name ?? tx("Ventilateur")}><span className="font-mono">{Math.round(f.value)} {tx("tr/min")}</span></DetailRow>)}
    </DetailSection>
  );
}

function StorageSection({ storage }: Readonly<{ storage: NonNullable<FreeboxInfo["storage"]> }>) {
  if (!storage.disks.length && !storage.partitions.length) return null;
  return (
    <DetailSection icon={HardDrive} title={tx("Stockage")} tone="link">
      {storage.disks.map((d, i) => <DetailRow key={`${d.model}/${i}`} k={tx("Disque")}><DriveStatus d={d} /></DetailRow>)}
      {storage.partitions.map((p, i) => (
        <DetailRow key={`${p.label}/${i}`} k={p.label ?? tx("Disque")}>
          {p.used_pct != null && <><span className="font-mono">{Math.round(p.used_pct)} %</span><span className="block h-1.5 w-24 overflow-hidden rounded-full bg-bg2"><GradientFill pct={p.used_pct} /></span></>}
          {p.free_bytes != null && <Dim>{tx("{0} libres", bytes(p.free_bytes))}</Dim>}
        </DetailRow>
      ))}
    </DetailSection>
  );
}

/** What only a Freebox gives (through MynetworK): a card per subject, none for what it did not send */
function FreeboxCards({ fb }: Readonly<{ fb: FreeboxInfo }>) {
  return <>
    <FreeboxFibreSection fb={fb} />
    <HeatSection sys={fb.system} />
    {(fb.dhcp || fb.system?.lan_ip) && (
      <DetailSection icon={NetworkIcon} title={tx("Réseau local")} tone="link">
        <DetailRow k={tx("Adresse de la box")}>{fb.system?.lan_ip ? <span className="font-mono">{fb.system.lan_ip}</span> : undefined}</DetailRow>
        <FreeboxNetwork dhcp={fb.dhcp} />
        <DetailRow k={tx("Appareils connus")}>{fb.hosts ?? undefined}</DetailRow>
      </DetailSection>
    )}
    {fb.wifi && <DetailSection icon={Wifi} title={tx("Wi-Fi")} tone="link"><FreeboxWifi wifi={fb.wifi} /></DetailSection>}
    {fb.storage && <StorageSection storage={fb.storage} />}
    {(fb.vms || fb.vm_system) && <FreeboxVmSection fb={fb} />}
  </>;
}

function MoreSection({ c, freebox }: Readonly<{ c: ServiceStatus; freebox: boolean }>) {
  const said = new Set(freebox ? [...SAID, ...SAID_FREEBOX] : SAID), more = (c.facts ?? []).filter((f) => !said.has(f.label));
  if (!more.length) return null;
  return (
    <DetailSection icon={Layers} title={tx("Autres relevés")} tone="link">
      {more.map((f) => <DetailRow key={f.label} k={f.label}><span className={f.tone ? TONE_CLASS[f.tone] : undefined}>{f.value}</span></DetailRow>)}
    </DetailSection>
  );
}

/** The curves of a box, with the period next to them; nothing before the first readings */
function Curves({ bw, hours, setHours }: Readonly<{ bw: { down?: TilePoint[]; up?: TilePoint[] }; hours: Period; setHours: (p: Period) => void }>) {
  if (!bw.down?.length && !bw.up?.length) return null;
  const series = [{ id: "down", label: tx("Descendant"), color: COLORS.down, points: bw.down ?? [] }, { id: "up", label: tx("Montant"), color: COLORS.up, points: bw.up ?? [] }];
  return (
    <section className="overflow-hidden rounded-xl border border-line bg-card shadow-sm">
      <header className="flex flex-wrap items-center gap-2 border-b border-line/60 bg-bg px-3 py-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold"><Gauge size={16} aria-hidden className="text-link" />{tx("Débits")}</h3>
        <span className="ml-auto"><PeriodSwitch value={hours} onChange={setHours} /></span>
      </header>
      <div className="p-3"><RateChart series={series} hours={hours} now={Math.floor(Date.now() / 1000)} /></div>
    </section>
  );
}

function BoxSheet({ c, b, fb, curves }: Readonly<{ c: ServiceStatus; b: BoxReading; fb?: FreeboxInfo; curves: ReactNode }>) {
  return (
    <section className="flex flex-col gap-3" aria-label={b.model ?? c.label}>
      <Hero c={c} b={b} publicIp={b.public_ip ?? fb?.connection?.ipv4 ?? null} uptime={fb?.system?.uptime} />
      {curves}
      <div className="gap-x-3 lg:columns-2 2xl:columns-3">
        {fb && <FreeboxCards fb={fb} />}
        <MoreSection c={c} freebox={!!fb} />
      </div>
    </section>
  );
}

export function NetworkBox({ cards, network = [], stamp, hours, setHours }: Readonly<{ cards: ServiceStatus[]; network?: NetworkConnector[]; stamp: string; hours: Period; setHours: (p: Period) => void }>) {
  const bw = useNetworkHistory(hours, stamp)?.bw;
  const curved = cards.find((c) => c.connector !== "freebox");   // the box connectors share one series of curves, the Freebox has its own
  const curvesOf = (c: ServiceStatus) => {
    if (c.connector === "freebox") return { down: bw?.["fbx.down"], up: bw?.["fbx.up"] };
    return c === curved ? { down: bw?.["box.down"], up: bw?.["box.up"] } : {};
  };
  const freeboxOf = (c: ServiceStatus) => (c.connector === "freebox" ? network.find((n) => n.freebox && n.name === c.name)?.freebox ?? undefined : undefined);
  return (
    <div className="flex flex-col gap-8">
      {cards.map((c) => c.box && <BoxSheet key={c.instance ?? c.name} c={c} b={c.box} fb={freeboxOf(c)} curves={<Curves bw={curvesOf(c)} hours={hours} setHours={setHours} />} />)}
    </div>
  );
}
