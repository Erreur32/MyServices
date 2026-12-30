// « Vidéo et caméras »: what the camera recorders, stream relays and live broadcasts contain (cameras, streams, recordings), from the video
// connectors. No probe and no form of its own: the state is the one of Services, and every row leads to the page of its service.
// Every sub-page is on the common page frame; the first one is the Diagnostic: what to look at, the figures, one line per service, the last 24 h.
// The picture of a camera is shown with its tile (read at that moment, never kept); its live feed starts on a click. Five sub-pages of the side menu:
// #stream/overview, cameras, flows, recordings, frigate.
import { BarChart3, Clock, HardDrive, ImageOff, Play, Radio, RefreshCw, ScanEye, Square, Video as VideoIcon, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ROOT, type Snapshot } from "../api";
import { useSort } from "../lib/filter";
import { bytes, hm } from "../lib/format";
import { pictureReason, pictureText } from "../lib/picture";
import { plural, tx } from "../lib/i18n";
import { sinceText } from "../lib/last24h";
import { goTo, usePageView } from "../lib/route";
import { cameraPlace, type CameraPlace, SLOW_DETECTOR_MS, STORAGE_FULL, streamAlerts, streamCameras, streamCards, streamFigures, streamFlows, streamHourly, streamRecent, streamRecorders, type CameraRow, type FlowRow, type StreamCard, type StreamRole, type RecorderRow, type StorageRow } from "../lib/video";
import type { WatchLine } from "../lib/serviceCards";
import { tapoUnseen } from "../lib/tapo";
import { Badge, Chip, Dim, Empty, FilterSwitch, GradientFill, TableCard, Td, Th } from "../components/ui";
import { Dot } from "../components/marks";
import { FoldPanel } from "../components/FoldPanel";
import { AddConnector } from "../components/FamilyCards";
import { FilterRow, NameCell, PageFrame, type Issue } from "../components/PageFrame";
import { InfoNote } from "../components/InfoNote";
import { HeadTags } from "../components/HeadTags";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { appIcon } from "../lib/appIcons";
import { StatTile } from "../components/StatTile";
import { FrigateStats } from "./FrigateStats";
import { linkBtn } from "../lib/forms";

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
  const head = <PageHead icon={VideoIcon} logo={view === "frigate" ? appIcon(["frigate"]) : null} title={view === "frigate" ? "Frigate" : tx("Vidéo et caméras")} tags={<HeadTags counts={[tx("{0} services", cards.length), tx("{0} machines", machines)]} sources={read} others={unread} at={snap.data.generated} />} actions={admin && <ConnectorsLink {...(view === "frigate" ? { types: ["frigate"] } : { category: "Stream" })} />} />;
  if (!cards.length) return <PageFrame head={head}><Empty>{tx("Aucun service vidéo pour l'instant : un service de catégorie « Stream » dans Services, ou un connecteur vidéo (Frigate, Shinobi, go2rtc, MediaMTX, Owncast), fait apparaître cette page.")}</Empty></PageFrame>;
  if (view === "cameras") return <Cameras head={head} cams={cams} cards={cards} />;
  if (view === "flows") return <Flows head={head} cards={cards} />;
  if (view === "recordings") return <Recordings head={head} snap={snap} cards={cards} cams={cams} />;
  if (view === "frigate") return <PageFrame head={head}><FrigateStats statuses={cards.flatMap((c) => c.conn ?? [])} /></PageFrame>;
  return <Diagnostic head={head} cards={cards} cams={cams} admin={admin} at={snap.data.generated} />;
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

const toIssue = (a: WatchLine): Issue => ({ key: a.title, sev: a.tone === "bad" ? "bad" : "warn", title: a.title, detail: a.detail ?? "", href: a.hash });

