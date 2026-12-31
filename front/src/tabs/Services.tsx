// Services, on the common page frame: what to look at, the figures (each filters the list), the filters, then every real service as a compact card or a line of a
// table (« Cartes / Tableau »), by application or by machine; it opens its places (machine, address, domain, access, state) and, under them, the sheet of the place picked: read, or
// edited with its pencil. The plumbing stays folded at the bottom. #services/fresh (Data sources › Discovery): the services newly seen (admin).
import { scoreTone } from "../lib/figureTones";
import { usePageView } from "../lib/route";
import { AlertTriangle, ChevronDown, ExternalLink, Eye, EyeOff, Globe, Layers, Plus, Server, SlidersHorizontal, Boxes, Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { send, type Snapshot } from "../api";
import { ListCard, useListFilters } from "../components/ListFilters";
import { useFilter, useSort, type Facet, type Selected } from "../lib/filter";
import { Dot, Logo } from "../components/marks";
import { appIcon, faviconUrl, modelIcon, serviceIcon } from "../lib/appIcons";
import { LetterAvatar } from "../components/LetterAvatar";
import { CHECK, CLEANUP, KIND_NAME, checks, exposure, hostName, openUrl, status, type Check } from "../lib/status";
import { localVia } from "../lib/eventOrigin";
import type { Host } from "../types";
import { Badge, ChipButton, Empty, type Tone } from "../components/ui";
import { ServiceDetail } from "./ServiceDetail";
import { RereadButton, testService } from "../components/Reread";
import { ServiceEdit } from "../components/ServiceEdit";
import { Overlay } from "../components/Overlay";
import { NoteLine } from "../components/form";
import { pointConnectors } from "../lib/connectorPrefill";
import type { Note } from "../lib/forms";
import { IconGlyph } from "../components/IconPicker";
import { chosenIcon } from "../lib/machineIcons";
import { plural, tx } from "../lib/i18n";
import { PublicIgnore } from "../components/PublicIgnore";
import { CheckAccept } from "../components/CheckAccept";
import { PageFrame, type Issue } from "../components/PageFrame";
import { NewServices } from "../components/NewServices";
import { ManualActions, ManualService, type ManualInitial } from "../components/ManualService";
import { StatTile } from "../components/StatTile";
import { linkBtn, nameLink, primary, quiet } from "../lib/forms";
import { LeaveAsk, PageExit } from "../components/BackButton";
import { ServicesInstalled } from "./ServicesInstalled";
import { serviceUpdate, toolRows, useToolPrefs, type ServiceUpdate, type ToolRow } from "../lib/installedTools";
import { groupHubs, hubAgents, hubCounts, type HubAgent } from "../lib/hubAgents";
import { HubAgents } from "../components/HubAgents";
import { figures, mergePorts, toWatch } from "../lib/servicesState";
import { groupPorts, groupServices, groupsTitle, hostDomains, sections, silentPorts, toCheck, type GroupTone, type ServiceGroup } from "../lib/serviceGroups";
import { HeadTags } from "../components/HeadTags";
import { PageHead } from "../components/PageHead";
import { HistoryTile, useServicesHistory } from "../components/HistoryTile";
import { PeriodSwitch, usePeriod } from "../components/PeriodSwitch";
import type { Period } from "../lib/tileHistory";
import { isHidden, serviceKey, setServiceHidden, useServicesHidden, type HiddenMap } from "../lib/servicesHidden";
import { returnTo } from "../lib/returnTo";
import { rowIp } from "../lib/serviceCards";
import { ServicesTable, lineValue, type ServiceLine } from "../components/ServicesTable";
import { ViewToggle, useStoredView } from "../components/ViewToggle";

const ST_TONE: Record<string, Tone> = { ok: "ok", warn: "warn", bad: "bad", off: "off" };
const ST_NAME: Record<string, string> = { ok: "OK", warn: "avertissement", bad: tx("en panne"), off: tx("désactivé / non testé") };
const TYPE_NAME: Record<string, string> = { proxy: tx("Proxy NPM"), redirect: "Redirection", dead: "404", stream: "Stream", local: tx("Service") };
const EXPO: Record<string, [Tone, string, string]> = {
  prive: ["ok", tx("🔒 protégé"), tx("Seul le réseau local ou le VPN peut l'ouvrir, grâce à une liste d'accès NPM (ACL) ou à une garde LAN dans la configuration.")],
  lan: ["ok", tx("🏠 LAN"), tx("Pas joignable depuis Internet : le DNS public ne donne que des adresses privées (ou aucune), ou le site a été dit « pas exposé ».")],
  public: ["info", tx("🌍 public"), tx("Ouvert à Internet volontairement : le site est déclaré public, sans liste d'accès.")],
  ouvert: ["warn", tx("⚠ public ?"), tx("Public à confirmer : ni liste d'accès ni déclaration « public », le site est joignable depuis Internet. Si c'est voulu, « Site public voulu » dans sa fiche (Détail).")],
};
/** The name of an access without its emoji */
const expoName = (id: string): string => EXPO[id]?.[1].replace(/^\S+\s/, "") ?? id;
const domainMark = (v: string) => <Dot tone={v === "with" ? "info" : "off"} />;

function domainSource(r: Host): string {
  if (r.domains.length) return "NPM";
  return r.vhost_server === "nginx" ? "nginx" : "Apache";
}
const keyOfRow = serviceKey;

const VIEW_KEY = "myservices.services.view";

/** By application unless the machines were chosen last time, remembered in this browser only; the page works without it */
function useByMachine(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => { try { return localStorage.getItem(VIEW_KEY) === "machine"; } catch { return false; } });
  const set = (v: boolean) => { setOn(v); try { localStorage.setItem(VIEW_KEY, v ? "machine" : "app"); } catch { /* navigation privée : tant pis */ } };
  return [on, set];
}

/** Where the service is read from: its NPM entry, or the kind of service found on the machine */
const via = (r: Host) => (r.type === "local" ? localVia(r.service?.kind, r.by_agent).join(", ") : TYPE_NAME[r.type]);

/** NPM entries served without a forced SSL: the only access risk worth a mark in the list (the rest is in the window) */
function sslRisk(r: Host): string | null {
  if (r.type !== "proxy") return null;
  if (!r.ssl) return tx("sans SSL");
  return r.ssl_forced ? null : tx("SSL non forcé");
}

