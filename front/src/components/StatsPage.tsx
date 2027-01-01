// Figures: the line of key figures of the home page, and the counters of each subject in a compact grid (two to six columns with the width);
// a click on a group title opens its page, a click on a counter opens it filtered.
import { Ban, Bot, Boxes, Camera, Cloud, HardDrive, HeartPulse, House, Layers, Monitor, Network, PackageCheck, Plug, ShieldCheck } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { read } from "../api";
import { StatTile } from "./StatTile";
import { pct, tileTone, type Report } from "../tabs/Availability";
import type { Snapshot } from "../api";
import { CLEANUP, backendDown, checks, dnsSync, status } from "../lib/status";
import { mState } from "../lib/machines";
import { plural, type TabId } from "../lib/summary";
import { tx } from "../lib/i18n";
import { hasNetwork } from "../lib/network";
import { dnsFigures } from "../lib/dnsState";
import { aiAlerts, aiCards, aiFigures, aiGpus, hasAi } from "../lib/ai";
import { cloudflareCounts, connectorCounts, fail2banCounts, houseCounts, networkCounts, upkeepCounts, virtualCounts, wazuhCounts } from "../lib/statsExtra";
import { streamCards, streamFigures } from "../lib/video";
import { NetworkGroup } from "./NetworkGroup";
import { SecurityGroup } from "./SecurityGroup";
import { pointConnectors } from "../lib/connectorPrefill";
import { Group, Mark, type Cell, type Open } from "./StatGroup";
import { hiddenNow, isHidden } from "../lib/servicesHidden";
import { keyCounts, type KeyCounts } from "../lib/homeStory";
import { networkFigure, networkHealth } from "../lib/networkHealth";

const CONNECTORS = "settings/connectors";

