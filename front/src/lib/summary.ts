// Accueil : ce qui demande l'attention (tous onglets confondus, trié par gravité) et le paragraphe des dernières 24 h.
// Texte en phrases, avec les noms (3 au plus, puis « … et N autres ») ; **gras** rendu par <Rich>.
import { serviceKey } from "./servicesHidden";
import type { Backups, Connector, Data, Event, Events, Health, HealthHost, Host, Level } from "../types";
import type { Selected } from "./filter";
import { splitHostName } from "./format";
import { CHECK, CLEANUP, certIssue, checks, dnsDown, dnsSync, errText, hostName, status } from "./status";
import { plural, tx } from "./i18n";
import { healthCauses, healthHelp } from "./machineWatch";
import type { Editor } from "./editors";
import { machineTag } from "./richText";
import { localVia } from "./eventOrigin";

export type TabId = "home" | "history" | "machines" | "services" | "domotique" | "cloudflare" | "ai" | "stream" | "security" | "virtualization" | "network" | "dns" | "traffic" | "backups" | "diagrams" | "settings";

/** The families the attention card is sorted into */
export type Category = "machines" | "services" | "sante" | "dns" | "sauvegardes" | "connecteurs";

export interface Attention {
  category: Category;
  level: "crit" | "warn";
  text: string;
  tab: TabId;
  action: string;   // the button's label: where the line leads (« Voir la machine », « Voir le jeu »…)
  sel?: Selected;   // filter applied on arrival in the tab (the line lands on what it talks about)
  href?: string;  // adresse exacte (ex. « settings/machines ») quand l'onglet ne suffit pas
  edit?: Editor;  // the window the button opens over Home (a connector): no page left, closing it is back on the dashboard
  dot?: string;   // the menu entry that carries the dot when it is not the tab's own entry (« connectors » for a connector in trouble)
  help?: string;  // the hint under the line when it depends on the cause (health); absent: the hint of its category, "" none
  via?: string[]; // what read the line (same labels as the Historique's « Lu par »): absent where the source is already obvious (ping, AdGuard…)
}

export interface Inputs {
  data: Data;
  health?: Health | null;
  backups?: Backups | null;
  events?: Event[]; // watcher + santé, toutes dates
  labels?: Events["labels"];
  now?: number;
}

/** « **A**, **B**, **C** … et 2 autres » */
export function names(list: string[], max = 3): string {
  const shown = list.slice(0, max).map((n) => `**${n}**`).join(", ");
  return list.length > max ? tx("{0} … et {1} autre{2}", shown, list.length - max, list.length - max > 1 ? "s" : "") : shown;
}

export { plural };   // moved to lib/i18n (usable from any module without an import cycle); kept here for its importers


const machineOf = (h: HealthHost) => splitHostName(h.name)[0];


/** Message technique raccourci (erreur SSH brute…) : le détail reste dans l'onglet */
function short(msg: string, max = 70): string {
  return msg.length > max ? `${msg.slice(0, max - 1).trimEnd()}…` : msg;
}

function healthLevel(h: HealthHost): Level | "na" {
  return h.reachable === false ? "down" : h.level || "ok";
}

/** Machines tab filtered on the Santé facet: the machines whose health is not « ok », the ones the menu's dot lists */
const HEALTH_SEL: Selected = { health: ["warn", "crit", "down", "reboot"] };   // reboot: a restart asked, a yellow dot of its own

/** What a click on a menu dot filters its page on, by menu entry: exactly what the dot's tooltip lists, so the dot and the list agree.
 *  Machines: the Santé facet, not « Alertes » (the wider « À surveiller » column); Services: its « Alertes » facet (down or warning, not
 *  hidden from the alerts, see tabs/Services alerting). An entry absent here (Connecteurs) opens on its address. */
export const DOT_FILTER: Partial<Record<string, Selected>> = {
  machines: HEALTH_SEL, services: { alert: ["on"] }, network: { alert: ["on"] }, backups: { alerts: ["on"] }, dns: { alerts: ["on"] },
};

/** Lines shown one by one above that many NPM entries in warning they are grouped: the home page stays short */
const NPM_LINES = 3;
/** The service in the list, opened on what to check */
const serviceHref = (r: Host) => `services/all/${encodeURIComponent(serviceKey(r))}`;