/** Tooltip of the « Via » badge: where the service is read from, and the real NPM target when the advanced config overrides the declared one */
function sourceTip(r: Host): string {
  const lines = [tx("Source"), tx("Lu via : {0}", via(r))];
  if (r.forward_declared) lines.push(tx("Cible réelle : {0}:{1} (advanced_config). NPM déclare {2}, ignoré.", r.ip, r.port, r.forward_declared));
  return lines.join("\n");
}

/** The small icons after the state, one gap apart: access (protected, public, public?), domains found for a machine's service (an NPM host
 *  always has its own, the « Proxy NPM » badge says it), weak HTTPS */
function Marks({ r }: Readonly<{ r: Host }>) {
  const e = exposure(r), risk = sslRisk(r), domains = r.type === "local" ? hostDomains(r) : [];
  return (
    <>
      {e && <Badge tone={EXPO[e][0]} title={`${expoName(e)}\n${EXPO[e][2]}`}>{EXPO[e][1].split(" ")[0]}</Badge>}
      {domains.length > 0 && <Badge tone="info" title={`${tx("Domaines déclarés ({0})", domainSource(r))}\n${domains.join("\n")}`}>🌐</Badge>}
      {risk && <Badge tone={r.ssl ? "warn" : "bad"} title={`${risk}\n${tx("Ouvrez la fiche pour le détail de l'accès.")}`}>🔓</Badge>}
    </>
  );
}

/** The state as one badge per piece of information (« OK · redirige » -> « OK » and « redirige »): the first in the colour of the state, then where it
 *  is read (`source`: Proxy NPM, Apache, nginx, Docker…), then the other pieces, plain */
function StateBadges({ cls, label, title, flagged = false, source }: Readonly<{ cls: string; label: string; title?: string; flagged?: boolean; source?: React.ReactNode }>) {
  const [head, ...rest] = label.split(" · ");
  return (
    <span className="inline-flex flex-wrap items-center gap-1" title={title}>
      <Badge tone={ST_TONE[cls]}>{head}{flagged && <span className="ml-1">⚑</span>}</Badge>
      {source}
      {rest.map((x) => <Badge key={x} tone="off" outline>{x}</Badge>)}
    </span>
  );
}

/** Logo du service, dans sa propre colonne pour ne pas déformer le nom ; la place est gardée quand il n'y en a pas */
function ServiceLogo({ r, auto = false }: Readonly<{ r: Host; auto?: boolean }>) {
  const chosen = auto ? undefined : chosenIcon(r.icon);   // auto: the logo the detection picks, shown by the icon picker
  if (chosen) return <span className="grid h-10 w-10 min-w-10 shrink-0 place-items-center rounded-md bg-bg2" title={chosen.label}><IconGlyph icon={chosen} size={28} /></span>;
  const src = serviceIcon(r);
  const box = "grid h-10 w-10 min-w-10 shrink-0 place-items-center rounded-md bg-bg2", domain = r.domains?.[0];
  if (src) return <span className={box} title={r.app?.label || r.service?.name}><img src={src} alt="" className="h-7 w-7 object-contain" /></span>;
  return domain ? <span className={box}><LetterAvatar domain={domain} size={28} /></span> : <span className="block h-10 w-10 shrink-0" aria-hidden />;
}

const KIND_LOGO = new Set(["docker", "apache", "nginx"]);  // types de service qui ont un logo dans public/icons

/** Every port of the service a row belongs to (itself alone when it has one port) */
function portsOf(r: Host, hosts: Host[]): Host[] {
  return mergePorts(hosts.filter((h) => h.type === "local")).find((l) => l.ports.includes(r))?.ports ?? [r];
}

/** The rows that are the same service seen from elsewhere: an NPM host and the container or process behind it (same machine, same service
 *  name, or a target on one of its ports), in both directions */
function relatedOf(r: Host, hosts: Host[]): Host[] {
  const ip = (h: Host) => h.host_ip || h.ip;
  const mine = portsOf(r, hosts), ports = new Set(mine.map((h) => h.port)), name = r.service?.name;
  return hosts.filter((h) => !mine.includes(h) && h.type !== r.type && (h.type === "local" || r.type === "local") && ip(h) && ip(h) === ip(r)
    && ((name && h.service?.name === name) || (h.port != null && ports.has(h.port))));
}

/** Port chips stay on one line while the address and the ports fit the Target column (about 38 characters, 4 ports at most), else they wrap */
const ONE_LINE_CHARS = 38;
const oneLine = (ip: string | null | undefined, ports: Host[]): boolean =>
  ports.length <= 4 && (ip ?? "").length + ports.reduce((n, p) => n + String(p.port ?? "").length + 3, 0) <= ONE_LINE_CHARS;

/** The target of a service on several ports: its address, then one chip per port in the colour of that port's state; a chip opens that port's detail */
function PortChips({ ip, ports, onPort }: Readonly<{ ip?: string | null; ports: Host[]; onPort?: (p: Host) => void }>) {
  const edge: Record<string, string> = { bad: "border-bad/60 text-bad", warn: "border-warn/60 text-warn", ok: "border-ok/40", off: "border-line text-dim" };
  return (
    <span className={`inline-flex items-center gap-1 ${oneLine(ip, ports) ? "flex-nowrap" : "flex-wrap"}`}>
      <span>{ip}</span>
      {ports.map((p) => (
        <button key={p.port} type="button" className={`shrink-0 rounded border px-1 text-[11px] leading-5 hover:border-link ${edge[status(p)[0]] ?? "border-line"}`} title={`${status(p)[1]} · ${status(p)[2]}`}
          onClick={(e) => { e.stopPropagation(); onPort?.(p); }}>:{p.port}</button>
      ))}
    </span>
  );
}

/** The target column: where the service listens, or where a redirect goes */
function targetOf(r: Host): string {
  if (r.type === "redirect") return `→ ${r.target}`;
  return r.type === "dead" ? tx("aucune (404)") : `${r.ip}:${r.port}`;
}

/** Hide a service from « To watch » or show it back, the same button as there: a service with a known problem (down, warning, point to check)
 *  is hidden until its problem changes, any other one (online, stopped on purpose) is no longer followed at all until shown back */
const ROW_BUTTON = "shrink-0 rounded-md border border-txt/25 bg-bg p-1 text-txt hover:border-link hover:text-link aria-pressed:border-link aria-pressed:text-link";