/** Groupes de compteurs, par onglet : la colonne de droite les empile tous, l'accueil range chacun sous son paragraphe */
export function statGroups(snap: Snapshot, nav: Open): Partial<Record<TabId, ReactNode[]>> {
  const { data, health, backups } = snap;
  const npm = data.hosts.filter((r) => r.type !== "local"), local = data.hosts.filter((r) => r.type === "local");
  const hidden = hiddenNow(), followed = (r: (typeof npm)[number]) => !isHidden(r, hidden);   // a service hidden from « To watch » is no longer counted as down or to fix
  const n = (rows: typeof npm, cls: string) => rows.filter((r) => r.enabled && status(r)[0] === cls && (cls !== "bad" || followed(r))).length;
  const appDown = npm.filter((r) => r.enabled && followed(r) && backendDown(r)).length;   // red because the service behind is down: NPM itself works
  const hl = (l: string) => (health?.hosts || []).filter((h) => (h.reachable === false ? "down" : h.level) === l).length;
  const dns = data.dns;
  const ms = (data.machine_list || []).filter((m) => !m.disabled), ml = (...st: ReturnType<typeof mState>[]) => ms.filter((m) => st.includes(mState(m))).length;
  const groups = [
    ms.length > 0 && <Group key="mc" mark={<Mark Icon={Monitor} />} title={tx("🖥 Machines")} sub={tx("{0} machines", ms.length)} accent="border-l-muted" tab="machines" nav={nav} cells={[
      ["ok", ml("ssh", "manual"), tx("SSH OK"), { state: ["ssh", "manual"] }], ["warn", ml("nossh", "refused"), tx("à régler"), { state: ["nossh", "refused"] }],
      ["off", ml("off"), tx("éteintes"), { state: ["off"] }], ["bad", ml("down"), tx("injoignables"), { state: ["down"] }]]} />,
    npm.length > 0 && <Group key="npm" mark={<Mark app="Nginx Proxy Manager" Icon={Boxes} />} title={tx("NPM")} sub={tx("{0} entrées", npm.length)} accent="border-l-npm" tab="services" nav={nav} cells={[
      ["ok", n(npm, "ok"), tx("OK"), { src: ["npm"], status: ["ok"] }], ["bad", n(npm, "bad") - appDown, tx("en panne"), { src: ["npm"], status: ["bad"] }],
      ...(appDown > 0 ? [["warn", appDown, tx("service HS"), { src: ["npm"], status: ["bad"] }] as Cell] : []),
      ["warn", npm.filter((r) => followed(r) && checks(r).some((c) => !CLEANUP.includes(c))).length, tx("à corriger"), { src: ["npm"], check: [...new Set(npm.flatMap(checks).filter((c) => !CLEANUP.includes(c)))] }],
      ["off", npm.filter((r) => !r.enabled).length, tx("désactivés"), { src: ["npm"], status: ["off"] }]]} />,
    local.length > 0 && <Group key="loc" mark={<Mark app="Docker" Icon={Boxes} />} title={tx("Services")} sub={tx("{0} services", local.length)} accent="border-l-loc" tab="services" nav={nav} cells={[
      ["ok", n(local, "ok"), tx("en ligne"), { src: ["local"], status: ["ok"] }], ["bad", n(local, "bad"), "down", { src: ["local"], status: ["bad"] }],
      ["warn", local.filter((r) => r.web === "ui" && !r.direct_ok).length, tx("UI sans domaine"), { src: ["local"] }], ["off", n(local, "off"), tx("non testés"), { src: ["local"], status: ["off"] }]]} />,
    health && <Group key="hl" mark={<Mark Icon={HeartPulse} tone="text-ok" />} title={tx("🩺 Santé")} sub={tx("{0} machines", health.hosts.length)} accent="border-l-ok" tab="machines" nav={nav} cells={[
      ["ok", hl("ok"), tx("OK"), { health: ["ok"] }], ["warn", hl("warn"), tx("à surveiller"), { health: ["warn"] }], ["bad", hl("crit"), tx("critiques"), { health: ["crit"] }], ["bad", hl("down"), tx("injoignables"), { health: ["down"] }]]} />,
    dns && <Group key="dns" mark={<Mark app={Object.values(dns.servers).every((v) => !v.resolver && (v.tool ?? "adguard") === "adguard") ? "AdGuard Home" : undefined} Icon={Network} />} title="DNS" sub={dnsSync(dns, Date.parse(data.generated)).label} accent="border-l-link" tab="dns" nav={nav} sides={[
      [tx("Domaines"), [
        ["ok", data.hosts.filter((r) => r.dns && r.enabled && !r.dns.issues.length).length, tx("OK"), { anchor: ["domains"] }],
        ["warn", data.hosts.filter((r) => r.dns && r.enabled && r.dns.issues.length).length, tx("à vérifier"), { anchor: ["domains"] }],
        ["warn", dns.orphans.length, tx("orphelines"), { anchor: ["orphans"] }]]],
      [tx("Serveurs"), [
        ["ok", dnsFigures(dns, data.hosts).serversUp, tx("répondent"), undefined, "dns/servers"],
        ["bad", Object.values(dns.servers).filter((s) => !s.readable || s.silent).length, tx("injoignables"), { anchor: ["servers"] }]]]]} />,
    backups && <Group key="bk" mark={<Mark Icon={HardDrive} />} title={tx("💾 Sauvegardes")} sub={tx("{0} jeux", backups.summary.sets)} accent="border-l-apache" tab="backups" nav={nav} cells={[
      ["ok", backups.summary.ok, tx("à jour"), { state: ["ok"] }], ["warn", backups.summary.warn, tx("en retard"), { state: ["warn"] }],
      ["bad", backups.summary.crit, tx("critiques"), { state: ["crit", "down"] }], ["bad", backups.summary.no_offsite, tx("sans copie"), undefined, "backups/all"]]} />,
    <SecurityGroup key="sec" tab="security" snap={snap} nav={nav} />,
    hasNetwork(snap) && <NetworkGroup key="net" tab="network" snap={snap} nav={nav} counts={networkCounts(snap)} />,
    ...extraGroups(snap, nav),
  ];
  const byTab: Partial<Record<TabId, ReactNode[]>> = {};
  for (const g of groups) {
    if (!g || typeof g !== "object" || !("props" in g)) continue;
    const tab = g.props.tab as TabId;
    const list = byTab[tab] ?? [];
    list.push(g);
    byTab[tab] = list;
  }
  return byTab;
}