function Diagnostic({ head, cards, cams, admin, at }: Readonly<{ head: ReactNode; cards: StreamCard[]; cams: CameraRow[]; admin: boolean; at: string }>) {
  const f = streamFigures(cards, cams);
  const hourly = streamHourly(cards), recent = streamRecent(cards);
  const labels = Object.entries(f.labels).sort((a, b) => b[1] - a[1]);
  const silent = f.cameras - f.filming, nvr = cards.some((c) => c.role === "nvr");   // a tile only for what is read: a relay alone (go2rtc, MediaMTX) records and detects nothing
  const slowest = Math.max(0, ...cards.map((c) => c.conn?.stream?.detector_ms ?? 0));
  const peak = hourly ? hourly.indexOf(Math.max(...hourly)) : -1;
  const stamp = Date.parse(at) || Date.now();
  const hourOf = (i: number) => new Date(stamp - (23 - i) * 3_600_000).getHours();   // bin 23 is the hour just gone
  const last = recent[0];
  const now = Date.now();
  const issues = streamAlerts(cards).filter((a) => a.tone !== "off").map(toIssue);   // off: seen but not read, told on its line of the table
  return (
    <PageFrame head={head} issues={issues} figures={<>
        {f.cameras > 0 && <StatTile n={`${f.filming}/${f.cameras}`} onClick={goTo("stream/cameras")} label={tx("Caméras qui filment")} tone={f.filming < f.cameras ? "warn" : undefined} sub={filmingSub(f.cameras, silent)} />}
        {nvr && <StatTile n={f.detecting} onClick={goTo("stream/cameras")} label={tx("En détection")} sub={slowest ? tx("détecteur {0} ms", Math.round(slowest)) : tx("{0} enregistrent", f.recording)} tone={slowest > SLOW_DETECTOR_MS ? "warn" : undefined} />}
        {f.events != null && <StatTile n={f.events} label={tx("Événements 24 h")} sub={hourly && peak >= 0 && hourly[peak] > 0 ? tx("pic à {0} h : {1}", hourOf(peak), hourly[peak]) : undefined} />}
        {last && <StatTile n={sinceText(last.t * 1000, now)} label={tx("Dernier événement")} sub={`${last.label} · ${last.camera}`} />}
        {f.fullest && <StatTile n={`${f.fullest.pct} %`} onClick={goTo("stream/recordings")} label={tx("Stockage")} tone={f.fullest.pct >= STORAGE_FULL ? "warn" : undefined} sub={f.fullest.card.title} />}
    </>}>
      <Services cards={cards} admin={admin} />
      <div className="grid items-start gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr))]">
        {hourly && <HourlyPanel hourly={hourly} peak={peak} hourOf={hourOf} />}
        {labels.length > 0 && <ObjectsPanel labels={labels} />}
        {recent.length > 0 && <RecentPanel recent={recent} />}
      </div>
    </PageFrame>
  );
}

/** A block of the Diagnostic in the same frame as the Services page (dark header strip with icon and title, a note or link on its right) */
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

/** What a service holds, in one line: only what was read */
function contentText(c: StreamCard): string {
  const s = c.conn?.stream;
  if (c.unread || !s) return tx("non lu");
  const out: string[] = [];
  if (s.cameras) out.push(tx("{0} caméras actives sur {1}", s.cameras.filter((x) => x.up !== false).length, s.cameras.length));
  if (s.events != null) out.push(tx("{0} événements en 24 h", s.events));
  if (s.storage?.total) out.push(tx("{0} sur {1}", bytes(s.storage.used), bytes(s.storage.total)));
  if (s.streams) out.push(tx("{0} flux prêts sur {1}", s.streams.filter((x) => x.ready !== false).length, s.streams.length), plural(s.streams.reduce((t, x) => t + x.readers, 0), "lecteur"));
  if (s.live) out.push(s.live.online ? tx("à l'antenne, {0}", plural(s.live.viewers, "spectateur")) : tx("hors antenne"));
  return out.join(" · ") || "-";
}

const TONE_ORDER = ["bad", "warn", "off", "ok"];

/** What a column of the services sorts on: the ones in trouble first */
function serviceKey(c: StreamCard, k: string): string | number {
  if (k === "state") return TONE_ORDER.indexOf(c.tone);
  if (k === "machine") return (c.machine ?? c.ip ?? "").toLowerCase();
  return k === "role" ? ROLE[c.role] : c.title.toLowerCase();
}

