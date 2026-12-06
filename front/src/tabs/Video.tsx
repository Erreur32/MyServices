// « Vidéo et caméras »: what the camera recorders, stream relays and live broadcasts contain (cameras, streams, recordings), from the video
// connectors. No probe and no form of its own: the state is the one of Services, and every card and row leads to the page of its service.
// The picture of a camera is shown with its tile (read at that moment, never kept); its live feed starts on a click. Five sub-pages of the side menu:
// #stream/overview, cameras, flows, recordings, frigate.
import { BarChart3, Camera, Clock, Cpu, Film, HardDrive, ImageOff, Play, Radio, RefreshCw, ScanEye, Square, Video as VideoIcon, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ROOT, type Snapshot } from "../api";
import { useSort } from "../lib/filter";
import { bytes, hm } from "../lib/format";
import { pictureReason, pictureText } from "../lib/picture";
import { byCount, plural, tx } from "../lib/i18n";
import { sinceText } from "../lib/last24h";
import { usePageView } from "../lib/route";
import { cameraPlace, type CameraPlace, SLOW_DETECTOR_MS, STORAGE_FULL, streamAlerts, streamCameras, streamCards, streamFigures, streamDetectors, streamFlows, streamHourly, streamRecent, streamStorage, type CameraRow, type FlowRow, type StreamCard, type StreamRole } from "../lib/video";
import { Badge, Chip, Dim, Empty, GradientFill, Td, Th } from "../components/ui";
import { Dot } from "../components/marks";
import { FoldPanel } from "../components/FoldPanel";
import { FamilyCard, WatchPanel } from "../components/FamilyCards";
import { HeadTags } from "../components/HeadTags";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { appIcon } from "../lib/appIcons";
import { InfoNote } from "../components/InfoNote";
import { StatTile } from "../components/StatTile";
import { FrigateStats } from "./FrigateStats";

const VIEWS = ["overview", "cameras", "flows", "recordings", "frigate"] as const;
const ROLE: Record<StreamRole, string> = { nvr: tx("enregistreur"), relay: tx("relais"), live: tx("direct"), other: tx("autre") };
function yesNo(v?: boolean | null): string {
  if (v == null) return "-";
  return v ? tx("oui") : tx("non");
}

export function Video({ snap, route }: Readonly<{ snap: Snapshot; route: string }>) {
  const view = usePageView(route, "stream", VIEWS, "overview");
  const cards = useMemo(() => streamCards(snap), [snap]);
  const cams = useMemo(() => streamCameras(cards), [cards]);
  const admin = snap.me.role === "admin";
  const read = [...new Set(cards.filter((c) => !c.unread && c.conn?.ok).map((c) => c.conn!.label))];
  const unread = [...new Set(cards.filter((c) => c.unread).map((c) => c.title))];
  const machines = new Set(cards.map((c) => c.machine).filter(Boolean)).size;
  return (
    <div className="flex flex-col gap-4 py-4">
      <PageHead icon={VideoIcon} logo={view === "frigate" ? appIcon(["frigate"]) : null} title={view === "frigate" ? "Frigate" : tx("Vidéo et caméras")} tags={<HeadTags counts={[tx("{0} services", cards.length), tx("{0} machines", machines)]} sources={read} others={unread} at={snap.data.generated} />} actions={admin && <ConnectorsLink {...(view === "frigate" ? { types: ["frigate"] } : { category: "Stream" })} />} />
      {!cards.length && <Empty>{tx("Aucun service vidéo pour l'instant : un service de catégorie « Stream » dans Services, ou un connecteur vidéo (Frigate, Shinobi, go2rtc, MediaMTX, Owncast), fait apparaître cette page.")}</Empty>}
      {cards.length > 0 && view === "overview" && <Overview cards={cards} cams={cams} admin={admin} at={snap.data.generated} />}
      {cards.length > 0 && view === "cameras" && <Cameras cams={cams} cards={cards} />}
      {cards.length > 0 && view === "flows" && <Flows cards={cards} />}
      {cards.length > 0 && view === "recordings" && <Recordings cards={cards} cams={cams} />}
      {cards.length > 0 && view === "frigate" && <FrigateStats statuses={snap.data.services_status ?? []} />}
    </div>
  );
}

const barColor = (n: number, peak: boolean): string => {
  if (n === 0) return "bg-line";
  return peak ? "bg-warn" : "bg-link";
};