/** Connectors and agents, virtual machines and updates: worked out from the snapshot (lib/statsExtra.ts) */
function extraGroups(snap: Snapshot, nav: Open): ReactNode[] {
  const VIRT = "virtualization", WZ = "security/wazuh";
  const out: ReactNode[] = [], c = connectorCounts(snap), v = virtualCounts(snap), u = upkeepCounts(snap);
  if (c.ok + c.failing + c.agents > 0)
    out.push(<Group key="co" mark={<Mark Icon={Plug} />} title={tx("Connecteurs et agents")} sub={tx("{0} connecteurs", c.ok + c.failing)} accent="border-l-muted" tab="settings" nav={nav} cells={[
      ["ok", c.ok, tx("répondent"), undefined, CONNECTORS], ["bad", c.failing, tx("en erreur"), undefined, () => { pointConnectors(c.failingTypes); location.hash = CONNECTORS; }], ["ok", c.agents, tx("agents"), undefined, "settings/machines/agents"]]} />);
  if (v.guests + v.nodesDown > 0)
    out.push(<Group key="vi" mark={<Mark Icon={Layers} />} title={tx("Virtualisation")} sub={tx("{0} invités", v.guests)} accent="border-l-loc" tab="virtualization" nav={nav} cells={[
      ["ok", v.running, tx("en marche"), undefined, VIRT], ["off", v.stopped, tx("arrêtés"), undefined, VIRT], ["bad", v.nodesDown, tx("nœuds hors ligne"), undefined, VIRT], ["warn", v.problems, tx("à voir"), undefined, VIRT]]} />);
  const w = wazuhCounts(snap);
  if (w)
    out.push(<Group key="wz" mark={<Mark app="Wazuh" Icon={ShieldCheck} />} title="Wazuh" sub={tx("{0} agents", w.total)} accent="border-l-link" tab="security" href="security/wazuh" nav={nav} cells={[
      ["ok", w.active, tx("actifs"), undefined, WZ], ["bad", w.disconnected, tx("déconnectés"), undefined, WZ],
      ...(w.serious != null ? [["bad", w.serious, tx("alertes graves 24 h"), undefined, WZ] as Cell] : [["warn", w.never, tx("jamais connectés"), undefined, WZ] as Cell]),
      ...(w.critical != null ? [["bad", w.critical, tx("vulnérabilités critiques"), undefined, WZ] as Cell] : [])]} />);
  if (snap.health)
    out.push(<Group key="up" mark={<Mark Icon={PackageCheck} />} title={tx("Mises à jour")} sub={tx("{0} machines relevées", snap.health?.hosts.length ?? 0)} accent="border-l-apache" tab="machines" nav={nav} sides={[
      [tx("Machines"), [["warn", u.updates, tx("à mettre à jour"), { upkeep: ["updates"] }], ["warn", u.reboot, tx("à redémarrer"), { upkeep: ["reboot"] }]]],
      [tx("Services"), [["warn", u.containers, tx("conteneurs"), undefined, VIRT], ...(u.tools > 0 ? [["warn", u.tools, tx("logiciels"), undefined, "services/installed"] as Cell] : [])]]]} />);   // programs installed by hand: only when one has an update
  out.push(...serviceGroups(snap, nav));
  return out;
}

