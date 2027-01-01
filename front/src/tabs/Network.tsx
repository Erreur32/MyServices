// Network: one view per address, chosen in the side menu: Internet box, UniFi (three tabs, and above them what the equipment needs), scan, equipment and
// devices (NetworkList), diagnostic. Shown only when one of these sources answers or has answered. Read only.
import { usePageView } from "../lib/route";
import { Cable, LayoutDashboard, ListTree, Network as NetworkIcon } from "lucide-react";
import { useMemo } from "react";
import type { Snapshot } from "../api";
import type { Selected } from "../lib/filter";
import { plural, tx } from "../lib/i18n";
import { NETWORK_CARDS, hasNetwork } from "../lib/network";
import type { ServiceStatus } from "../types";
import { buildRows, gearIssues, type Kind, type Row } from "../lib/networkRows";
import { Empty } from "../components/ui";
import { StatTile } from "../components/StatTile";
import { HistoryTile, useNetworkHistory } from "../components/HistoryTile";
import { BandwidthTile } from "../components/BandwidthTile";
import { PeriodSwitch, usePeriod } from "../components/PeriodSwitch";
import type { Period, TilePoint } from "../lib/tileHistory";
import { NetworkBox } from "./NetworkBox";
import { NetworkList } from "./NetworkList";
import { NetworkDiagnostic, UnifiSfp } from "./NetworkDiagnostic";
import { NetworkScanStats } from "./NetworkScanStats";
import { UnifiCards } from "./UnifiCards";
import { UnifiGear } from "./UnifiGear";
import { PageFrame } from "../components/PageFrame";
import { ViewTabs, type TabDef } from "../components/ViewTabs";
import { HeadTags } from "../components/HeadTags";
import { ConnectorsLink, PageHead } from "../components/PageHead";

const INTERNET = new Set(["upnp-box", "opnsense", "speedtest-tracker"]);
/** A UniFi gateway (Dream Machine, Cloud Gateway, Security Gateway…), by its type, model or name */
const isGateway = (r: Row) => /^(ud|ucg|uxg|usg|ugw|udr|ux|cloud gateway)/i.test(`${r.gear?.type ?? ""} ${r.gear?.model ?? ""}`.trim()) || /gateway/i.test(r.name);

/** The views of the page, sub-pages of « Réseau › Vue » in the side menu (#network/<view>); UniFi, Freebox, Box and Scan only when their source is there */
const SUBS = ["watch", "diagnostic", "box", "unifi", "scan", "list"] as const;
type Sub = (typeof SUBS)[number];

/** The tabs of the UniFi page: the devices in the order of the cabling (#network/unifi), their front panels (#network/unifi/cards), the SFP modules (#network/unifi/sfp) */
type UnifiTab = "gear" | "cards" | "sfp";
const UNIFI_TABS: readonly TabDef<UnifiTab>[] = [["gear", tx("Équipements"), ListTree], ["cards", tx("Cartes"), LayoutDashboard], ["sfp", tx("Modules SFP"), Cable]];

type Tone3 = "ok" | "warn" | "bad" | undefined;
interface Fig { n: string | number; tone: Tone3; sub: string }

/** Internet access: the box or firewall card, its first worrying fact under it */
function boxFigure(box?: ServiceStatus, fact?: { label: string; value: string }): Fig {
  if (!box) return { n: "-", tone: undefined, sub: tx("aucune box ni pare-feu relié") };
  const clean = box.ok && !(box.problems ?? []).length;
  return { n: box.ok ? "OK" : tx("erreur"), tone: clean ? "ok" : "warn", sub: fact ? `${fact.label} : ${fact.value}` : box.label };
}

/** Equipment online, with the firmware updates available */
function gearFigure(gearAll: Row[], gearDown: number, updates: number): Fig {
  if (!gearAll.length) return { n: "-", tone: undefined, sub: tx("aucun UniFi relié") };
  return { n: `${gearAll.length - gearDown}/${gearAll.length}`, tone: gearDown ? "bad" : "ok", sub: updates ? plural(updates, "mise à jour disponible", "mises à jour disponibles") : tx("à jour") };
}