/** What read this service row: NPM for a proxied entry, else what read the local port (localVia) */
const rowVia = (r: Host): string[] => (r.type === "local" ? localVia(r.service?.kind, r.by_agent) : ["NPM"]);

/** The NPM admin page that lists each kind of entry */
const NPM_TAB: Partial<Record<Host["type"], string>> = { proxy: "Proxy Hosts", redirect: "Redirection Hosts", dead: "404 Hosts", stream: "Streams" };

/** NPM entries in warning: each with its exact reason and its link, or one line when there are many */
function npmWarnings(hosts: Host[]): Attention[] {
  const warn = hosts.filter((r) => r.type !== "local" && r.enabled && !r.paused && status(r)[0] === "warn"), sel = { src: ["npm"], status: ["warn"] };
  if (warn.length > NPM_LINES)
    return [{ category: "services", level: "warn", text: tx("{0} NPM avec avertissement : {1}", plural(warn.length, "entrée"), names(warn.map(hostName))), tab: "services", action: tx("Voir les entrées"), sel }];
  return warn.map((r) => {
    const found = checks(r);
    const why = found.filter((k) => !CLEANUP.includes(k)).map((k) => CHECK[k][0]).join(", ") || status(r)[1];
    const where = `${r.npm ?? "NPM"}, ${NPM_TAB[r.type] ?? "Proxy Hosts"} n° ${String(r.id).split("/").pop()}`;   // which NPM and where in it: several NPM can be read
    const help = found.includes("dns") ? tx("Crée ce nom dans la zone DNS du domaine, ou retire l'entrée de NPM si elle ne sert plus ({0}).", where) : undefined;   // not « check the service runs »: nothing runs behind a missing name
    return { category: "services", level: "warn", text: tx("**{0}** : {1}", hostName(r), why), tab: "services", action: tx("Voir le service"), sel, href: serviceHref(r), via: rowVia(r), help };
  });
}

/** A machine whose health needs a look: its name, the exact trouble, and a link to the frame of its page that explains it */
function healthLine(h: HealthHost, l: "down" | "crit" | "warn", data: Data): Attention {
  const ip = splitHostName(h.name)[1], name = data.machine_list.find((m) => m.ip === ip)?.name || machineOf(h);
  const base = { category: "sante" as const, level: l === "warn" ? "warn" as const : "crit" as const, tab: "machines" as const, sel: HEALTH_SEL };
  const tag = machineTag(name);
  if (l === "down") return { ...base, text: tx("{0} est injoignable", tag), action: tx("Voir la machine"), href: ip ? `machines/${ip}` : undefined, help: "" };
  const cause = healthCauses(h);
  const general = l === "crit" ? tx("{0} est en état critique", tag) : tx("{0} est à surveiller", tag);
  const page = cause.kind ? `machines/${ip}/watch/${cause.kind}` : `machines/${ip}`;
  return { ...base, text: cause.text ? `${tag} ${cause.text}` : general, action: tx("Voir la santé"), href: ip ? page : undefined, help: healthHelp(h, cause.kind) };
}

/** The service a host leads to: its address and port (the NPM entries, Apache or nginx domains and the port itself are one service) */
const targetOf = (r: Host): string => (r.ip && r.port ? `${r.ip}:${r.port}` : `#${r.id}`);

/** The name of a service down: the one set by hand or found (Home Assistant), else its first domain */
function serviceName(rows: Host[]): string {
  const own = rows.find((r) => r.type === "local") ?? rows[0];
  return own.display_name || own.app?.label || own.service?.name || hostName(own);
}

/** What went down with a cause, named: the services and the connectors that read them */
type Fallout = { services: string[]; connectors: string[]; backups: string[] };

/** One trouble, one line: the services down (one per address and port, however many NPM, Apache or nginx domains lead to it) and the
 *  connectors in trouble, put under their cause. A machine that no longer answers the ping carries everything on it; a service down
 *  carries the connector that reads it. What is left has its own line. Every domain and connector keeps its event in Events. */