/** Fail2ban, Cloudflare, cameras, the house and AI: each frame only where the subject exists */
function serviceGroups(snap: Snapshot, nav: Open): ReactNode[] {
  const CAMS = "stream/cameras", F2B = "security/fail2ban", HOUSE = "domotique/overview";
  const out: ReactNode[] = [], f2b = fail2banCounts(snap), home = houseCounts(snap), cf = cloudflareCounts(snap), cam = streamFigures(streamCards(snap));
  if (f2b)
    out.push(<Group key="f2b" mark={<Mark Icon={Ban} />} title={tx("Fail2ban")} sub={tx("{0} jails", f2b.jails)} accent="border-l-bad" tab="security" href={F2B} nav={nav} cells={[
      ["ok", f2b.banned, tx("bannis en ce moment"), undefined, F2B], ...(f2b.day != null ? [["ok", f2b.day, tx("bannis sur 24 h"), undefined, F2B] as Cell] : []),
      ["warn", f2b.threats, tx("menaces"), undefined, F2B], ["warn", f2b.rising, tx("en hausse"), undefined, F2B]]} />);
  if (home.devices > 0)
    out.push(<Group key="house" mark={<Mark Icon={House} />} title={tx("Domotique")} sub={tx("{0} appareils", home.devices)} accent="border-l-apache" tab="domotique" href={HOUSE} nav={nav} cells={[
      ["ok", home.online, tx("en ligne"), undefined, HOUSE], ["bad", home.offline, tx("hors ligne"), undefined, HOUSE],
      ["warn", home.lowBattery, tx("piles faibles"), undefined, HOUSE], ["warn", home.problems, tx("à regarder"), undefined, HOUSE]]} />);
  if (cf.domains > 0)
    out.push(<Group key="cf" mark={<Mark app="Cloudflare" Icon={Cloud} />} title="Cloudflare" sub={tx("{0} domaines", cf.domains)} accent="border-l-apache" tab="cloudflare" nav={nav} cells={[
      ["ok", cf.active, tx("actifs"), undefined, "cloudflare/overview"], ["warn", cf.toImprove, tx("à améliorer"), undefined, "cloudflare/overview"], ["warn", cf.threats, tx("menaces"), undefined, "cloudflare/security"], ["ok", cf.visitors, tx("visiteurs"), undefined, "cloudflare/traffic"]]} />);
  if (cam.cameras > 0)
    out.push(<Group key="cam" mark={<Mark Icon={Camera} />} title={tx("Caméras")} sub={tx("{0} caméras", cam.cameras)} accent="border-l-loc" tab="stream" href="stream/cameras" nav={nav} cells={[
      ["ok", cam.filming, tx("filment"), undefined, CAMS], ["bad", cam.cameras - cam.filming, tx("silencieuses"), undefined, CAMS], ["ok", cam.recording, tx("enregistrent"), undefined, CAMS], ["ok", cam.detecting, tx("détectent"), undefined, CAMS]]} />);
  if (hasAi(snap)) {
    const cards = aiCards(snap), ai = aiFigures(snap, cards);
    out.push(<Group key="ai" mark={<Mark Icon={Bot} />} title={tx("IA")} sub={tx("{0} services", cards.length)} accent="border-l-link" tab="ai" nav={nav} cells={[
      ["ok", ai.enginesUp, tx("moteurs"), undefined, "ai/overview"], ["ok", ai.models, tx("modèles"), undefined, "ai/models"], ["ok", ai.platformsUp, tx("agents"), undefined, "ai/agents"], ["warn", aiAlerts(cards, aiGpus(snap)).length, tx("à voir"), undefined, "ai/overview"]]} />);
  }
  return out;
}

type Tone = "ok" | "warn" | "bad";
/** Part that is fine: green when all, orange from one problem, red under 80 % */
function ratioTone(good: number, total: number): Tone | undefined {
  if (!total) return undefined;
  if (good === total) return "ok";
  return good / total >= 0.8 ? "warn" : "bad";
}

/** Average availability over 7 days (services and machines, weighted by their readings); null while unread or without readings */
function useWeekAvailability(generated: string): number | null {
  const [avg, setAvg] = useState<number | null>(null);
  useEffect(() => {
    read<Report>("availability?days=7").then((r) => {
      const items = r.items.filter((x) => !x.off), n = items.reduce((s, x) => s + x.samples, 0);   // a machine often off is no outage
      setAvg(n ? (100 * items.reduce((s, x) => s + x.samples - x.down, 0)) / n : null);
    }).catch(() => setAvg(null));
  }, [generated]);
  return avg;
}