function HideToggle({ r, hidden, watched }: Readonly<{ r: Host; hidden: boolean; watched: boolean }>) {
  const toggle = (e: { stopPropagation: () => void }) => { e.stopPropagation(); void setServiceHidden(r, hostName(r), !hidden, !watched); };
  if (hidden) return <button type="button" className={`${ROW_BUTTON} !border-warn/60 !text-warn`} title={tx("Afficher de nouveau dans les alertes")} aria-label={tx("Afficher de nouveau dans les alertes")} onClick={toggle}><EyeOff size={16} aria-hidden /></button>;
  const tip = watched ? tx("Masquer des alertes et du point du menu tant que le problème ne change pas")
    : tx("Ne plus suivre ce service : plus jamais dans les alertes ni dans le point du menu, même en panne, jusqu'à ce qu'il soit réaffiché");
  return <button type="button" className={`${ROW_BUTTON} !border-ok/50 !text-ok`} title={tip} aria-label={tx("Masquer des alertes")} onClick={toggle}><Eye size={16} aria-hidden /></button>;   // open eye in green: followed, crossed eye in orange: hidden, the state at a glance
}

const TONE_ORDER = ["bad", "warn", "ok", "off"];
const SERVICE_VIEWS = ["watch", "all", "fresh", "item", "edit", "manual", "new", "installed"] as const;
/** #services/all/<key>: that service's card opened on that place; #services/manual/<key>: the settings of a declared one. #services/item and #services/edit were pages of their own: they lead to the card */
const servicePage = (view: string, r: Host) => `services/${view}/${encodeURIComponent(keyOfRow(r))}`;
const openService = (r: Host) => { location.hash = servicePage("all", r); };

const GROUP_TEXT: Record<GroupTone, string> = { ok: "text-ok", warn: "text-warn", bad: "text-bad", off: "text-muted" };
const GROUP_DOT: Record<GroupTone, string> = { ok: "bg-ok", warn: "bg-warn", bad: "bg-bad", off: "bg-dim" };
const GROUP_EDGE: Record<GroupTone, string> = { ok: "border-dim/50", warn: "border-warn/50", bad: "border-bad/60", off: "border-dim/50" };
const groupState = (g: ServiceGroup) => ({ ok: tx("En ligne"), warn: tx("À vérifier"), bad: tx("En panne"), off: tx("Désactivé") })[g.tone];

/** One row of a service's page: where the service runs; a click shows its sheet and settings under the table */
function PlaceRow({ r, ports, hidden, watched, admin, picked, onPick, onNote }: Readonly<{ r: Host; ports: Host[]; hidden: boolean; watched: boolean; admin: boolean; picked: boolean; onPick: (key: string) => void; onNote: (n: Note) => void }>) {
  const [cls, label, why] = status(r), domains = hostDomains(r), flags = checks(r).filter((k) => !CLEANUP.includes(k)).map((k) => `⚑ ${CHECK[k][0]}`), url = openUrl(r);
  return (
    <tr onClick={() => onPick(keyOfRow(r))} aria-current={picked || undefined} className={`cursor-pointer border-t border-line hover:!bg-link/10 ${picked ? "bg-link/15" : "even:bg-bg/30"} ${r.enabled ? "" : "opacity-60"}`}>
      <td className="px-3 py-1.5 font-semibold">{r.machine || rowIp(r) || "-"}</td>
      <td className="px-3 py-1.5 font-mono text-xs text-muted">{ports.length > 1 ? <PortChips ip={r.ip} ports={ports} onPort={(p) => onPick(keyOfRow(p))} /> : targetOf(r)}</td>
      <td className="px-3 py-1.5">{domains.length ? <span title={domains.join("\n")}>{domains[0]}{domains.length > 1 && <span className="ml-1 text-xs text-dim">+{domains.length - 1}</span>}</span> : <span className="text-dim">{tx("aucun")}</span>}</td>
      <td className="px-3 py-1.5"><span className="inline-flex items-center gap-1"><Marks r={r} /></span></td>
      <td className="px-3 py-1.5"><span className={hidden ? "opacity-40 grayscale" : ""}><StateBadges cls={cls} label={label} title={[label, why, ...flags].filter(Boolean).join("\n")} flagged={flags.length > 0} source={<Badge tone="off" title={sourceTip(r)}>{via(r)}</Badge>} /></span></td>
      <td className="px-3 py-1.5"><span className="flex items-center justify-end gap-2">
        {url && <a href={url} target="_blank" rel="noopener" className={ROW_BUTTON} title={tx("Ouvrir")} aria-label={tx("Ouvrir")} onClick={(e) => e.stopPropagation()}><ExternalLink size={16} aria-hidden /></a>}
        {admin && watched && exposure(r) === "ouvert" && r.domains[0] && (
          <button type="button" className={ROW_BUTTON} title={tx("Ouvert à Internet volontairement (site, blog, page de contact) : ne plus le signaler")} aria-label={tx("Site public voulu")}
            onClick={(e) => { e.stopPropagation(); void send("PUT", "services/public", { domain: r.domains[0], public: true }).catch(() => undefined); }}><Globe size={16} aria-hidden /></button>
        )}
        {admin && <HideToggle r={r} hidden={hidden} watched={watched} />}
        {admin && r.ip && r.port && <RereadButton compact label={tx("Tester {0}", hostName(r))} tip={tx("Tester ce service maintenant : connexion et page web, rien n'est enregistré")} run={testService(r.ip, r.port, r.scheme, hostName(r))} onNote={onNote} className={ROW_BUTTON} />}
      </span></td>
    </tr>
  );
}

/** The row that speaks for a service: an enabled one that opens, best on the service's first domain, else on any domain, else the first row */
function leadOf(g: ServiceGroup): Host | undefined {
  const usable = g.hosts.filter((r) => r.enabled && openUrl(r));
  return usable.find((r) => hostDomains(r).includes(g.domains[0])) ?? usable.find((r) => hostDomains(r).length) ?? usable[0] ?? g.hosts[0];
}

/** The line under a service's name when it has no domain: its address, or where a connector reads it */
function addressOf(g: ServiceGroup, lead?: Host): string {
  if (lead?.ip) {
    const port = lead.port ? `:${lead.port}` : "";
    return `${lead.machine || lead.ip}${port}`;
  }
  return g.cloud ? tx("Hébergé en ligne") : g.cards[0]?.url ?? "";
}

function whereOf(g: ServiceGroup): string {
  if (g.cloud) return "Cloud";
  if (!g.machines.length) return tx("Lu par un connecteur");
  if (g.machines.length > 3) return `${g.machines.slice(0, 3).join(", ")} ${tx("et {0} autres", g.machines.length - 3)}`;
  return g.machines.join(", ");
}