/** Devices online, with the ones not followed as a machine */
function devFigure(devAll: Row[], unfollowed: number): Fig {
  if (!devAll.length) return { n: "-", tone: undefined, sub: tx("tous suivis") };
  return { n: `${devAll.filter((r) => r.up).length}/${devAll.length}`, tone: unfollowed ? "warn" : "ok", sub: unfollowed ? plural(unfollowed, "pas suivi comme machine", "pas suivis comme machine") : tx("tous suivis") };
}

/** The figures of the views that show no list */
function Figures({ box, boxFact, gearAll, gearDown, updates, wifi, wired, devAll, unfollowed, hours, stamp }: Readonly<{
  box?: ServiceStatus; boxFact?: { label: string; value: string }; gearAll: Row[]; gearDown: number; updates: number; wifi: number; wired: number; devAll: Row[]; unfollowed: number; hours: Period; stamp: string;
}>) {
  const b = boxFigure(box, boxFact), g = gearFigure(gearAll, gearDown, updates), d = devFigure(devAll, unfollowed);
  const hist = useNetworkHistory(hours, stamp), now = Math.floor(Date.now() / 1000), ratio = (p: TilePoint) => `${p[1]}/${p[2]}`;
  return (
    <>
      {box && <StatTile n={b.n} label={tx("Accès Internet")} tone={b.tone} sub={b.sub} />}   {/* a tile only for what is linked: no box or firewall, no « - » */}
      {gearAll.length > 0 && <HistoryTile n={g.n} label={tx("Équipements en ligne")} tone={g.tone} fact={g.sub} kind="strip" points={hist?.gear ?? null} hours={hours} now={now} figure={(p) => p[1]} fmt={ratio} goodHigh />}
      {(wifi + wired > 0 || !!hist?.clients?.length) && <HistoryTile n={wifi + wired} label={tx("Clients")} fact={tx("{0} wifi · {1} filaires", wifi, wired)} kind="curve" points={hist?.clients ?? null} hours={hours} now={now} figure={(p) => p[1]} fmt={(p) => plural(p[1], "client")} goodHigh />}
      <HistoryTile n={d.n} label={tx("Appareils en ligne")} tone={d.tone} fact={d.sub} kind="curve" dips={false} points={hist?.devices ?? null} hours={hours} now={now} figure={(p) => p[1]} fmt={ratio} goodHigh />
      {(["down", "up"] as const).map((dir) => {
        const sources = [{ id: "fbx", name: "Freebox", color: "rgb(var(--bad))", points: hist?.bw?.[`fbx.${dir}`] ?? null },
          { id: "unifi", name: "UniFi", color: "rgb(var(--link))", points: hist?.bw?.[`unifi.${dir}`] ?? null }];
        return sources.some((s) => s.points?.length) && <BandwidthTile key={dir} label={dir === "down" ? tx("Download") : tx("Upload")} sources={sources} hours={hours} now={now} />;
      })}
    </>
  );
}

/** The view shown: « To watch » is no longer a page (the list on « Alerts »); a source gone (no UniFi, no Freebox): the first view of what is read */
function currentView(view: Sub, has: Record<Sub, boolean>, first: Sub): Sub {
  if (view === "watch") return "list";
  return has[view] ? view : first;
}