/** Under the reachable machines: their disks and memory, by name when only one is at fault */
function machinesSub(k: KeyCounts): string {
  if (!k.health) return plural(k.machinesOff, "éteinte exprès", "éteintes exprès");
  return k.unhealthy.length === 1 ? tx("disques et mémoire : voir {0}", k.unhealthy[0]) : tx("disques et mémoire : {0}/{1} OK", k.healthOk, k.health);
}

/** The worst of the two: machines that answer, machines in good health */
function machinesTone(k: KeyCounts): Tone | undefined {
  const both = new Set([ratioTone(k.machinesUp, k.machines), ratioTone(k.healthOk, k.health)]);
  return (["bad", "warn", "ok"] as const).find((t) => both.has(t));
}

/** The key figures on top: each one a ratio of what is fine, a click opens its page */
export function KeyFigures({ snap, go }: Readonly<{ snap: Snapshot; go: (t: TabId) => void }>) {
  const k = keyCounts(snap), net = networkFigure(networkHealth(snap)), week = useWeekAvailability(snap.data.generated);
  return (
    <nav className="flex gap-2.5 overflow-x-auto pb-1" aria-label={tx("Chiffres clés")}>
      <StatTile n={`${k.machinesUp}/${k.machines}`} label={tx("Machines joignables")} sub={machinesSub(k)} tone={machinesTone(k)} onClick={() => go("machines")}
        hint={k.health > 0 ? tx("Machines dont tous les contrôles de santé sont bons : disques, SMART, mémoire, charge, température, noyau, systemd, Docker, SSH") + ` : ${k.healthOk}/${k.health}` : undefined} />
      <StatTile n={`${k.servicesUp}/${k.services}`} label={tx("Services en ligne")} sub={tx("sites et applis du parc")} tone={ratioTone(k.servicesUp, k.services)} onClick={() => go("services")} />
      {net && <StatTile n={net.n} label={tx("Santé réseau")} sub={net.sub} hint={tx("Ligne Internet de la box, équipements UniFi connectés, serveurs DNS qui répondent")} tone={net.tone} onClick={() => go(hasNetwork(snap) ? "network" : "dns")} />}
      {k.backups > 0 && <StatTile n={`${k.backupsOk}/${k.backups}`} label={tx("Sauvegardes à jour")} sub={plural(k.backups, "jeu suivi", "jeux suivis")} tone={ratioTone(k.backupsOk, k.backups)} onClick={() => go("backups")} />}
      {k.connectors > 0 && <StatTile n={`${k.connectorsOk}/${k.connectors}`} label={tx("Connecteurs qui répondent")} sub={tx("tes outils reliés")} tone={ratioTone(k.connectorsOk, k.connectors)} onClick={() => { location.hash = CONNECTORS; }} />}
      {week != null && <StatTile n={pct(week)} label={tx("Disponibilité sur 7 jours")} tone={tileTone(week)} sub={tx("services et machines")} onClick={() => { location.hash = "history/availability"; }} />}
    </nav>
  );
}

/** « Tout ton parc en chiffres » (#history/figures): the counters of every subject */
export function Counters({ snap, nav }: Readonly<{ snap: Snapshot; nav: Open }>) {
  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-card/70 shadow-sm" aria-label={tx("Tout ton parc en chiffres")}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line/60 bg-bg px-4 py-2">
        <h2 className="text-sm font-bold">{tx("Tout ton parc en chiffres")}</h2>
        <span className="text-xs text-dim">{tx("Clique sur un chiffre pour ouvrir la liste filtrée")}</span>
      </div>
      <div className="grid gap-2 p-2 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-6">{Object.values(statGroups(snap, nav)).flat()}</div>
    </section>
  );
}
