// « Domotique › Diagnostic »: what to look at in the house, its figures (each opens the page of its brand), then every device on one list.
// No camera: one line leads to the Video page, where they are.
import { Home, Plug } from "lucide-react";
import { useState } from "react";
import type { Snapshot } from "../api";
import { CamerasLink } from "../components/CamerasLink";
import { FilterRow, NameCell, PageFrame } from "../components/PageFrame";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { StatTile } from "../components/StatTile";
import { Badge, Empty, FilterSwitch, TableCard } from "../components/ui";
import { appIcon } from "../lib/appIcons";
import { deviceRows, house, houseIssues, openCount, type DeviceRow } from "../lib/domotique";
import { useSort } from "../lib/filter";
import { LOCALE, tx } from "../lib/i18n";
import { goTo } from "../lib/route";
import { tapoIssues, tapoSummary, type TapoSummary } from "../lib/tapo";
import type { NetatmoModule } from "../types";

const HOUSE = "domotique/netatmo", TAPO = "domotique/tapo";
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

export function DomotiqueDiagnostic({ snap }: Readonly<{ snap: Snapshot }>) {
  const h = house(snap), tapo = tapoSummary(snap), all = deviceRows(snap);
  const [query, setQuery] = useState(""), [brand, setBrand] = useState("");
  const brands = [...new Set(all.map((r) => r.brand))], q = query.trim().toLowerCase();
  const shown = all.filter((r) => (!brand || r.brand === brand) && `${r.name} ${r.room} ${r.kind}`.toLowerCase().includes(q));
  const { sorted, ...sort } = useSort(shown, deviceKey, "state");
  return (
    <PageFrame issues={[...houseIssues(h, `#${HOUSE}`), ...tapoIssues(snap, `#${TAPO}`)]} figures={<Figures h={h} tapo={tapo} />}
      head={<PageHead icon={Home} title={tx("Domotique")} tags={null} actions={snap.me.role === "admin" ? <ConnectorsLink category="Domotique" /> : undefined} />}
      filters={all.length > 0 && <FilterRow query={query} setQuery={setQuery} placeholder={tx("Chercher un appareil ou une pièce")} count={[shown.length, all.length]}>
        {brands.length > 1 && brands.map((b) => <FilterSwitch key={b} label={b} count={all.filter((r) => r.brand === b).length} on={brand === b} onClick={() => setBrand(brand === b ? "" : b)} />)}
      </FilterRow>}>
      {all.length > 0 ? <TableCard zebra title={tx("Appareils")} tone="info" sort={sort} empty={tx("Aucun appareil avec ce filtre.")} tableWidth="min-w-[640px]"
        cols={[{ label: tx("Appareil"), k: "name", className: "w-[34%]" }, { label: tx("Type"), k: "kind" }, { label: tx("Pièce"), k: "room" }, { label: tx("État"), k: "state" }, { label: tx("Pile"), k: "battery", className: "w-24" }]}
        rowKeys={sorted.map((r) => r.key)} rows={sorted.map((r) => [
          <NameCell key="n" logo={appIcon([r.brand])} icon={Plug} name={r.name} sub={r.brand} />,
          r.kind, r.room || "-", <Badge key="s" tone={r.tone}>{r.state}</Badge>,
          <span key="p" className="font-mono tabular-nums">{r.battery == null ? "-" : `${Math.round(r.battery)} %`}</span>,
        ])} /> : <Empty>{tx("Aucun appareil lu : relie le connecteur Netatmo ou Home Assistant dans Connecteurs.")}</Empty>}
      <CamerasLink n={h.cameras.length + (tapo?.cameras.total ?? 0)} />
    </PageFrame>
  );
}