interface Causes {
  downIps: Set<string>;
  quietIps: Set<string>;                 // machines nobody expects an answer from: not followed, or off on purpose and silent
  services: Host[][];                    // services down whose machine answers: a line each
  byMachine: Map<string, Fallout>;       // machine ip -> what went down with it
  byService: Map<string, string[]>;      // service target -> the connectors that no longer read it
  absorbed: Set<Connector>;              // connectors said on a cause's line
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const connectorLabel = (c: Connector) => (c.type === "docker" ? "Docker" : c.name);

/** The machine (and, through an NPM domain, the service) a connector reads: its SSH machine, the address of its URL, or where its domain leads */
function connectorTarget(c: Connector, hosts: Host[]): { ip?: string; key?: string } {
  if (c.ip) return { ip: c.ip };
  if (!c.host) return {};
  if (IPV4.test(c.host)) return { ip: c.host };
  const row = hosts.find((r) => r.domains.includes(c.host!));
  if (row?.ip) return { ip: row.ip, key: targetOf(row) };
  return c.host_ip ? { ip: c.host_ip } : {};   // a name NPM does not carry: what the DNS answers, when it is a known machine
}

function fallout(map: Map<string, Fallout>, ip: string): Fallout {
  const f = map.get(ip) ?? { services: [], connectors: [], backups: [] };
  map.set(ip, f);
  return f;
}

/** The service down a connector reads: the same target, or the only service down on its machine */
function serviceOf(t: { ip?: string; key?: string }, services: Host[][]): string | undefined {
  if (t.key && services.some((rows) => targetOf(rows[0]) === t.key)) return t.key;
  const onIp = services.filter((rows) => rows[0].ip === t.ip);
  return onIp.length === 1 ? targetOf(onIp[0][0]) : undefined;
}

/** The services down, by address and port: one group for all the domains that lead to it */
function downGroups(hosts: Host[]): Host[][] {
  const groups = new Map<string, Host[]>();
  for (const r of hosts.filter((x) => status(x)[0] === "bad")) groups.set(targetOf(r), [...(groups.get(targetOf(r)) ?? []), r]);
  return [...groups.values()];
}

/** A connector in trouble put under its cause: the machine down it reads, or the service down it reads; false: it keeps its own line */
function placeConnector(c: Connector, data: Data, k: Causes): boolean {
  const t = connectorTarget(c, data.hosts);
  if (!t.ip) return false;
  if (k.quietIps.has(t.ip)) return true;   // its machine is not followed (or off on purpose): nothing to deal with, no line
  if (k.downIps.has(t.ip)) {
    fallout(k.byMachine, t.ip).connectors.push(connectorLabel(c));
    return true;
  }
  const svc = serviceOf(t, k.services);
  if (svc) k.byService.set(svc, [...(k.byService.get(svc) ?? []), connectorLabel(c)]);
  return !!svc;
}

function causes(data: Data): Causes {
  const downIps = new Set(data.machine_list.filter((m) => !m.ping && !m.off && !m.disabled).map((m) => m.ip));
  const quietIps = new Set(data.machine_list.filter((m) => m.disabled || (m.off && !m.ping)).map((m) => m.ip));
  const k: Causes = { downIps, quietIps, services: [], byMachine: new Map(), byService: new Map(), absorbed: new Set() };
  for (const rows of downGroups(data.hosts)) {
    const ip = rows[0].ip;
    if (ip && downIps.has(ip)) fallout(k.byMachine, ip).services.push(serviceName(rows));
    else k.services.push(rows);
  }
  for (const c of data.connectors || [])   // a warning (read, but partly) is its own trouble
    if ((!c.ok || c.stale) && placeConnector(c, data, k)) k.absorbed.add(c);
  return k;
}

/** « le service **A** et le connecteur **b** » */
function falloutText(f: Fallout): string {
  const parts: string[] = [];
  if (f.services.length) parts.push(f.services.length === 1 ? tx("le service {0}", names(f.services)) : tx("les services {0}", names(f.services)));
  if (f.connectors.length) parts.push(f.connectors.length === 1 ? tx("le connecteur {0}", names(f.connectors)) : tx("les connecteurs {0}", names(f.connectors)));
  if (f.backups.length) parts.push(f.backups.length === 1 ? tx("la sauvegarde {0}", names(f.backups)) : tx("les sauvegardes {0}", names(f.backups)));
  return parts.join(tx(" et "));
}

function machineDownLine(m: Data["machine_list"][number], f: Fallout | undefined): Attention {
  const with_ = f ? tx(" : coupés avec elle, {0}", falloutText(f)) : "";
  return { category: "machines", level: "crit", text: tx("{0} ne répond plus au ping ({1})", machineTag(m.name), m.ip) + with_, tab: "machines", action: tx("Voir la machine"),
    sel: { state: ["down"] }, href: `machines/${m.ip}` };
}

function serviceDownLine(rows: Host[], readers: string[] = []): Attention {
  const r = rows[0], where = r.machine ? tx(", sur {0}", machineTag(r.machine)) : "";
  const base = { category: "services" as const, level: "crit" as const, tab: "services" as const, action: tx("Voir le service"), sel: { status: ["bad"] },
    href: serviceHref(r), via: rowVia(r) };
  let also = "";
  if (readers.length) also = readers.length === 1 ? tx(" ; le connecteur {0} ne le lit plus non plus", names(readers)) : tx(" ; les connecteurs {0} ne le lisent plus non plus", names(readers));
  if (rows.length === 1) return { ...base, text: tx("**{0}** ne répond plus{1} : {2}", hostName(r), where, status(r)[2]) + also };   // the target and the cause in words: a wrong port reads at once
  const domains = new Set(rows.flatMap((x) => x.domains)).size;
  const why = r.backend?.up === false ? tx("{0}:{1}, {2}", r.ip, r.port, errText(r.backend.err)) : status(r)[2];
  return { ...base, text: tx("**{0}** ne répond plus{1} : {2} ({3})", serviceName(rows), where, why, plural(domains, "domaine")) + also };
}

export type BackupIssue = Backups["issues"][number];
const COPY = /^copie (.+?) : /;

/** A set's reasons in one sentence: its own first, then its copies in trouble named together */
function setReasons(items: BackupIssue[]): string {
  const own = items.filter((i) => !COPY.test(i.text)).map((i) => i.text);
  const copies = items.filter((i) => COPY.test(i.text));
  if (copies.length === 1) own.push(copies[0].text);
  else if (copies.length) own.push(tx("{0} copies en retard ou en erreur ({1})", copies.length, copies.map((i) => COPY.exec(i.text)![1]).join(", ")));
  return own.join(" ; ");
}

/** The backup issues, one per set (all its reasons in one line); a machine's own (disk, unreachable) stay one each */
export function backupIssues(issues: BackupIssue[]): BackupIssue[] {
  const groups = new Map<string, BackupIssue[]>();
  issues.forEach((i, n) => {
    const k = i.set_id ? `set:${i.set_id}` : `n:${n}`;
    groups.set(k, [...(groups.get(k) ?? []), i]);
  });
  return [...groups.values()].map((items) => (items.length === 1 ? items[0] : { ...items[0], text: setReasons(items) }));   // a set's issues all carry its level
}

/** The address of the machine a set comes from */
function setOriginIp(backups: Backups | null | undefined, setId: string | undefined): string | undefined {
  const origin = setId ? backups?.sets?.find((x) => x.id === setId)?.origin : undefined;
  return origin ? backups?.hosts?.find((h) => h.id === origin)?.ip : undefined;
}

/** Whether a backup issue gets its own line: not when another line says it already (health's disk, the machine down, which then names the set) */
function ownBackupLine(i: ReturnType<typeof backupIssues>[number], backups: Backups | null | undefined, healthIps: Set<string>, c: Causes): boolean {
  if (i.kind === "disk" && i.ip && healthIps.has(i.ip)) return false;   // Health reads that disk too, with the machine's own thresholds: one line, not two figures
  if (i.level === "down" && c.downIps.has(backups?.hosts?.find((h) => h.id === i.host_id)?.ip ?? "")) return false;   // the machine's line says it is unreachable
  const origin = setOriginIp(backups, i.set_id);
  if (!origin || !c.downIps.has(origin)) return true;
  fallout(c.byMachine, origin).backups.push(i.set);   // a set whose machine no longer answers goes on that machine's line
  return false;
}

/** The backup lines; a set whose machine no longer answers goes on that machine's line, the cause */
function backupLines(backups: Backups | null | undefined, healthIps: Set<string>, c: Causes): Attention[] {
  const out: Attention[] = [];
  for (const i of backupIssues(backups?.issues || [])) {
    if (!ownBackupLine(i, backups, healthIps, c)) continue;
    out.push({ category: "sauvegardes", level: i.level === "warn" ? "warn" : "crit", text: tx("Sauvegarde **{0}** : {1}", i.set, i.text), tab: "backups", action: tx("Voir le jeu"), sel: i.set_id ? { alerts: ["on"] } : { state: ["crit", "down", "warn"] },   // a set: the sets on Alerts; a machine (disk, unreachable): the machines in trouble
      help: i.kind === "disk" ? tx("Le disque qui garde les copies se remplit : fais de la place, ou garde moins de copies.") : undefined });
  }
  return out;
}

/** Liste « à regarder » : rouge d'abord, puis orange, dans l'ordre des onglets. */
export function attention({ data, health, backups }: Inputs): Attention[] {
  const out: Attention[] = [];
  const c = causes(data);
  const healthIps = new Set((health?.hosts || []).map((h) => splitHostName(h.name)[1]));
  const backupOut = backupLines(backups, healthIps, c);   // before the machine lines: a set may go on one
  for (const m of data.machine_list)
    if (c.downIps.has(m.ip)) out.push(machineDownLine(m, c.byMachine.get(m.ip)));
  out.push(...npmWarnings(data.hosts), ...c.services.map((rows) => serviceDownLine(rows, c.byService.get(targetOf(rows[0])))));
  for (const r of data.hosts) {
    const cert = r.enabled && !r.paused ? certIssue(r) : "";
    if (cert) out.push({ category: "services", level: "warn", text: tx("**{0}** : {1}", hostName(r), cert), tab: "services", action: tx("Voir le site"), sel: { status: ["warn"] }, href: serviceHref(r), via: rowVia(r) });
  }
  for (const h of health?.hosts || []) {
    const l = healthLevel(h);
    if (l === "down" && c.downIps.has(splitHostName(h.name)[1])) continue;   // « unreachable »: the machine's line says it already
    if (l === "down" || l === "crit" || l === "warn") out.push(healthLine(h, l, data));
  }
  for (const h of (health?.hosts || []).filter((x) => x.reboot_required)) {   // a line per machine: its button opens that machine's page, never the list
    const ip = splitHostName(h.name)[1], href = ip ? `machines/${ip}/watch/reboot` : undefined;
    out.push({ category: "sante", level: "warn", text: tx("Redémarrage demandé {0}", machineTag(machineOf(h), href)), tab: "machines", action: tx("Voir la machine"), sel: HEALTH_SEL, href });
  }
  if (data.dns) {
    for (const n of dnsDown(data.dns)) out.push({ category: "dns", level: "crit", text: tx("Le serveur DNS **{0}** ne répond pas", n), tab: "dns", action: tx("Voir le DNS"), sel: { alerts: ["on"] } });
    const s = dnsSync(data.dns, Date.parse(data.generated));
    if (s.cls !== "ok") out.push({ category: "dns", level: s.cls === "bad" ? "crit" : "warn", text: tx("DNS AdGuard : {0}", s.label), tab: "dns", action: tx("Voir le DNS"), sel: { alerts: ["on"] } });
    if (data.dns.orphans.length) out.push({ category: "dns", level: "warn", text: tx("{0}, sans host NPM actif ({1})", plural(data.dns.orphans.length, "réécriture AdGuard orpheline", "réécritures AdGuard orphelines"), names(data.dns.orphans.map((o) => o.domain))), tab: "dns", action: tx("Voir les réécritures"), sel: { alerts: ["on"] } });
  }
  out.push(...backupOut);
  const dockerOff = (data.connectors || []).filter((x) => x.type === "docker" && !x.ok && !c.absorbed.has(x));
  if (dockerOff.length)
    out.push({ category: "connecteurs", level: "warn", text: tx("Docker illisible sur {0} : leurs conteneurs ne sont pas à jour", names(dockerOff.map((c) => c.name))), tab: "settings", action: tx("Voir l'accès"), dot: "machine-access", href: "settings/machines/ssh" });   // read over SSH: its connection, under Data sources › Agents and SSH
  for (const con of data.connectors || [])
    if (con.type !== "docker" && !c.absorbed.has(con) && (!con.ok || (!con.ip && (con.stale || con.warning)))) {   // the reading itself in trouble; what the tool reports (a Nextcloud share) stays on its card, a partial SSH reading of a machine (ip) on Machines
      let why = short(con.message);
      if (con.ok) why = con.stale ? tx("lecture périmée") : short(con.warning!);
      out.push({ category: "connecteurs", level: "warn", text: tx("Connecteur **{0}** ({1}) : {2}", con.name, con.type, why), tab: "settings", action: tx("Voir le connecteur"), dot: "connectors", href: "settings/connectors", edit: { kind: "connector", type: con.type, name: con.name } });
    }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "crit" ? -1 : 1));
}