/** One line per video service, read or only seen by Services */
function Services({ cards, admin }: Readonly<{ cards: StreamCard[]; admin: boolean }>) {
  const { sorted, ...sort } = useSort(cards, serviceKey, "state");
  const cells = (c: StreamCard): ReactNode[] => {
    return [
      <NameCell key="n" logo={appIcon([c.title, c.engine ?? "", c.conn?.label ?? ""])} icon={VideoIcon} name={c.title} sub={c.version} />,
      <span key="r" className="text-muted">{ROLE[c.role]}</span>,
      <span key="s" className="flex min-w-0 items-center gap-1.5"><Dot tone={c.tone} /><span className="truncate" title={c.state}>{c.state}</span></span>,
      <span key="m" className="min-w-0"><span className="block truncate">{c.machine ?? "-"}</span>{c.ip && <span className="block font-mono text-xs text-dim">{c.ip}</span>}</span>,
      <span key="c" className="text-muted">{contentText(c)}</span>,
      <span key="a" className="flex justify-end gap-1.5">{c.prefill && admin && <AddConnector prefill={c.prefill} />}{c.serviceHash && <a href={c.serviceHash} className={linkBtn}>{tx("Fiche")}</a>}</span>,
    ];
  };
  return <TableCard title={tx("Services vidéo")} tone="info" tableWidth="min-w-[860px]" zebra sort={sort}
    cols={[{ label: tx("Service"), k: "name" }, { label: tx("Rôle"), k: "role", className: "w-32" }, { label: tx("État"), k: "state", className: "w-[16%]" }, { label: tx("Machine"), k: "machine", className: "w-[16%]" }, { label: tx("Contenu"), className: "w-[30%]" }, { label: "", className: "w-52" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((c) => c.key)} />;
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
  return c.card.key === f || c.also.some((x) => x.card.key === f);
}

const nameHas = (name: string, query: string): boolean => name.toLowerCase().includes(query.trim().toLowerCase());

const PLACES = { int: tx("Intérieur"), ext: tx("Extérieur"), other: tx("Autre") };

/** The other tools that read this camera, with the name they give it */
const alsoText = (c: CameraRow): string => tx("aussi dans {0}", c.also.map((x) => `${x.card.title} (${x.name})`).join(", "));

function CameraTile({ c, now }: Readonly<{ c: CameraRow; now: number }>) {
  const what = camWhat(c, now);
  const logo = appIcon([c.card.title]);
  return (
    <article className="flex min-w-0 flex-col gap-1 rounded-2xl border border-line bg-card px-4 py-3 shadow-sm">
      <div className="flex items-center gap-2"><Dot tone={camTone(c)} /><b className="min-w-0 flex-1 truncate">{c.name}</b>{logo ? <img src={logo} alt={c.card.title} title={c.card.title} className="h-5 w-5 shrink-0" /> : <Badge tone="off" outline>{c.card.title}</Badge>}</div>
      <span className="text-sm text-muted">{PLACES[cameraPlace(c)]} · {camState(c)}{what && ` · ${what}`}</span>
      {c.also.length > 0 && <Dim>{alsoText(c)}</Dim>}
      {c.relays.length > 0 && <Dim>{tx("relayée par {0}", c.relays.join(", "))}</Dim>}
      <Picture cam={c} />
    </article>
  );
}

function CameraLine({ c, now }: Readonly<{ c: CameraRow; now: number }>) {
  return (
    <tr className={c.card.serviceHash ? "cursor-pointer hover:bg-bg2" : ""} onClick={() => { if (c.card.serviceHash) location.hash = c.card.serviceHash; }}>
      <Td className="font-semibold">{c.name}{c.also.length > 0 && <span className="block text-xs font-normal text-dim">{alsoText(c)}</span>}</Td>
      <Td><span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Dot tone={camTone(c)} />{camState(c)}</span></Td>
      <Td>{PLACES[cameraPlace(c)]}</Td><Td>{c.card.title}</Td><Td>{c.card.machine ?? "-"}</Td>
      <Td className="text-right tabular-nums">{c.fps == null ? "-" : Math.round(c.fps)}</Td>
      <Td>{yesNo(c.detect)}</Td><Td>{yesNo(c.record)}</Td>
      <Td className="text-right tabular-nums">{c.events ?? "-"}</Td>
      <Td className="whitespace-nowrap">{c.last ? sinceText(c.last * 1000, now) : "-"}</Td>
      <Td>{Object.entries(c.labels ?? {}).map(([k, n]) => `${k} ${n}`).join(", ") || "-"}</Td>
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
          <Th k="events" sort={sort} className="text-right">{tx("Événements 24 h")}</Th><Th k="last" sort={sort}>{tx("Dernier")}</Th><Th>{tx("Objets")}</Th><Th k="relays" sort={sort}>{tx("Relayée par")}</Th>
        </tr></thead>
        <tbody className="[&>tr]:border-b [&>tr]:border-line/60 [&>tr:nth-child(even)]:bg-bg/50">
          {sort.sorted.map((c) => <CameraLine key={c.key} c={c} now={now} />)}
        </tbody>
      </table>
    </div>
  );
}

function Cameras({ head, cams, cards }: Readonly<{ head: ReactNode; cams: CameraRow[]; cards: StreamCard[] }>) {
  const [layout, setLayout] = useState<"tiles" | "table">("tiles");
  const [f, setF] = useState("all");   // "all", "silent" or the key of one recorder
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState<CameraPlace | "all">("all");
  const inFilter = cams.filter((c) => camShown(c, f));
  const shown = inFilter.filter((c) => (place === "all" || cameraPlace(c) === place) && nameHas(c.name, query));
  const silent = cams.filter((c) => c.up === false).length;
  const sort = useSort(shown, camKey, "up");
  const recorders = cards.filter((c) => c.conn?.stream?.cameras?.length);
  const unread = cards.filter((c) => c.unread && c.role === "nvr").map((c) => c.title);
  const now = Date.now();
  if (!cams.length) return <PageFrame head={head}><Empty>{tx("Aucune caméra lue : reliez un connecteur Frigate ou Shinobi dans Connecteurs.")}</Empty></PageFrame>;
  return (
    <PageFrame head={head} filters={
      <FilterRow query={query} setQuery={setQuery} placeholder={tx("Chercher une caméra")} count={[shown.length, cams.length]}>
        <FilterSwitch label={tx("Toutes")} on={f === "all"} count={cams.length} onClick={() => setF("all")} />
        {(silent > 0 || f === "silent") && <FilterSwitch label={tx("Muettes")} count={silent} on={f === "silent"} onClick={() => setF(f === "silent" ? "all" : "silent")} />}
        {recorders.length > 1 && recorders.map((r) => <FilterSwitch key={r.title} label={r.title} on={f === r.key} onClick={() => setF(f === r.key ? "all" : r.key)} />)}
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <FilterSwitch label={tx("Tous les lieux")} on={place === "all"} onClick={() => setPlace("all")} />
        {(["int", "ext", "other"] as const).map((p) => {
          const n = inFilter.filter((c) => cameraPlace(c) === p).length;
          return n > 0 && <FilterSwitch key={p} count={n} label={PLACES[p]} on={place === p} onClick={() => setPlace(place === p ? "all" : p)} />;
        })}
        <span className="ml-auto flex items-center gap-2">
          {unread.length > 0 && <Dim>{tx("{0} : non lus, absents de la liste", unread.join(", "))}</Dim>}
          <Chip label={tx("Vignettes")} on={layout === "tiles"} act={() => setLayout("tiles")} /><Chip label={tx("Tableau")} on={layout === "table"} act={() => setLayout("table")} />
        </span>
      </FilterRow>}>
      {layout === "tiles" ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {sort.sorted.map((c) => <CameraTile key={c.key} c={c} now={now} />)}
        </div>
      ) : <CameraTable sort={sort} now={now} />}
    </PageFrame>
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

function Flows({ head, cards }: Readonly<{ head: ReactNode; cards: StreamCard[] }>) {
  const rows = useMemo(() => streamFlows(cards), [cards]);
  const [query, setQuery] = useState("");
  const [lost, setLost] = useState(false);   // only the streams without a source
  const noSource = rows.filter((r) => flowTone(r) === "bad"), shown = (lost ? noSource : rows).filter((r) => nameHas(r.name, query));
  const sort = useSort(shown, flowKey, "ready");
  const unread = cards.filter((c) => c.unread && (c.role === "relay" || c.role === "live")).map((c) => c.title);
  const readers = rows.reduce((t, r) => t + r.readers, 0);
  if (!rows.length) return <PageFrame head={head}><Empty>{tx("Aucun flux lu : reliez un connecteur go2rtc, MediaMTX ou Owncast dans Connecteurs.")}</Empty></PageFrame>;
  return (
    <PageFrame head={head} filters={
      <FilterRow query={query} setQuery={setQuery} placeholder={tx("Chercher un flux")} count={[shown.length, rows.length]}>
        {(noSource.length > 0 || lost) && <FilterSwitch label={tx("Sans source")} count={noSource.length} on={lost} onClick={() => setLost(!lost)} />}
        <Dim>{plural(readers, "lecteur")}</Dim>
        {unread.length > 0 && <span className="ml-auto"><Dim>{tx("{0} : non lus, absents du tableau", unread.join(", "))}</Dim></span>}
      </FilterRow>}>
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
    </PageFrame>
  );
}

/** What a column of the recorders sorts on */
function recorderKey(r: RecorderRow, k: string): string | number {
  switch (k) {
    case "cams": return r.cams.length;
    case "rec": return r.recording ?? -1;
    case "events": return r.card.conn?.stream?.events ?? -1;
    case "storage": return r.storage?.pct ?? -1;
    default: return r.card.title.toLowerCase();
  }
}

/** Does it record: how many of its cameras, or nothing known */
function recordText(r: RecorderRow): ReactNode {
  if (r.recording !== null) return tx("{0} sur {1}", r.recording, r.cams.length);
  return <span className="text-dim" title={tx("Cet outil ne dit pas s'il enregistre : carte SD ou cloud de la marque")}>{tx("non indiqué")}</span>;
}

function StorageBar({ st }: Readonly<{ st?: StorageRow }>) {
  if (!st) return <span className="text-dim">-</span>;
  return (
    <span className="flex items-center gap-3">
      <span className="block h-2.5 min-w-16 flex-1 overflow-hidden rounded-full border border-line bg-bg2"><GradientFill pct={st.pct} /></span>
      <span className="whitespace-nowrap tabular-nums">{tx("{0} sur {1} ({2} %)", bytes(st.used), bytes(st.total), st.pct)}</span>
    </span>
  );
}

function Recordings({ head, snap, cards, cams }: Readonly<{ head: ReactNode; snap: Snapshot; cards: StreamCard[]; cams: CameraRow[] }>) {
  const rows = useMemo(() => streamRecorders(cards, cams), [cards, cams]), noAccount = tapoUnseen(snap);
  const { sorted, ...sort } = useSort(rows, recorderKey, "");
  const issues = streamAlerts(cards).filter((a) => a.hash === "#stream/recordings").map((a) => ({ ...toIssue(a), href: undefined }));
  const cells = (r: RecorderRow): ReactNode[] => [
    <NameCell key="n" logo={appIcon([r.card.title])} icon={HardDrive} name={r.card.title} sub={r.card.machine} />,
    <span key="c"><b className="font-semibold">{r.cams.length}</b><span className="block text-xs text-dim">{r.cams.map((c) => (c.also.length ? `${c.name} (${c.also.map((x) => x.name).join(", ")})` : c.name)).join(", ")}</span></span>,
    <span key="r">{recordText(r)}</span>,
    <span key="e" className="tabular-nums">{r.card.conn?.stream?.events ?? "-"}</span>,
    <StorageBar key="s" st={r.storage} />,
  ];
  return (
    <PageFrame head={head} issues={issues}>
      {rows.length > 0 ? <TableCard title={tx("Enregistreurs et caméras")} tone="info" tableWidth="min-w-[860px]" zebra sort={sort}
        cols={[{ label: tx("Enregistreur"), k: "name", className: "w-[20%]" }, { label: tx("Caméras"), k: "cams" }, { label: tx("Enregistre"), k: "rec", className: "w-36" }, { label: tx("Événements 24 h"), k: "events", className: "w-40" }, { label: tx("Stockage"), k: "storage", className: "w-[28%]" }]}
        rows={sorted.map(cells)} rowKeys={sorted.map((r) => r.card.key)} />
        : <Empty>{tx("Aucun enregistreur lu : reliez un connecteur Frigate ou Shinobi dans Connecteurs.")}</Empty>}
      {noAccount.length > 0 && <InfoNote>{tx("Caméras Tapo absentes : {0}. Il leur faut leur compte caméra (créé dans l'appli Tapo), à renseigner dans le connecteur Tapo.", noAccount.join(", "))}</InfoNote>}
    </PageFrame>
  );
}