function HourlyPanel({ hourly, peak, hourOf }: Readonly<{ hourly: number[]; peak: number; hourOf: (i: number) => number }>) {
  return (
    <Panel icon={BarChart3} title={tx("Événements des 24 dernières heures")} aside={tx("par heure")}>
      <div className="grid h-28 grid-cols-[repeat(24,minmax(0,1fr))] items-end gap-[3px] border-b border-line" role="img" aria-label={tx("Histogramme des événements par heure")}>
        {hourly.map((n, i) => <i key={hourOf(i)} title={tx("{0} h : {1}", hourOf(i), plural(n, "événement"))} className={`block min-h-[2px] rounded-t-sm ${barColor(n, i === peak)}`} style={{ height: `${Math.max(2, (100 * n) / Math.max(1, hourly[peak]))}%` }} />)}
      </div>
      <div className="grid grid-cols-[repeat(24,minmax(0,1fr))] gap-[3px] text-center text-[10px] tabular-nums text-dim" aria-hidden>
        {hourly.map((_, i) => <span key={hourOf(i)} className={i % 4 === 0 ? "" : "invisible"}>{hourOf(i)}</span>)}
      </div>
    </Panel>
  );
}

function ObjectsPanel({ labels }: Readonly<{ labels: [string, number][] }>) {
  const top = labels[0][1];
  return (
    <Panel icon={ScanEye} title={tx("Objets détectés")} aside="24 h">
      <ul className="flex flex-col gap-2">
        {labels.slice(0, 6).map(([k, n]) => (
          <li key={k} className="grid grid-cols-[5.5rem_minmax(0,1fr)_2.5rem] items-center gap-2 text-sm">
            <span className="truncate">{k}</span><span className="h-2 overflow-hidden rounded-full bg-bg2"><GradientFill pct={(100 * n) / top} /></span><span className="text-right font-mono text-xs tabular-nums">{n}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Whether a camera detects, in words and colour */
function detection(c: CameraRow): [string, string] {
  if (c.up === false) return [tx("muette"), "text-bad"];
  return c.detect ? [tx("active"), "text-ok"] : [tx("coupée"), "text-muted"];
}

function DetectionPanel({ cams, now }: Readonly<{ cams: CameraRow[]; now: number }>) {
  const maxEv = Math.max(1, ...cams.map((c) => c.events ?? 0));
  return (
    <Panel icon={Camera} title={tx("Détection par caméra")} aside={<a href="#stream/cameras" className="text-link hover:underline">{tx("Toutes les caméras")} ›</a>}>
      <div className="overflow-x-auto"><table className="w-full border-collapse text-sm">
        <thead><tr><Th>{tx("Caméra")}</Th><Th>{tx("Détection")}</Th><Th className="text-right">{tx("Images/s")}</Th><Th>{tx("Événements 24 h")}</Th><Th>{tx("Objets")}</Th><Th>{tx("Dernier")}</Th></tr></thead>
        <tbody className="[&>tr]:border-b [&>tr]:border-line/60 [&>tr:nth-child(even)]:bg-bg/50">
          {[...cams].sort((a, b) => (b.events ?? 0) - (a.events ?? 0)).map((c) => {
            const [state, color] = detection(c);
            return (
              <tr key={c.key}>
                <Td className="font-semibold"><span className="inline-flex items-center gap-1.5"><Dot tone={camTone(c)} />{c.name}</span></Td>
                <Td className={color}>{state}</Td>
                <Td className="text-right tabular-nums">{c.fps != null ? Math.round(c.fps * 10) / 10 : "-"}</Td>
                <Td><span className="inline-flex items-center gap-2"><span className="h-1.5 w-[70px] overflow-hidden rounded-full bg-bg2"><GradientFill pct={(100 * (c.events ?? 0)) / maxEv} /></span><span className="tabular-nums">{c.events ?? "-"}</span></span></Td>
                <Td>{Object.entries(c.labels ?? {}).map(([k, n]) => <Badge key={k} tone="off" outline>{k} {n}</Badge>)}{!Object.keys(c.labels ?? {}).length && <Dim>{tx("aucun")}</Dim>}</Td>
                <Td className="whitespace-nowrap">{c.last ? sinceText(c.last * 1000, now) : "-"}</Td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
    </Panel>
  );
}

function RecentPanel({ recent }: Readonly<{ recent: ReturnType<typeof streamRecent> }>) {
  return (
    <Panel icon={Clock} title={tx("Derniers événements")} aside={tx("les {0} plus récents", recent.length)}>
      <ul className="flex flex-col gap-1.5 text-sm">
        {recent.map((e) => <li key={`${e.t}/${e.camera}/${e.label}`} className="grid grid-cols-[3.2rem_minmax(0,1fr)] gap-2"><time className="font-mono text-xs text-dim">{hm(e.t * 1000)}</time><span className="truncate">{e.label} · <b>{e.camera}</b></span></li>)}
      </ul>
      <Dim>{tx("Les images ne sont pas gardées : seuls l'objet, la caméra et l'heure sont montrés.")}</Dim>
    </Panel>
  );
}

function DetectorsPanel({ detectors, frigate }: Readonly<{ detectors: ReturnType<typeof streamDetectors>; frigate: boolean }>) {
  return (
    <Panel icon={Cpu} title={tx("Détecteurs")} aside={frigate ? <a href="#stream/frigate" className="text-link hover:underline">{tx("Page Frigate")} ›</a> : undefined}>
      <ul className="flex flex-col gap-2">
        {detectors.map((d) => (
          <li key={`${d.by}/${d.name}`}>
            <div className="flex items-baseline justify-between gap-3"><b>{d.name}</b><span className={`font-mono text-lg font-bold ${(d.ms ?? 0) > SLOW_DETECTOR_MS ? "text-warn" : ""}`}>{d.ms == null ? "-" : `${d.ms.toFixed(0)} ms`}</span></div>
            {d.cpu != null && <div className="text-sm text-muted">{tx("processeur {0} %", d.cpu.toFixed(1))}</div>}
          </li>
        ))}
      </ul>
      <Dim>{tx("Alerte au-dessus de {0} ms de temps d'inférence.", SLOW_DETECTOR_MS)}</Dim>
    </Panel>
  );
}

function Overview({ cards, cams, admin, at }: Readonly<{ cards: StreamCard[]; cams: CameraRow[]; admin: boolean; at: string }>) {
  const f = streamFigures(cards, cams);
  const hourly = streamHourly(cards), recent = streamRecent(cards), detectors = streamDetectors(cards);
  const labels = Object.entries(f.labels).sort((a, b) => b[1] - a[1]);
  const silent = f.cameras - f.filming, nvr = cards.some((c) => c.role === "nvr");   // a tile only for what is read: a relay alone (go2rtc, MediaMTX) records and detects nothing
  const slowest = Math.max(0, ...cards.map((c) => c.conn?.stream?.detector_ms ?? 0));
  const peak = hourly ? hourly.indexOf(Math.max(...hourly)) : -1;
  const stamp = Date.parse(at) || Date.now();
  const hourOf = (i: number) => new Date(stamp - (23 - i) * 3_600_000).getHours();   // bin 23 is the hour just gone
  const last = recent[0];
  const now = Date.now();
  const watched = cams.filter((c) => c.detect || (c.events ?? 0) > 0);
  const side = labels.length > 0 || recent.length > 0 || detectors.length > 0;   // nothing to its right: the main column takes the whole width
  return (
    <>
      <div className="flex gap-2.5 overflow-x-auto pb-1">
        {f.cameras > 0 && <StatTile n={`${f.filming}/${f.cameras}`} label={tx("Caméras qui filment")} tone={f.filming < f.cameras ? "warn" : undefined} sub={filmingSub(f.cameras, silent)} />}
        {nvr && <StatTile n={f.detecting} label={tx("En détection")} sub={slowest ? tx("détecteur {0} ms", Math.round(slowest)) : tx("{0} enregistrent", f.recording)} tone={slowest > SLOW_DETECTOR_MS ? "warn" : undefined} />}
        {f.events != null && <StatTile n={f.events} label={tx("Événements 24 h")} sub={hourly && peak >= 0 && hourly[peak] > 0 ? tx("pic à {0} h : {1}", hourOf(peak), hourly[peak]) : undefined} />}
        {last && <StatTile n={sinceText(last.t * 1000, now)} label={tx("Dernier événement")} sub={`${last.label} · ${last.camera}`} />}
        {f.fullest && <StatTile n={`${f.fullest.pct} %`} label={tx("Stockage")} tone={f.fullest.pct >= STORAGE_FULL ? "warn" : undefined} sub={f.fullest.card.title} />}
      </div>
      <WatchPanel id="stream-watch" lines={streamAlerts(cards)} admin={admin} />
      <div className="grid items-start gap-3 xl:grid-cols-3">
        <div className={`flex min-w-0 flex-col gap-3 ${side ? "xl:col-span-2" : "xl:col-span-3"}`}>
          {hourly && <HourlyPanel hourly={hourly} peak={peak} hourOf={hourOf} />}
          {watched.length > 0 && <DetectionPanel cams={watched} now={now} />}
          <div className={`grid gap-3 md:grid-cols-2 ${side ? "" : "xl:grid-cols-3"}`}>
            {cards.map((c) => <ServiceCard key={c.key} c={c} admin={admin} wide={cards.length === 1} />)}
          </div>
        </div>
        {side && <div className="flex min-w-0 flex-col gap-3">
          {labels.length > 0 && <ObjectsPanel labels={labels} />}
          {recent.length > 0 && <RecentPanel recent={recent} />}
          {detectors.length > 0 && <DetectorsPanel detectors={detectors} frigate={cards.some((c) => c.conn?.frigate)} />}
        </div>}
      </div>
      <Dim>{tx("Tri : ce qui demande un œil d'abord, puis enregistreurs, relais, directs. Bordure en pointillés : service connu de Services dont le contenu n'est pas lu.")}</Dim>
    </>
  );
}

/** A block of the overview in the same frame as the Services page (dark header strip with icon and title, a note or link on its right) */
function Panel({ icon, title, aside, className = "", children }: Readonly<{ icon: LucideIcon; title: string; aside?: ReactNode; className?: string; children: ReactNode }>) {
  return (
    <div className={`min-w-0 ${className}`}>
      <FoldPanel id="stream-overview" icon={icon} title={title} pinned extra={aside && <span className="ml-auto text-xs font-normal text-dim">{aside}</span>}>
        <div className="flex flex-col gap-2.5">{children}</div>
      </FoldPanel>
    </div>
  );
}

/** The line under the filming tile: how many are silent, else all or none read */
function filmingSub(cameras: number, silent: number): string {
  if (silent) return plural(silent, "muette");
  return cameras ? tx("toutes") : tx("aucune lue");
}

/** The figures of a card, by role: only what was read, as many as its room allows */
function cardFacts(c: StreamCard, room: number): [string, string][] {
  const s = c.conn?.stream, out: [string, string][] = [];
  if (c.machine || c.ip) out.push([tx("Machine"), [c.machine, c.ip].filter(Boolean).join(" · ")]);
  if (c.version) out.push([tx("Version"), c.version]);
  if (c.unread || !s) return [...out, [tx("Contenu"), tx("non lu")]];
  if (s.cameras) {
    const up = s.cameras.filter((x) => x.up !== false).length, silent = s.cameras.filter((x) => x.up === false).map((x) => x.name);
    out.push([tx("Caméras"), tx("{0} actives sur {1}", up, s.cameras.length)]);
    if (silent.length) out.push([tx("Muettes"), silent.join(", ")]);
  }
  if (s.detector_ms != null) out.push([tx("Détecteur"), tx("{0} ms par image", Math.round(s.detector_ms))]);
  if (s.events != null) out.push([tx("Événements 24 h"), String(s.events)]);
  if (s.storage?.total) out.push([tx("Stockage"), tx("{0} sur {1}", bytes(s.storage.used), bytes(s.storage.total))]);
  if (s.streams) {
    out.push(
      [tx("Flux"), tx("{0} prêts sur {1}", s.streams.filter((x) => x.ready !== false).length, s.streams.length)],
      [tx("Lecteurs"), String(s.streams.reduce((t, x) => t + x.readers, 0))],
    );
  }
  if (s.live) out.push([tx("Direct"), s.live.online ? tx("à l'antenne, {0}", plural(s.live.viewers, "spectateur")) : tx("hors antenne")]);
  return out.slice(0, room);
}

function ServiceCard({ c, admin, wide }: Readonly<{ c: StreamCard; admin: boolean; wide: boolean }>) {
  const s = c.conn?.stream;
  return (
    <FamilyCard c={c} role={ROLE[c.role]} facts={cardFacts(c, wide ? 8 : 5)} icon={VideoIcon} admin={admin} wide={wide} links={<>
      {!c.unread && !!s?.cameras?.length && <a href="#stream/cameras" className="text-link hover:underline">{tx("Ses caméras")} ›</a>}
      {!c.unread && (!!s?.streams?.length || !!s?.live) && <a href="#stream/flows" className="text-link hover:underline">{tx("Ses flux")} ›</a>}
    </>} />
  );
}

const LIVE_MAX_S = 300;   // the server stops a live feed after this long (routes/services.py)

/** The picture of a camera, shown with its tile (read by the server at that moment, never kept: no-store), refreshed by the button only.
 *  The live feed starts on a click on the play button, stops with the cross, and by itself after LIVE_MAX_S. */
function Picture({ cam }: Readonly<{ cam: CameraRow }>) {
  const [at, setAt] = useState(() => Date.now());
  const [failed, setFailed] = useState<string | boolean>(false);   // a string: the reason the server gave
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!live) return;
    const t = setTimeout(() => setLive(false), LIVE_MAX_S * 1000);
    return () => clearTimeout(t);   // closing the picture closes the connection to the server
  }, [live]);
  const conn = cam.card.conn;
  if (!conn?.stream?.snapshot || cam.up === false) return null;
  const q = new URLSearchParams({ connector: conn.connector, name: conn.instance ?? conn.name, camera: cam.name, t: String(at) });
  const url = `${ROOT}api/v1/stream/${live ? "live" : "snapshot"}?${q}`;
  const fail = () => { setFailed(true); if (!live) pictureReason(url, setFailed); };
  const btn = "rounded-full bg-card/90 p-1.5 text-muted hover:text-txt";
  return (
    <div className="relative mt-2 overflow-hidden rounded-lg border border-line bg-bg2">
      {failed ? <div className="flex items-center gap-2 p-3 text-sm text-muted"><ImageOff size={14} className="shrink-0" aria-hidden />{pictureText(failed, live)}</div>
        : <img src={url} alt={live ? tx("Flux de la caméra {0}", cam.name) : tx("Image de la caméra {0}", cam.name)} loading="lazy" className="block w-full" onError={fail} />}
      <div className="absolute right-1.5 top-1.5 flex gap-1">
        {live
          ? <button type="button" onClick={() => { setLive(false); setFailed(false); setAt(Date.now()); }} aria-label={tx("Arrêter le flux")} title={tx("Arrêter le flux")} className={btn}><Square size={14} aria-hidden /></button>
          : <>
            <button type="button" onClick={() => { setFailed(false); setAt(Date.now()); }} aria-label={tx("Actualiser l'image")} title={tx("Actualiser l'image")} className={btn}><RefreshCw size={14} aria-hidden /></button>
            <button type="button" onClick={() => { setFailed(false); setLive(true); }} aria-label={tx("Lire le flux")} title={tx("Lire le flux en direct (5 minutes au plus)")} className={btn}><Play size={14} aria-hidden /></button>
          </>}
      </div>
    </div>
  );
}

function camTone(c: CameraRow): "bad" | "ok" | "off" {
  if (c.up === false) return "bad";
  return c.up ? "ok" : "off";
}

function camState(c: CameraRow): string {
  if (c.up === false) return tx("muette");
  return c.up ? tx("filme") : tx("arrêtée");
}

/** What a camera does, in one line: frame rate, detection, recording, last event */
function camWhat(c: CameraRow, now: number): string {
  return [c.fps != null && tx("{0} i/s", Math.round(c.fps)), c.detect && tx("détection"), c.record && tx("enregistrement"), c.last && sinceText(c.last * 1000, now)].filter(Boolean).join(" · ");
}

/** The sort key of a camera for a column of the table */
function camKey(c: CameraRow, k: string): string | number {
  switch (k) {
    case "fps": return c.fps ?? -1;
    case "events": return c.events ?? -1;
    case "last": return c.last ?? -1;
    case "up": return Number(c.up !== false);
    case "by": return c.card.title.toLowerCase();
    case "machine": return (c.card.machine ?? "").toLowerCase();
    case "place": return cameraPlace(c);
    default: return c.name.toLowerCase();
  }
}

/** Is a camera shown by the filter: "all", "silent" or the key of one recorder */
function camShown(c: CameraRow, f: string): boolean {
  if (f === "all") return true;
  if (f === "silent") return c.up === false;
  return c.card.key === f;
}

const PLACES = { int: tx("Intérieur"), ext: tx("Extérieur"), other: tx("Autre") };

function CameraTile({ c, now }: Readonly<{ c: CameraRow; now: number }>) {
  const what = camWhat(c, now);
  const logo = appIcon([c.card.title]);
  return (
    <article className="flex min-w-0 flex-col gap-1 rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
      <div className="flex items-center gap-2"><Dot tone={camTone(c)} /><b className="min-w-0 flex-1 truncate">{c.name}</b>{logo ? <img src={logo} alt={c.card.title} title={c.card.title} className="h-5 w-5 shrink-0" /> : <Badge tone="off" outline>{c.card.title}</Badge>}</div>
      <span className="text-sm text-muted">{PLACES[cameraPlace(c)]} · {camState(c)}{what && ` · ${what}`}</span>
      {c.relays.length > 0 && <Dim>{tx("relayée par {0}", c.relays.join(", "))}</Dim>}
      <Picture cam={c} />
    </article>
  );
}

function CameraLine({ c, now }: Readonly<{ c: CameraRow; now: number }>) {
  return (
    <tr className={c.card.serviceHash ? "cursor-pointer hover:bg-bg2" : ""} onClick={() => { if (c.card.serviceHash) location.hash = c.card.serviceHash; }}>
      <Td className="font-semibold">{c.name}</Td>
      <Td><span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Dot tone={camTone(c)} />{camState(c)}</span></Td>
      <Td>{PLACES[cameraPlace(c)]}</Td><Td>{c.card.title}</Td><Td>{c.card.machine ?? "-"}</Td>
      <Td className="text-right tabular-nums">{c.fps == null ? "-" : Math.round(c.fps)}</Td>
      <Td>{yesNo(c.detect)}</Td><Td>{yesNo(c.record)}</Td>
      <Td className="text-right tabular-nums">{c.events ?? "-"}</Td>
      <Td className="whitespace-nowrap">{c.last ? sinceText(c.last * 1000, now) : "-"}</Td>
      <Td>{c.relays.join(", ") || "-"}</Td>
    </tr>
  );
}

function CameraTable({ sort, now }: Readonly<{ sort: ReturnType<typeof useSort<CameraRow>>; now: number }>) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-card">
      <table className="w-full border-collapse text-sm">
        <thead><tr>
          <Th k="name" sort={sort}>{tx("Caméra")}</Th><Th k="up" sort={sort}>{tx("État")}</Th><Th k="place" sort={sort}>{tx("Emplacement")}</Th><Th k="by" sort={sort}>{tx("Marque ou enregistreur")}</Th><Th k="machine" sort={sort}>{tx("Machine")}</Th>
          <Th k="fps" sort={sort} className="text-right">{tx("Images/s")}</Th><Th k="detect" sort={sort}>{tx("Détection")}</Th><Th k="record" sort={sort}>{tx("Enregistrement")}</Th>
          <Th k="events" sort={sort} className="text-right">{tx("Événements 24 h")}</Th><Th k="last" sort={sort}>{tx("Dernier")}</Th><Th k="relays" sort={sort}>{tx("Relayée par")}</Th>
        </tr></thead>
        <tbody className="[&>tr]:border-b [&>tr]:border-line/60 [&>tr:nth-child(even)]:bg-bg/50">
          {sort.sorted.map((c) => <CameraLine key={c.key} c={c} now={now} />)}
        </tbody>
      </table>
    </div>
  );
}

function Cameras({ cams, cards }: Readonly<{ cams: CameraRow[]; cards: StreamCard[] }>) {
  const [layout, setLayout] = useState<"tiles" | "table">("tiles");
  const [f, setF] = useState("all")   // "all", "silent" or the key of one recorder;
  const [place, setPlace] = useState<CameraPlace | "all">("all");
  const inFilter = cams.filter((c) => camShown(c, f));
  const shown = inFilter.filter((c) => place === "all" || cameraPlace(c) === place);
  const sort = useSort(shown, camKey, "up");
  const recorders = cards.filter((c) => c.conn?.stream?.cameras?.length);
  const unread = cards.filter((c) => c.unread && c.role === "nvr").map((c) => c.title);
  const now = Date.now();
  if (!cams.length) return <Empty>{tx("Aucune caméra lue : reliez un connecteur Frigate ou Shinobi dans Connecteurs.")}</Empty>;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Chip label={tx("Vignettes")} on={layout === "tiles"} act={() => setLayout("tiles")} /><Chip label={tx("Tableau")} on={layout === "table"} act={() => setLayout("table")} />
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <Chip label={tx("Toutes")} on={f === "all"} act={() => setF("all")} /><Chip label={tx("Muettes")} on={f === "silent"} act={() => setF("silent")} />
        {recorders.length > 1 && recorders.map((r) => <Chip key={r.title} label={r.title} on={f === r.key} act={() => setF(r.key)} />)}
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <Chip label={tx("Tous les lieux")} on={place === "all"} act={() => setPlace("all")} />
        {(["int", "ext", "other"] as const).map((p) => {
          const n = inFilter.filter((c) => cameraPlace(c) === p).length;
          return n > 0 && <Chip key={p} label={`${PLACES[p]} ${n}`} on={place === p} act={() => setPlace(place === p ? "all" : p)} />;
        })}
        {unread.length > 0 && <span className="ml-auto text-xs text-dim">{tx("{0} : non lus, absents de la liste", unread.join(", "))}</span>}
      </div>
      <InfoNote>{tx("L'image est celle du moment, lue à l'enregistreur : elle n'est jamais gardée. Le bouton lecture ouvre le flux en direct pour 5 minutes au plus ; son ouverture est notée au journal d'audit.")}</InfoNote>
      {layout === "tiles" ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {sort.sorted.map((c) => <CameraTile key={c.key} c={c} now={now} />)}
        </div>
      ) : <CameraTable sort={sort} now={now} />}
    </>
  );
}

/** The sort key of a stream for a column of the table */
function flowKey(r: FlowRow, k: string): string | number {
  switch (k) {
    case "readers": return r.readers;
    case "ready": return Number(r.ready !== false);
    case "by": return r.card.title.toLowerCase();
    case "name": return r.name.toLowerCase();
    case "codec": return (r.codec ?? "").toLowerCase();
    case "camera": return (r.camera ?? "").toLowerCase();
    case "kinds": return r.kinds.join(",").toLowerCase();
    default: return "";
  }
}

function flowTone(r: FlowRow): "bad" | "ok" | "off" {
  if (r.ready === false) return r.live ? "off" : "bad";
  return r.ready ? "ok" : "off";
}

function flowState(r: FlowRow): string {
  if (r.live) return r.ready ? tx("à l'antenne") : tx("hors antenne");
  if (r.ready === false) return tx("source injoignable");
  return r.ready ? tx("prêt") : "-";
}

function flowSource(r: FlowRow): string {
  if (r.camera) return tx("caméra {0}", r.camera);
  return r.live ? tx("diffusion") : "-";
}

function FlowLine({ r }: Readonly<{ r: FlowRow }>) {
  return (
    <tr className={r.card.serviceHash ? "cursor-pointer hover:bg-bg2" : ""} onClick={() => { if (r.card.serviceHash) location.hash = r.card.serviceHash; }}>
      <Td className="font-mono text-[13px]">{r.live ? <span className="inline-flex items-center gap-1.5"><Radio size={13} aria-hidden />{r.name}</span> : r.name}</Td>
      <Td><span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Dot tone={flowTone(r)} />
        {flowState(r)}</span></Td>
      <Td>{r.card.title}</Td>
      <Td>{flowSource(r)}</Td>
      <Td>{r.codec ?? "-"}</Td>
      <Td className="text-right tabular-nums">{r.readers}</Td>
      <Td>{r.kinds.join(", ") || "-"}</Td>
    </tr>
  );
}

function Flows({ cards }: Readonly<{ cards: StreamCard[] }>) {
  const rows = useMemo(() => streamFlows(cards), [cards]);
  const sort = useSort(rows, flowKey, "ready");
  const unread = cards.filter((c) => c.unread && (c.role === "relay" || c.role === "live")).map((c) => c.title);
  const readers = rows.reduce((t, r) => t + r.readers, 0);
  if (!rows.length) return <Empty>{tx("Aucun flux lu : reliez un connecteur go2rtc, MediaMTX ou Owncast dans Connecteurs.")}</Empty>;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
        <span>{tx("{0} flux · {1} lecteurs", rows.length, readers)}</span>
        {unread.length > 0 && <span className="ml-auto text-xs text-dim">{tx("{0} : non lus, absents du tableau", unread.join(", "))}</span>}
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-card">
        <table className="w-full border-collapse text-sm">
          <thead><tr>
            <Th k="name" sort={sort}>{tx("Flux")}</Th><Th k="ready" sort={sort}>{tx("État")}</Th><Th k="by" sort={sort}>{tx("Relais")}</Th><Th k="camera" sort={sort}>{tx("Source")}</Th>
            <Th k="codec" sort={sort}>{tx("Format")}</Th><Th k="readers" sort={sort} className="text-right">{tx("Lecteurs")}</Th><Th k="kinds" sort={sort}>{tx("Lus en")}</Th>
          </tr></thead>
          <tbody className="[&>tr]:border-b [&>tr]:border-line/60 [&>tr:nth-child(even)]:bg-bg/50">
            {sort.sorted.map((r) => <FlowLine key={r.key} r={r} />)}
          </tbody>
        </table>
      </div>
      <InfoNote>{tx("Les adresses des sources (souvent avec identifiant et mot de passe dans l'adresse rtsp) ne sont jamais gardées ni affichées : seul le nom du flux reste. La source est la caméra du même nom chez un enregistreur.")}</InfoNote>
    </>
  );
}

function Recordings({ cards, cams }: Readonly<{ cards: StreamCard[]; cams: CameraRow[] }>) {
  const storage = streamStorage(cards);
  const recorders = cards.filter((c) => c.role === "nvr" && !c.unread);
  if (!recorders.length) return <Empty>{tx("Aucun enregistreur lu : reliez un connecteur Frigate ou Shinobi dans Connecteurs.")}</Empty>;
  return (
    <>
      <div className="grid gap-3 lg:grid-cols-2">
        {recorders.map((c) => {
          const st = storage.find((s) => s.key === c.key), s = c.conn?.stream, mine = cams.filter((x) => x.card.key === c.key), rec = mine.filter((x) => x.record).length;
          return (
            <FoldPanel key={c.key} id={`stream-rec-${c.key}`} icon={HardDrive} title={c.title} tone={st && st.pct >= STORAGE_FULL ? "warn" : "off"}
              extra={<><Dot tone={c.tone} /><Dim>{[c.machine, c.version].filter(Boolean).join(" · ")}</Dim></>}>
              <div className="flex flex-col gap-2 text-sm">
                {st ? (
                  <div className="grid grid-cols-[6rem_minmax(0,1fr)_10rem] items-center gap-3">
                    <span className="text-muted">{tx("Utilisé")}</span>
                    <span className="block h-2.5 overflow-hidden rounded-full border border-line bg-bg2"><GradientFill pct={st.pct} /></span>
                    <span className="text-right tabular-nums">{tx("{0} sur {1} ({2} %)", bytes(st.used), bytes(st.total), st.pct)}</span>
                  </div>
                ) : <Dim>{tx("Place prise non lue : cet outil ne la donne pas par son API.")}</Dim>}
                <span className="text-muted">{byCount(rec, tx("{0} caméra qui enregistre sur {1}", rec, mine.length), tx("{0} caméras qui enregistrent sur {1}", rec, mine.length))}{s?.events != null && ` · ${tx("{0} événements en 24 h", s.events)}`}</span>
                {mine.some((x) => x.events != null) && (
                  <ul className="flex flex-col border-t border-line/60 pt-2 [&>li:nth-child(even)]:bg-bg/50">
                    {mine.filter((x) => x.events != null).sort((a, b) => (b.events ?? 0) - (a.events ?? 0)).map((x) => (
                      <li key={x.key} className="grid grid-cols-[minmax(0,1fr)_5rem] gap-4 rounded px-2 py-1"><span className="truncate">{x.name}</span><span className="text-right tabular-nums">{x.events}</span></li>
                    ))}
                  </ul>
                )}
              </div>
            </FoldPanel>
          );
        })}
      </div>
      <InfoNote><Film size={13} className="mr-1 inline" aria-hidden />{tx("Seules les 24 dernières heures sont lues : le rythme de remplissage et la date où le disque sera plein demandent un historique que MyServices ne garde pas encore.")}</InfoNote>
    </>
  );
}