export function Network({ snap, onMachine, route, initial }: Readonly<{ snap: Snapshot; onMachine: (ip: string) => void; route: string; initial?: Selected }>) {
  const cards = useMemo(() => (snap.data.services_status ?? []).filter((c) => NETWORK_CARDS.includes(c.connector)), [snap.data.services_status]);
  const rows = useMemo(() => buildRows(snap, cards), [snap, cards]);
  const [hours, setHours] = usePeriod();
  const net = snap.data.network ?? [];
  const unifiConn = cards.find((c) => c.connector === "unifi");
  const boxes = cards.filter((c) => c.box);
  const all = (k: Kind) => rows.filter((r) => r.kind === k);
  const gearAll = all("gear"), gearDown = gearAll.filter((r) => !r.up).length, updates = gearAll.filter((r) => r.gear?.updatable).length;
  const devAll = all("device"), unfollowed = devAll.filter((r) => r.up && !r.machine).length;
  const box = cards.find((c) => c.connector === "freebox") ?? cards.find((c) => INTERNET.has(c.connector)), boxFact = box?.facts?.find((x) => x.tone === "bad" || x.tone === "warn") ?? box?.facts?.[0];
  const gearKinds = { gw: gearAll.filter(isGateway).length, sw: gearAll.filter((r) => /switch|^usw|^us-/i.test(`${r.gear?.type ?? ""} ${r.gear?.model ?? ""}`)).length };
  const gearWords = [gearKinds.gw ? plural(gearKinds.gw, "passerelle") : "", gearKinds.sw ? plural(gearKinds.sw, "switch", "switches") : "", gearAll.length - gearKinds.gw - gearKinds.sw > 0 ? plural(gearAll.length - gearKinds.gw - gearKinds.sw, "borne") : ""].filter(Boolean);
  const has: Record<Sub, boolean> = { watch: true, unifi: gearAll.length > 0 || (!!unifiConn && !unifiConn.ok && !unifiConn.stale), box: boxes.length > 0, scan: net.some((c) => c.connector === "mynetwork"), list: true, diagnostic: true };
  const firstSource = SUBS.find((v) => v !== "watch" && v !== "diagnostic" && has[v])!;
  const view = usePageView(route.replace("#network/freebox", "#network/box"), "network", SUBS, initial?.alert ? "list" : "diagnostic");   // the menu's dot: the list on « Alerts »
  const current = currentView(view, has, firstSource);
  if (!hasNetwork(snap)) return <Empty>{tx("Aucune source réseau : reliez MynetworK, UniFi, OPNsense ou NetAlertX dans Sources de données › Connecteurs.")}</Empty>;

  const head = <PageHead icon={NetworkIcon} title={tx("Réseau")} tags={<HeadTags counts={gearWords} others={devAll.length > 0 ? [tx("{0} appareils", devAll.length)] : []} at={snap.data.generated} />} actions={<>{snap.me.role === "admin" && <ConnectorsLink category="Réseau / DNS" />}{current !== "box" && <PeriodSwitch value={hours} onChange={setHours} />}</>} />;
  if (current === "list") return <NetworkList snap={snap} rows={rows} cards={cards} head={head} route={route} hours={hours} alert={view === "watch" || !!initial?.alert} onMachine={onMachine} />;

  const unifiTab = UNIFI_TABS.find(([id]) => id === route.split("/")[2])?.[0] ?? "gear";
  return (
    <PageFrame head={head} tabs={current === "unifi" && <ViewTabs label={tx("Rubriques de {0}", "UniFi")} views={UNIFI_TABS} view={unifiTab} onPick={(v) => { location.hash = v === "gear" ? "network/unifi" : `network/unifi/${v}`; }} />}
      issues={current === "unifi" ? gearIssues(rows, snap) : undefined} figures={current !== "box" && <Figures box={box} boxFact={boxFact} gearAll={gearAll} gearDown={gearDown} updates={updates} wifi={all("wifi").length} wired={all("wired").length} devAll={devAll} unfollowed={unfollowed} hours={hours} stamp={snap.data.generated} />}>
      {current === "unifi" && unifiTab === "gear" && <UnifiGear snap={snap} />}
      {current === "unifi" && unifiTab === "cards" && <UnifiCards />}
      {current === "unifi" && unifiTab === "sfp" && <UnifiSfp admin={snap.me.role === "admin"} />}
      {current === "box" && <NetworkBox cards={boxes} network={net} stamp={snap.data.generated} hours={hours} setHours={setHours} />}
      {current === "scan" && <NetworkScanStats />}
      {current === "diagnostic" && <NetworkDiagnostic admin={snap.me.role === "admin"} />}
    </PageFrame>
  );
}