function moreDomains(n: number): string {
  if (n > 2) return tx("+{0} domaines", n - 1);
  return n === 2 ? tx("+1 domaine") : "";
}

/** A service with no row of its own takes the logo of its name; the place is kept when it has none */
function GroupLogo({ name, lead }: Readonly<{ name: string; lead?: Host }>) {
  if (lead) return <ServiceLogo r={lead} />;
  const src = appIcon([name]) ?? modelIcon(name);   // « Freebox v9 (r1) »: the photo of the model
  return src ? <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-bg2"><img src={src} alt="" className="h-7 w-7 object-contain" /></span> : <span className="block h-10 w-10 shrink-0" aria-hidden />;
}

/** The places of an opened card: a row per place, or the connector cards of a service that runs on no machine */
function PlacesTable({ g, hiddenMap, watchKeys, admin, sheetKey, onPick, onNote }: Readonly<{ g: ServiceGroup; hiddenMap: HiddenMap; watchKeys: Set<string>; admin: boolean; sheetKey: string | null; onPick: (key: string) => void; onNote: (n: Note) => void }>) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-card">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-muted">{[tx("Machine"), tx("Adresse"), tx("Domaine"), tx("Accès"), tx("État"), ""].map((h) => <th key={h} className="px-3 py-1.5 font-semibold">{h}</th>)}</tr></thead>
        <tbody>
          {mergePorts(g.hosts).map(({ lead: r, ports }) => {
            const picked = ports.some((p) => keyOfRow(p) === sheetKey);
            return <PlaceRow key={keyOfRow(r)} r={r} ports={ports} hidden={isHidden(r, hiddenMap)} watched={watchKeys.has(keyOfRow(r))} admin={admin} picked={picked} onPick={onPick} onNote={onNote} />;
          })}
          {!g.hosts.length && g.cards.map((c) => (   // read by a connector only: the same columns, nothing runs on a machine
            <tr key={c.name} className="border-t border-line">
              <td className="px-3 py-1.5 font-semibold">{g.cloud ? "Cloud" : tx("Lu par un connecteur")}</td>
              <td className="px-3 py-1.5 font-mono text-xs text-muted">{c.url || tx("Hébergé en ligne")}</td>
              <td className="px-3 py-1.5 text-dim">{tx("aucun")}</td>
              <td className="px-3 py-1.5">{g.cloud ? tx("Internet") : tx("Local")}</td>
              <td className="px-3 py-1.5"><Badge tone={ST_TONE[g.tone]}>{groupState(g)}</Badge></td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The place a page opens on: the one the address names, else the row that speaks for the service */
function firstSheet(g: ServiceGroup, focusKey: string): string | null {
  if (g.hosts.some((r) => keyOfRow(r) === focusKey)) return focusKey;
  const lead = leadOf(g) ?? g.hosts[0];
  return lead ? keyOfRow(lead) : null;
}

/** What turned a service « À vérifier », and where */
const reasonsOf = (g: ServiceGroup) => g.hosts.filter((r) => status(r)[0] !== "off").flatMap((r) => checks(r).filter((k) => !CLEANUP.includes(k)).map((k) => ({ k, r, where: hostDomains(r)[0] ?? targetOf(r) })));

/** The address of a service's own page: on its row that speaks for it, else (read by a connector only) on the group */
const groupPage = (g: ServiceGroup) => `#services/all/${encodeURIComponent(g.hosts.length ? keyOfRow(leadOf(g) ?? g.hosts[0]) : g.key)}`;

/** A service's own page (#services/all/<place>), alone in a frame: where it runs, the full sheet of the place picked, then its settings */
function ServicePage({ g, hosts, agents, focusKey, hiddenMap, watchKeys, admin }: Readonly<{ g: ServiceGroup; hosts: Host[]; agents: HubAgent[]; focusKey: string; hiddenMap: HiddenMap; watchKeys: Set<string>; admin: boolean }>) {
  const [note, setNote] = useState<Note>(null), [dirty, setDirty] = useState(false), [pending, setPending] = useState<(() => void) | null>(null), [saved, setSaved] = useState(0);
  const [editing, setEditing] = useState(false);
  const sheetKey = firstSheet(g, focusKey), sheet = g.hosts.find((r) => keyOfRow(r) === sheetKey);
  const guard = (go: () => void) => (dirty ? setPending(() => go) : go());   // unsaved settings: ask before they are lost
  const way = returnTo((h) => h.startsWith("#services/all/"), "services/all"), back = way.go;   // the page it was opened from, else the list
  const pick = (key: string) => { if (key !== sheetKey) guard(() => location.replace(`#services/all/${encodeURIComponent(key)}`)); };
  const lead = leadOf(g), url = lead ? openUrl(lead) : g.cards[0]?.url, reasons = reasonsOf(g), silent = silentPorts(g);
  return (
    <div className="flex flex-col gap-3 py-4">
      <PageExit label={way.label} onLeave={() => guard(back)} />
      {pending && !editing && <LeaveAsk onQuit={() => { setPending(null); setDirty(false); pending(); }} onStay={() => setPending(null)} />}
      <section className="flex flex-col gap-4 rounded-xl border border-link bg-bg2 p-3 ring-2 ring-link sm:p-4" aria-label={g.name}>
        <div className="flex flex-wrap items-center gap-3">
          <GroupLogo name={g.name} lead={lead} />
          <span className="min-w-0"><h1 className="text-xl font-bold">{g.name}</h1><span className="block text-xs text-muted">{whereOf(g)}</span></span>
          <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-bold ${GROUP_TEXT[g.tone]}`}><span className={`h-2 w-2 rounded-full ${GROUP_DOT[g.tone]}`} aria-hidden />{groupState(g)}</span>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {url && <a href={url} target="_blank" rel="noopener" className={`${quiet} no-underline`}>{(g.domains[0] ?? addressOf(g, lead))}<ExternalLink size={13} aria-hidden /></a>}
            {g.cards.length > 0 && <a href="#settings/connectors" onClick={() => pointConnectors([g.cards[0].connector])} className={`${quiet} no-underline`}>{tx("Connecteur {0}", g.cards[0].label)}</a>}
            {g.cards.some((c) => c.connector === "netatmo") && <a href="#domotique/netatmo" className={`${quiet} no-underline`}>{tx("Ouvrir la page")}</a>}
            {sheet && admin && <button type="button" className={quiet} onClick={() => setEditing(true)}><SlidersHorizontal size={14} aria-hidden />{tx("Réglages")}</button>}
          </span>
        </div>
        {reasons.length + silent.length > 0 && <div className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2">
          <h4 className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-warn"><AlertTriangle size={14} aria-hidden />{tx("À vérifier")}</h4>
          <ul className="divide-y divide-warn/20 text-sm">{reasons.map(({ k, r, where }) => <li key={`${k}:${where}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1"><span><b>{CHECK[k][0]}</b> <span className="text-muted">({where})</span> : {CHECK[k][1]}</span>{admin && <CheckAccept r={r} k={k} />}</li>)}
            {silent.map((r) => <li key={keyOfRow(r)} className="py-1"><b>{r.machine || r.ip}</b> : {status(r)[2]}</li>)}</ul>
        </div>}
        {g.problems.length > 0 && <div className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2">
          <h4 className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-warn"><AlertTriangle size={14} aria-hidden />{tx("À regarder")}</h4>
          <ul className="divide-y divide-warn/20 text-sm">{g.problems.map((p) => <li key={p} className="py-1">{p}</li>)}</ul>
        </div>}
        <PageSection title={tx("Où il tourne")}>
          <PlacesTable g={g} hiddenMap={hiddenMap} watchKeys={watchKeys} admin={admin} sheetKey={sheetKey} onPick={pick} onNote={setNote} />
          <NoteLine note={note} />
        </PageSection>
        {agents.length > 0 && <PageSection title={tx("Agents ({0})", agents.length)}><HubAgents agents={agents} /></PageSection>}
        {sheet && <PageSection title={tx("Fiche")}>
          {admin && sheet.manual && sheet.ip && sheet.port && <ManualActions r={sheet} onEdit={() => guard(() => { location.hash = servicePage("manual", sheet); })} />}
          <ServiceDetail r={sheet} admin={admin} ports={portsOf(sheet, hosts)} related={relatedOf(sheet, hosts)} onOpen={(h) => guard(() => openService(h))} />
        </PageSection>}
      </section>
      {editing && sheet && admin && <SettingsOverlay r={sheet} saved={saved} onDirty={setDirty} guard={guard} ask={pending && <LeaveAsk onQuit={() => { setPending(null); setDirty(false); pending(); }} onStay={() => setPending(null)} />}
        onDone={(wasSaved) => { setDirty(false); setEditing(false); if (wasSaved) setSaved(saved + 1); }} />}
    </div>
  );
}

/** The settings of the place picked, in a form window (closed by its own Save or Cancel only): Cancel with changes not saved asks first (« ask », shown in the window) */
function SettingsOverlay({ r, saved, onDirty, guard, ask, onDone }: Readonly<{ r: Host; saved: number; onDirty: (d: boolean) => void; guard: (go: () => void) => void; ask: ReactNode; onDone: (saved: boolean) => void }>) {
  const close = () => guard(() => onDone(false));
  return (
    <Overlay medium form title={<><SlidersHorizontal size={18} aria-hidden />{tx("Réglages")}<span className="font-normal text-muted">{r.name}</span></>} onClose={close}>
      <div className="mt-3 flex flex-col gap-3">
        {ask}
        <ServiceEdit key={`${keyOfRow(r)}#${saved}`} r={r} logo={<ServiceLogo r={r} auto />} onDirty={onDirty} onClose={() => onDone(true)} onCancel={close} />
      </div>
    </Overlay>
  );
}

/** A titled part of a service's page */
function PageSection({ title, children }: Readonly<{ title: string; children: React.ReactNode }>) {
  return <div className="flex flex-col gap-2"><h2 className="text-xs font-bold uppercase tracking-wide text-muted">{title}</h2>{children}</div>;
}

/** Where a service opens: its link, the text of it (first domain, else its address), and its small icon */
function siteOf(g: ServiceGroup, lead?: Host): { url?: string; text: string; mark: ReactNode } {
  const favicon = g.hosts.find((r) => r.favicon)?.favicon;
  const icon = favicon ? faviconUrl(favicon) : g.hosts.map((r) => serviceIcon(r)).find(Boolean);   // no icon read: the logo of the app recognised
  const letter = g.domains[0] && <LetterAvatar domain={g.domains[0]} size={14} />;
  return { url: (lead ? openUrl(lead) : g.cards[0]?.url) || undefined, text: g.domains[0] ?? addressOf(g, lead), mark: icon ? <img src={icon} alt="" className="h-3.5 w-3.5 shrink-0 object-contain" /> : letter };
}

const StateMark = ({ g }: Readonly<{ g: ServiceGroup }>) => (
  <span className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-bold ${GROUP_TEXT[g.tone]}`}><span className={`h-2 w-2 rounded-full ${GROUP_DOT[g.tone]}`} aria-hidden />{groupState(g)}</span>
);

interface Extras { upd: ServiceUpdate | null; agents: { agents: number; updates: number } }
/** What is good to know: an update waiting, the agents it manages */
function Notes({ upd, agents }: Readonly<Extras>) {
  return (
    <>
      {upd && <Badge tone="warn" outline title={tx("Version {0}, dernière stable {1}", upd.version, upd.latest)}>{tx("MAJ disponible")}</Badge>}
      {agents.agents > 0 && <Badge tone={agents.updates ? "warn" : "off"} outline title={agents.updates ? plural(agents.updates, "agent à mettre à jour", "agents à mettre à jour") : undefined}>{plural(agents.agents, "agent")}</Badge>}
    </>
  );
}

/** A service as a line of the table: what its card shows, and how it can be reached */
function lineOf(g: ServiceGroup, extras: Extras): ServiceLine {
  const lead = leadOf(g), site = siteOf(g, lead);
  const access = [...new Set(g.hosts.flatMap((r) => exposure(r) ?? []))].map((id) => ({ id, tone: EXPO[id][0], label: expoName(id), tip: EXPO[id][2] }));
  return { key: g.key, name: g.name, page: groupPage(g), logo: <GroupLogo name={g.name} lead={lead} />, tone: g.tone, state: <StateMark g={g} />, address: site.text, mark: site.mark, url: site.url,
    domains: g.domains, where: whereOf(g), machines: g.machines, ports: groupPorts(g), access, notes: <Notes {...extras} /> };
}

/** One service: the top opens its own page, the link under its name opens the service itself */
function ServiceCard({ g, upd, agents }: Readonly<{ g: ServiceGroup } & Extras>) {
  const lead = leadOf(g);
  const { url, text, mark } = siteOf(g, lead);
  const label = <>{mark}<span className="min-w-0 break-words">{text}</span></>;
  const ports = groupPorts(g);
  const more = [moreDomains(g.domains.length), g.hosts.some((r) => exposure(r) === "public" || exposure(r) === "ouvert") ? tx("Public") : ""].filter(Boolean).join(" · ");
  return (
    <article className={`min-w-0 rounded-xl border bg-bg2 ${GROUP_EDGE[g.tone]}`}>
      <button type="button" onClick={() => { location.hash = groupPage(g); }} title={tx("Ouvrir la page du service")} className="group flex w-full items-center gap-2.5 rounded-t-xl px-3 pt-2.5 text-left hover:bg-link/10">
        <GroupLogo name={g.name} lead={lead} />
        <span className="min-w-0 flex-1"><b className="block truncate text-sm">{g.name}</b><span className="block truncate text-xs text-muted" title={g.machines.join(", ")}>{whereOf(g)}</span></span>
        <StateMark g={g} />
        <ChevronDown size={18} className="shrink-0 -rotate-90 text-muted group-hover:text-link" aria-hidden />
      </button>
      <div className={`flex min-w-0 flex-wrap items-center gap-x-2 px-3 pl-[3.875rem] pt-0.5 text-xs ${ports.length > 1 ? "" : "pb-2.5"}`}>
        {url ? <a href={url} target="_blank" rel="noopener" className={`${nameLink} inline-flex min-w-0 items-center gap-1 font-semibold`}>{label}<ExternalLink size={12} className="shrink-0" aria-hidden /></a> : <span className="inline-flex min-w-0 items-center gap-1 text-muted">{label}</span>}
        <Notes upd={upd} agents={agents} />
        {more && <span className="ml-auto shrink-0 text-muted">{more}</span>}
      </div>
      {ports.length > 1 && <p className="truncate px-3 pb-2.5 pl-[3.875rem] font-mono text-xs text-muted" title={tx("Ports : {0}", ports.join(", "))}>{ports.map((p) => `:${p}`).join(" ")}</p>}
    </article>
  );
}

/** In alert, as the menu's dot counts it: down, in warning or with a point to check, unless hidden from the alerts */
const alertMark = () => <Dot tone="bad" />;
const todoMark = () => <Dot tone="warn" />;
const cloudMark = () => <Dot tone="info" />;
const statusMark = (v: string) => <Dot tone={v as Tone} />;
const checkMark = (v: string) => <Dot tone={CLEANUP.includes(v as Check) ? "off" : "warn"} />;
const appMark = (v: string) => { const i = appIcon([v]); return i ? <Logo src={i} /> : null; };
/** The « Domain » facet: a service hosted online has neither value */
function domainFacet(g: ServiceGroup): string {
  if (g.cloud) return "";
  return g.domains.length ? "with" : "without";
}
/** A service in alert, as the menu's dot and the home page count them: down or with a warning, not hidden from the alerts. A service that is
 *  OK with a remark (certificate, web check…) is under « À vérifier », not here. */
export const alerting = (r: Host, hidden: HiddenMap): boolean => { const c = status(r)[0]; return (c === "bad" || c === "warn") && !isHidden(r, hidden); };

/** « dont 2 masqués » under a tile that counts services hidden from « To watch »; undefined when it counts none (the tile then says its change) */
const hiddenNote = (n: number, why = ""): string | undefined => [why, n > 0 ? tx("dont {0}", plural(n, "masqué")) : ""].filter(Boolean).join(" · ") || undefined;

/** What to look at, one line per kind: the services down, then the ones with a warning, those hidden from the alerts left out; each filters the list */
export function serviceIssues(groups: ServiceGroup[], hidden: HiddenMap, show: (sel: Selected) => void): Issue[] {
  const inState = (cls: string) => groups.filter((g) => g.hosts.some((r) => alerting(r, hidden) && status(r)[0] === cls));
  const line = (cls: "bad" | "warn", title: (n: number) => string): Issue[] => {
    const list = inState(cls);
    return list.length ? [{ key: cls, sev: cls, title: title(list.length), detail: list.map((g) => g.name).join(", "), open: () => show({ alert: ["on"], status: [cls] }) }] : [];
  };
  return [...line("bad", (n) => plural(n, "service en panne", "services en panne")), ...line("warn", (n) => plural(n, "service en avertissement", "services en avertissement"))];
}

/** The figures, with their history over the period; each filters the list. Online, down and warning count every service followed, as their
 *  history and the health tile do, and say how many of them are hidden from « To watch »; « to check » leaves the hidden ones out. */
function Figures({ hosts, hidden, generated, hours, sel, show }: Readonly<{ hosts: Host[]; hidden: HiddenMap; generated: string; hours: Period; sel: Selected; show: (sel: Selected) => void }>) {
  const hist = useServicesHistory(hours, generated), now = Math.floor(Date.now() / 1000);
  const every = figures(hosts), fig = figures(hosts.filter((r) => !isHidden(r, hidden)));
  const followed = every.ok + every.warn + every.bad, health = followed ? Math.round((every.ok / followed) * 100) : 0;
  const picked = (key: string, value: string) => Object.keys(sel).length === 1 && sel[key]?.length === 1 && sel[key][0] === value;
  /** A click filters the list on the figure, a second one shows everything again */
  const tile = (n: number, key: string, value: string) => { const on = picked(key, value); return { pressed: on, onClick: n || on ? () => show(on ? {} : { [key]: [value] }) : undefined }; };
  return (
    <>
      <HistoryTile n={every.ok} label={tx("En ligne")} tone="ok" fact={hiddenNote(every.ok - fig.ok)} kind="curve" points={hist?.up ?? null} hours={hours} now={now} figure={(p) => p[1]} fmt={(p) => `${p[1]}/${p[2]}`} goodHigh {...tile(every.ok, "status", "ok")} />
      <HistoryTile n={every.bad} label={tx("En panne")} tone={every.bad ? "bad" : undefined} fact={hiddenNote(every.bad - fig.bad)} kind="strip" points={hist?.up ?? null} hours={hours} now={now} figure={(p) => p[2] - p[1]} fmt={(p) => tx("{0} en panne", p[2] - p[1])} goodHigh={false} {...tile(every.bad, "status", "bad")} />
      <HistoryTile n={every.warn} label={tx("Avertissement")} tone={every.warn ? "warn" : undefined} fact={hiddenNote(every.warn - fig.warn, every.warnWhy.join(", ")) ?? ""} kind="strip" points={hist?.warn ?? null} hours={hours} now={now} figure={(p) => p[2] - p[1]} fmt={(p) => tx("{0} en avertissement", p[2] - p[1])} goodHigh={false} {...tile(every.warn, "status", "warn")} />
      <HistoryTile n={followed ? `${health} %` : "-"} label={tx("Santé des services")} tone={followed ? scoreTone(health, 90, 70) : undefined} fact={tx("{0} en avertissement · {1} en panne", every.warn, every.bad)} scale={100} kind="curve" points={hist?.health ?? null} hours={hours} now={now} figure={(p) => p[1]} fmt={(p) => `${p[1]} %`} goodHigh />
      <StatTile n={fig.toCheck} label={tx("À vérifier")} tone={fig.toCheck ? "warn" : undefined} sub={fig.checkWhy.map((k) => CHECK[k][0]).join(", ") || tx("rien à confirmer")} {...tile(fig.toCheck, "todo", "on")} />
    </>
  );
}

const GRID = "grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr))]";

/** The parts that are no service by themselves (a proxy's database, a runner…), folded at the bottom; a filter opens them */
function TechParts({ groups, open, onToggle, list }: Readonly<{ groups: ServiceGroup[]; open: boolean; onToggle: () => void; list: (groups: ServiceGroup[]) => ReactNode }>) {
  if (!groups.length) return null;
  return (
    <section aria-label={tx("Composants techniques")} className="rounded-xl border border-line">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-link/10">
        <span><b className="text-sm">{tx("Composants techniques")}</b> <span className="text-xs text-muted">{tx("{0} éléments utiles à tes services, mais qui n'en sont pas", groups.reduce((n, g) => n + g.hosts.length, 0))}</span></span>
        <ChevronDown size={18} className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && <div className="p-3 pt-1">{list(groups)}</div>}
    </section>
  );
}

/** #services/all/<key>: that service's own page, on that place (a link from the home page, a card of the list); the list keeps its filter meanwhile */
function pointedService(route: string, groups: ServiceGroup[]): [string, ServiceGroup | undefined] {
  if (!route.startsWith("#services/all/")) return ["", undefined];
  const key = decodeURIComponent(route.split("/")[2] ?? "");
  return [key, groups.find((g) => g.key === key || g.hosts.some((r) => keyOfRow(r) === key))];
}

/** Services › Installed by hand is a page of its own: sent there before the list and its filters */
export function Services(props: Readonly<{ snap: Snapshot; initial?: Selected; route: string }>) {
  return props.route.startsWith("#services/installed") ? <ServicesInstalled snap={props.snap} /> : <ServiceList {...props} />;
}

function ServiceList({ snap, initial, route }: Readonly<{ snap: Snapshot; initial?: Selected; route: string }>) {
  const hiddenMap = useServicesHidden();
  const machines = useMemo(() => new Map(snap.data.machine_list.map((m) => [m.ip, m.name])), [snap.data.machine_list]);
  const groups = useMemo(() => groupServices(snap.data.hosts, snap.data.services_status ?? [], (r) => isHidden(r, hiddenMap)), [snap.data.hosts, snap.data.services_status, hiddenMap]);
  const prefs = useToolPrefs();
  const tools: ToolRow[] = useMemo(() => toolRows(snap.health, prefs), [snap.health, prefs]);
  const facets = useMemo((): Facet<ServiceGroup>[] => [
    { key: "todo", label: tx("Alertes"), get: (g) => (toCheck(g) ? "on" : ""), name: () => tx("à vérifier"), mark: todoMark },
    { key: "expo", label: tx("Accès"), get: (g) => [...new Set(g.hosts.flatMap((r) => exposure(r) ?? []))], name: (v) => expoName(v), order: ["public", "ouvert", "prive", "lan"] },
    { key: "accepted", label: tx("Validés"), get: (g) => (g.hosts.some((r) => r.accepted?.length) ? "on" : ""), name: () => tx("points validés") },
    { key: "domain", label: tx("Domaine"), get: domainFacet, name: (v) => (v === "with" ? tx("avec domaine") : tx("sans domaine")), order: ["with", "without"],
      mark: domainMark },
    { key: "cloud", label: "Cloud", get: (g) => (g.cloud ? "on" : ""), name: () => "Cloud", mark: cloudMark },
    { key: "alert", label: tx("Seulement"), get: (g) => (g.hosts.some((r) => alerting(r, hiddenMap)) ? "on" : ""), name: () => tx("en alerte"), mark: alertMark },   // ticked by the menu's dot (DOT_FILTER) and the old « To watch » address
    { key: "src", label: tx("Source"), get: (g) => [...new Set(g.hosts.map((r) => (r.type === "local" ? "local" : "npm")))], name: (v) => (v === "npm" ? "NPM" : tx("Services")), order: ["npm", "local"],
      mark: (v) => (v === "npm" ? <Logo src={`${import.meta.env.BASE_URL}icons/nginx-proxy-manager.svg`} /> : <Dot tone="info" />) },
    { key: "status", label: tx("État"), get: (g) => [...new Set(g.hosts.map((r) => status(r)[0]))], name: (v) => ST_NAME[v] || v, order: ["bad", "warn", "ok", "off"], mark: statusMark },
    { key: "check", label: tx("Points"), get: (g) => [...new Set(g.hosts.flatMap(checks))], name: (v) => CHECK[v as Check]?.[0] || v, mark: checkMark },
    { key: "machine", label: tx("Machine"), get: (g) => g.hosts.map(rowIp), name: (v) => machines.get(v) || v },
    { key: "cat", label: tx("Catégorie"), get: (g) => g.hosts.map((r) => r.category || "") },
    { key: "app", label: tx("Appli"), get: (g) => g.hosts.map((r) => r.app?.label || ""), mark: appMark },
    { key: "kind", label: tx("Type"), get: (g) => g.hosts.map((r) => r.service?.kind || ""), name: (v) => KIND_NAME[v] || v,
      mark: (v) => (KIND_LOGO.has(v) ? <Logo src={`${import.meta.env.BASE_URL}icons/${v}.svg`} /> : null) },
  ], [machines, hiddenMap]);
  const text = useCallback((g: ServiceGroup) => [g.name, ...g.domains, ...g.machines, ...g.hosts.flatMap((r) => [r.name, r.ip, r.port, r.target, r.category, r.service?.name, r.service?.image, r.service?.title, r.description])].join(" "), []);
  // Everything shows by default; a filter asked elsewhere (home page counter, machine) is kept as it is
  const f = useFilter(groups, facets, text, route.startsWith("#services/watch") ? { alert: ["on"] } : initial);   // the old « To watch » address: the alerts
  const [byMachine, setByMachine] = useByMachine(), [techOpen, setTechOpen] = useState(false);
  const sorted = useMemo(() => f.shown.toSorted((a, b) => TONE_ORDER.indexOf(a.tone) - TONE_ORDER.indexOf(b.tone)), [f.shown]);   // trouble first
  const shownReal = sorted.filter((g) => !g.tech), shownTech = sorted.filter((g) => g.tech);
  const [focusKey, focused] = pointedService(route, groups);
  const agentsOf = (g: ServiceGroup) => hubAgents(groupHubs(g, tools), tools, snap.data.hosts);
  const extrasOf = (g: ServiceGroup): Extras => ({ upd: serviceUpdate(g.cards, snap.health), agents: hubCounts(agentsOf(g)) });
  const [layout, setLayout] = useStoredView("myservices.services.layout", "cards");
  const lines = layout === "table" ? f.shown.map((g) => lineOf(g, extrasOf(g))) : [];
  const sort = useSort(lines, lineValue, "");
  /** The services of a section, as cards or as a table (on a phone, always as cards) */
  const list = (part: ServiceGroup[]) => {
    const cards = <div className={GRID}>{part.map((g) => <ServiceCard key={g.key} g={g} {...extrasOf(g)} />)}</div>;
    if (layout === "cards") return cards;
    const keys = new Set(part.map((g) => g.key));
    return <><div className="hidden md:block"><ServicesTable lines={sort.sorted.filter((l) => keys.has(l.key))} sort={sort} /></div><div className="md:hidden">{cards}</div></>;
  };
  const viewButton = (on: boolean, label: string, Icon: typeof Layers, pick: boolean) => (
    <ChipButton on={on} mark={<Icon size={14} aria-hidden />} label={label} onClick={() => setByMachine(pick)} />
  );

  const [hours, setHours] = usePeriod();
  const every = figures(snap.data.hosts), watchAll = toWatch(snap.data.hosts), admin = snap.me.role === "admin";   // the tiles leave out the services hidden from « To watch », the header counts them all
  const watchKeys = new Set(watchAll.map(keyOfRow));
  const real = groups.filter((g) => !g.tech).length;
  const filters = useListFilters({ ...f, shown: shownReal, total: real }, { placeholder: tx("Nom, domaine, IP…"), menus: ["machine", "cat", "app", "kind", "check"], aside: (
    <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <ViewToggle view={layout} onPick={setLayout} />
      <fieldset className="m-0 inline-flex gap-1.5 border-0 p-0" aria-label={tx("Regroupement")}>
        {viewButton(!byMachine, tx("Par application"), Layers, false)}{viewButton(byMachine, tx("Par machine"), Server, true)}
      </fieldset>
    </span>) });
  const view = usePageView(route, "services", SERVICE_VIEWS, "all");   // « To watch » is no longer a page: the alerts are a filter of the list
  const pageKey = route.split("/")[2] ?? "", moved = view === "item" || view === "edit";
  useEffect(() => { if (moved) location.replace(`#services/all/${pageKey}`); }, [moved, pageKey]);
  if (moved) return null;
  const page = view === "manual" ? snap.data.hosts.find((r) => keyOfRow(r) === decodeURIComponent(pageKey)) : undefined;
  if (view === "new" || page) return <ServicePageSettings r={page} snap={snap} />;
  if (view === "all" && focused) return <ServicePage key={focused.key} g={focused} hosts={snap.data.hosts} agents={agentsOf(focused)} focusKey={focusKey} hiddenMap={hiddenMap} watchKeys={watchKeys} admin={admin} />;
  if (view === "fresh" && admin) return (
    <PageFrame head={<PageHead icon={Sparkles} title={tx("Nouveaux services")} tags={<HeadTags at={snap.data.generated} />} />}><NewServices generated={snap.data.generated} /></PageFrame>
  );
  if (view !== "watch" && view !== "all") return <Empty>{tx("Ce service n'existe plus.")} <a href="#services/all" className={linkBtn}>{tx("Tous les services")}</a></Empty>;
  const show = (sel: Selected) => { f.setQuery(""); f.setSel(sel); };
  const head = <PageHead icon={Boxes} title={tx("Services")} tags={<><HeadTags counts={[groupsTitle(groups), tx("{0} machines", every.machines)]} at={snap.data.generated} />{admin && <PublicIgnore />}</>}
    actions={<>{admin && <a href="#services/new" className={`${primary} py-1 no-underline`} title={tx("Déclarer un service que la détection ne voit pas")}><Plus size={14} aria-hidden />{tx("Service")}</a>}<PeriodSwitch value={hours} onChange={setHours} /></>} />;
  return (
    <PageFrame head={head} issues={serviceIssues(groups, hiddenMap, show)}
      figures={<Figures hosts={snap.data.hosts} hidden={hiddenMap} generated={snap.data.generated} hours={hours} sel={f.sel} show={show} />}>
      <ListCard title={tx("Services")} n={shownReal.length} tools={filters.tools} panel={filters.panel}><div className="flex flex-col gap-4 p-4">
        {f.shown.length === 0 && <p className="text-sm text-muted">{tx("Aucun service pour ce filtre.")}</p>}
        {sections(shownReal, byMachine).map((s) => (
          <section key={s.title} aria-label={s.title}>
            <h2 className="mb-2 flex items-baseline gap-2 text-sm font-bold">{s.title}<span className="text-xs font-normal text-muted">{s.groups.length}</span></h2>
            {list(s.groups)}
          </section>
        ))}
        <TechParts groups={shownTech} open={techOpen || f.active > 0} onToggle={() => setTechOpen(!techOpen)} list={list} />
      </div></ListCard>
    </PageFrame>
  );
}

/** The settings of a declared service (#services/manual/<key>), or a new one to declare (#services/new) */
function ServicePageSettings({ r, snap }: Readonly<{ r?: Host; snap: Snapshot }>) {
  const back = () => { location.hash = r ? servicePage("all", r) : "services/all"; };
  const initial: ManualInitial | undefined = r?.ip && r.port ? { name: hostName(r), ip: r.ip, port: r.port, scheme: r.scheme ?? "http" } : undefined;
  return (
    <div className="flex flex-col gap-4 py-4">
      <ManualService machines={snap.data.machine_list.filter((m) => !m.disabled)} initial={initial} onDone={back} onClose={back} />
    </div>
  );
}
