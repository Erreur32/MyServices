// « Domotique et caméras › Diagnostic »: what to look at in the house and with the cameras, the figures (each opens its page), then every device on one
// list and the video services (VideoOverview.tsx).
import { Home, Plug } from "lucide-react";
import { useMemo } from "react";
import type { Snapshot } from "../api";
import { familyIssues } from "../components/FamilyCards";
import { useListFilters } from "../components/ListFilters";
import { NameCell, PageFrame, type Issue } from "../components/PageFrame";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { StatTile } from "../components/StatTile";
import { Badge, Empty, TableCard } from "../components/ui";
import { appIcon } from "../lib/appIcons";
import { deviceRows, homeIssues, house, houseIssues, openCount, type DeviceRow } from "../lib/domotique";
import { useFilter, useSort, type Facet } from "../lib/filter";
import { LOCALE, plural, tx } from "../lib/i18n";
import { goTo } from "../lib/route";
import { tapoIssues, tapoSummary, type TapoSummary } from "../lib/tapo";
import { streamAlerts, streamCameras, streamCards } from "../lib/video";
import type { NetatmoModule } from "../types";
import { VideoFigures, VideoServices, VideoTags } from "./VideoOverview";

const HOUSE = "domotique/netatmo", TAPO = "domotique/tapo";
const HOUSE_TYPES = ["netatmo", "home-assistant", "tapo"];
const TONE_ORDER = ["bad", "warn", "ok"];

/** What a column of the devices sorts on: the ones in trouble first */
function deviceKey(r: DeviceRow, k: string): string | number {
  if (k === "battery") return r.battery ?? 101;
  if (k === "state") return TONE_ORDER.indexOf(r.tone);
  return r[k as "name" | "kind" | "room"].toLowerCase();
}

function CoverTile({ list, label }: Readonly<{ list: NetatmoModule[]; label: string }>) {
  return list.length ? <StatTile n={`${openCount(list)}/${list.length}`} label={label} onClick={goTo(HOUSE)} /> : null;
}

function Figures({ h, tapo }: Readonly<{ h: ReturnType<typeof house>; tapo: TapoSummary | null }>) {
  const today = tapo?.today_kwh;
  return (
    <>
      {h.tiles.map((t) => <StatTile key={t.label} n={t.value} label={t.label} sub={t.sub} tone={t.tone === "ok" ? undefined : t.tone} onClick={goTo(HOUSE)} />)}
      <CoverTile list={h.shutters} label={tx("Volets ouverts")} />
      <CoverTile list={h.blinds} label={tx("Stores ouverts")} />
      {tapo?.watts != null && <StatTile n={`${Math.round(tapo.watts)} W`} label={tx("Consommation maintenant")} onClick={goTo(TAPO)}
        sub={today == null ? undefined : tx("{0} kWh aujourd'hui", today.toLocaleString(LOCALE, { maximumFractionDigits: 1 }))} />}
    </>
  );
}

const FACETS: Facet<DeviceRow>[] = [
  { key: "look", label: tx("Seulement"), get: (r) => (r.tone === "bad" || r.tone === "warn" ? "on" : ""), name: () => tx("À regarder"), tone: () => "warn" },
  { key: "kind", label: tx("Type"), get: (r) => r.kind }, { key: "brand", label: tx("Marque"), get: (r) => r.brand }, { key: "room", label: tx("Pièce"), get: (r) => r.room || "" },
];
const deviceText = (r: DeviceRow) => `${r.name} ${r.room} ${r.kind}`;

/** Every device of the house but the cameras */
function Devices({ all }: Readonly<{ all: DeviceRow[] }>) {
  const f = useFilter(all, FACETS, deviceText), filters = useListFilters(f, { placeholder: tx("Chercher un appareil ou une pièce"), menus: ["room"] });
  const { sorted, ...sort } = useSort(f.shown, deviceKey, "state");
  return (
    <TableCard zebra title={tx("Appareils")} tone="info" tools={filters.tools} panel={filters.panel} sort={sort} empty={tx("Aucun appareil avec ce filtre.")} tableWidth="min-w-[640px]"
      cols={[{ label: tx("Appareil"), k: "name", className: "w-[34%]" }, { label: tx("Type"), k: "kind" }, { label: tx("Pièce"), k: "room" }, { label: tx("État"), k: "state" }, { label: tx("Pile"), k: "battery", className: "w-24" }]}
      rowKeys={sorted.map((r) => r.key)} rows={sorted.map((r) => [
        <NameCell key="n" logo={appIcon([r.brand])} icon={Plug} name={r.name} sub={r.brand} />,
        r.kind, r.room || "-", <Badge key="s" tone={r.tone}>{r.state}</Badge>,
        <span key="p" className="font-mono tabular-nums">{r.battery == null ? "-" : `${Math.round(r.battery)} %`}</span>,
      ])} />
  );
}

/** What to look at in the house and with the cameras */
export const homeToLook = (snap: Snapshot): Issue[] =>
  homeIssues([...houseIssues(house(snap), `#${HOUSE}`), ...tapoIssues(snap, `#${TAPO}`)], familyIssues(streamAlerts(streamCards(snap))));

export function DomotiqueDiagnostic({ snap }: Readonly<{ snap: Snapshot }>) {
  const h = house(snap), tapo = tapoSummary(snap), all = useMemo(() => deviceRows(snap), [snap]), admin = snap.me.role === "admin", at = snap.data.generated;
  const cards = useMemo(() => streamCards(snap), [snap]), cams = useMemo(() => streamCameras(cards), [cards]);
  const counts = [all.length > 0 && plural(all.length, "appareil"), cams.length > 0 && plural(cams.length, "caméra")].filter((x): x is string => !!x);
  const types = [...new Set([...HOUSE_TYPES, ...cards.flatMap((c) => c.conn?.connector ?? [])])];
  const head = <PageHead icon={Home} title={tx("Domotique et caméras")} tags={<VideoTags cards={cards} counts={counts} at={at} />} actions={admin ? <ConnectorsLink types={types} /> : undefined} />;
  return (
    <PageFrame head={head} issues={homeToLook(snap)}
      figures={<><Figures h={h} tapo={tapo} /><VideoFigures cards={cards} cams={cams} at={at} /></>}>
      {all.length > 0 && <Devices all={all} />}
      {cards.length > 0 && <VideoServices cards={cards} admin={admin} at={at} />}
      {!all.length && !cards.length && <Empty>{tx("Aucun appareil lu : relie le connecteur Netatmo ou Home Assistant dans Connecteurs.")}</Empty>}
    </PageFrame>
  );
}
