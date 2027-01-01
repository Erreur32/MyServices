// Security, on the common page frame. Diagnostic: the figures, each opening its page, then three tabs: what is set wrong (« To fix »), what comes from
// outside (« Attacks », one row per kind), the points an admin ignores. Then one sub-page per area (public sites, SSH access, network ports,
// certificates, Fail2ban, Wazuh). Read only.
import { Activity, Ban, Check, ChevronDown, ChevronUp, EyeOff, FileBadge, Globe, KeyRound, Radar, ShieldCheck, Swords, UserCog, Wrench, type LucideIcon } from "lucide-react";
import { counted, f2bSources } from "../lib/fail2ban";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { send, type Snapshot } from "../api";
import { Certificates, CERT_SOON } from "../components/Certificates";
import { InfoNote } from "../components/InfoNote";
import { Badge, Count, Dim, Empty, SortTh, TableCard } from "../components/ui";
import { useFilter, useSort, type Facet } from "../lib/filter";
import { useListFilters } from "../components/ListFilters";
import { goTo, pageViewTarget } from "../lib/route";
import { StatTile } from "../components/StatTile";
import { BarsTile } from "../components/HistoryTile";
import { sumSeries } from "../lib/tileHistory";
import { ViewTabs, type TabDef, type TabDot } from "../components/ViewTabs";
import { WatchPanel } from "../components/WatchPanel";
import { splitHostName } from "../lib/format";
import { act, nameLink, quiet, worstTone, type Note } from "../lib/forms";
import { attackRows, watchRows, type WatchRow } from "../lib/securityWatch";
import { byCount, plural, tx } from "../lib/i18n";
import { areaKey, exposedSites, findingKey, portFinding, securityFindings, SENSITIVE, siteFinding, siteIssues, type Area, type Finding } from "../lib/securityFindings";
import { risky } from "../lib/ssh";
import { accessFindings } from "../lib/accessFindings";
import { useAccessData } from "../components/SecurityAccess";
import { HeadTags } from "../components/HeadTags";
import { PageFrame } from "../components/PageFrame";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { WazuhPage } from "../components/WazuhPage";
import { Fail2banPage } from "./Fail2banPage";
import type { Host } from "../types";
import { NoteLine } from "../components/form";
import { machineFail2ban, readF2b } from "../lib/machineFail2ban";
import { SiteIcon } from "../components/SiteIcon";
import { SiteFavicon, SiteHosts } from "../components/SiteFavicon";
import { isDomain, siteIndex } from "../lib/siteHost";
import { webMachines } from "../lib/webTraffic";
import { portsShown } from "../lib/tabs";

type Sub = "overview" | "fail2ban" | "traffic" | "wazuh" | "sites" | "access" | "members" | "network" | "certs";
const SUBS: { id: Sub; label: string; icon: LucideIcon; area: Area }[] = [
  { id: "fail2ban", label: tx("Fail2ban"), icon: Ban, area: "fail2ban" },
  { id: "traffic", label: tx("Trafic web"), icon: Activity, area: "traffic" },
  { id: "sites", label: tx("Sites exposés"), icon: Globe, area: "sites" },
  { id: "access", label: tx("Accès SSH"), icon: KeyRound, area: "ssh" },
  { id: "members", label: tx("Accès à MyServices"), icon: UserCog, area: "access" },
  { id: "network", label: tx("Ports du réseau"), icon: Radar, area: "ports" },
  { id: "certs", label: tx("Certificats"), icon: FileBadge, area: "certs" },
];
const AREA_LABEL: Record<Area, string> = { fail2ban: tx("Fail2ban"), traffic: tx("Trafic web"), sites: tx("Site"), certs: tx("Certificat"), ssh: tx("SSH"), access: tx("Accès"), ports: tx("Port") };
const AREA_SUB: Record<Area, Sub> = { fail2ban: "fail2ban", traffic: "traffic", sites: "sites", certs: "certs", ssh: "access", access: "members", ports: "network" };

/** The areas whose page is elsewhere in the menu */
const APART: Partial<Record<Sub, string>> = { members: "settings/accounts", traffic: "traffic" };

/** Sub-tab named by the address (#security/certs), if any: the side menu's Fail2ban entry opens #security/fail2ban */
const routeSub = (route: string): Sub | null => { const v = route.split("/")[1]; return v === "overview" || v === "wazuh" || (!APART[v as Sub] && SUBS.some((s) => s.id === v)) ? (v as Sub) : null; };

/** The figures: one per area, a click opens its page, the number in the colour of its findings, a fact read from the tools under it */
function Figures({ snap, findings, admin }: Readonly<{ snap: Snapshot; findings: Finding[]; admin: boolean }>) {
  const sources = counted(snap.data.security), f2b = readF2b(machineFail2ban(snap.health));   // a tile only for what is read; LogviewR's figures out when BanviewR reads the same fail2ban
  const bans24 = sources.reduce((n, c) => n + (c.stats?.hours ?? []).reduce((a, v) => a + v, 0), 0);
  const jails = new Set(sources.flatMap((c) => c.jails ?? [])).size, threats = sources.reduce((n, c) => n + (c.threats?.length ?? 0), 0);
  const sites = exposedSites(snap.data.hosts), gaps = sites.filter((r) => siteIssues(r).length).length, wanted = sites.filter((r) => r.public_ok).length;
  const ssh = snap.data.machine_list.filter((m) => !m.disabled && m.info?.sshd), weakSsh = new Set(findings.filter((f) => f.area === "ssh").map((f) => f.title)).size;
  const certs = snap.data.hosts.filter((r) => r.enabled && !r.paused && r.webcheck?.cert_days != null).map((r) => ({ name: r.domains[0] ?? "", days: r.webcheck!.cert_days as number })).sort((a, b) => a.days - b.days);
  const soon = certs.filter((c) => c.days <= CERT_SOON).length;
  const ports = findings.filter((f) => f.area === "ports").length, access = findings.filter((f) => f.area === "access");
  const web = webMachines(snap.health), wazuh = (snap.data.services_status ?? []).find((c) => c.connector === "wazuh");
  const n = (area: Area) => findings.filter((f) => f.area === area).length;
  const tone = (area: Area) => worstTone(findings.some((f) => f.area === area && f.sev === "bad"), n(area) > 0);
  return (
    <>
      <StatTile n={sites.length} onClick={goTo("security/sites")} label={tx("Sites exposés")} tone={tone("sites")} sub={sites.length ? tx("{0} avec un manque · {1} « public voulu »", gaps, wanted) : tx("tous derrière une liste d'accès")} />
      {sources.length > 0 && <BarsTile n={bans24} onClick={goTo("security/fail2ban")} label={tx("Fail2ban, 24 h")} tone={tone("fail2ban")} values={sumSeries(sources.map((c) => c.stats?.hours ?? []))}
        sub={tx("bannissements · {0} · {1}", plural(jails, "jail"), plural(threats, "menace"))} />}
      {!sources.length && f2b.length > 0 && <StatTile n={f2b.reduce((a, r) => a + r.total, 0)} onClick={goTo("security/fail2ban")} label={tx("Fail2ban")} tone={tone("fail2ban")} sub={tx("bannis en ce moment · {0}", plural(f2b.length, "machine lue", "machines lues"))} />}
      {ssh.length > 0 && <StatTile n={weakSsh} onClick={goTo("security/access")} label={tx("Accès SSH")} tone={tone("ssh")} sub={tx("sur {0}, un réglage faible", plural(ssh.length, "machine"))} />}
      <StatTile n={soon} onClick={goTo("security/certs")} label={tx("Certificats")} tone={tone("certs")} sub={certs[0] ? tx("le plus proche : {0}, {1} j", certs[0].name, certs[0].days) : tx("aucun certificat lu")} />
      {web.length > 0 && <StatTile n={web.reduce((t, m) => t + (m.web.last ?? 0), 0).toLocaleString()} onClick={goTo("traffic")} label={tx("Trafic web")} tone={tone("traffic")} sub={tx("requêtes, dernière heure")} />}
      {wazuh?.agents && <StatTile n={`${wazuh.agents.active}/${wazuh.agents.total}`} onClick={goTo("security/wazuh")} label="Wazuh" tone={wazuh.agents.disconnected ? "bad" : undefined} sub={tx("agents actifs")} />}
      {portsShown(snap) && <StatTile n={ports} onClick={goTo("security/network")} label={tx("Ports sensibles")} tone={tone("ports")} sub={ports ? byCount(ports, tx("appareil avec un port à fermer"), tx("appareils avec un port à fermer")) : tx("rien vu par le scanner")} />}
      {admin && <StatTile n={access.length} onClick={goTo("settings/accounts")} label={tx("Accès à MyServices")} tone={tone("access")} sub={access[0]?.detail ?? tx("comptes, jetons, agents : rien à signaler")} />}
    </>
  );
}

/** The detail of a row to look at: a list of sites, each with its icon, or the text as it is */
function Detail({ text }: Readonly<{ text: string }>) {
  const sites = text.split(", ");
  if (!sites.every(isDomain)) return <>{text}</>;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {sites.map((d) => <span key={d} className="inline-flex items-center gap-1.5 whitespace-nowrap"><SiteFavicon name={d} />{d}</span>)}
    </span>
  );
}

const watchKey = (r: WatchRow, k: string): string => {
  if (k === "area") return AREA_LABEL[r.area].toLowerCase();
  return (k === "detail" ? r.detail : r.title).toLowerCase();
};

/** One row per problem, the detail unfolding in the row with the things it covers and the way to the sub-page or the machine */
function LookAt({ title, hint, count, rows, open, ignore }: Readonly<{ title: string; hint: string; count: number; rows: WatchRow[]; open: (s: Sub) => void; ignore?: (keys: string[]) => void }>) {
  const [on, setOn] = useState<string | null>(null);
  const { sorted, ...sort } = useSort(rows, watchKey, "");   // as given: the worst first
  return (
    <WatchPanel tone={rows.some((r) => r.sev === "bad") ? "bad" : "warn"} title={title} count={count} hint={hint}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead><tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wider text-dim">
            <SortTh k="area" sort={sort} className="px-3 py-2">{tx("Domaine")}</SortTh><SortTh k="title" sort={sort} className="px-3 py-2">{tx("Quoi")}</SortTh><SortTh k="detail" sort={sort} className="px-3 py-2">{tx("Détail")}</SortTh><th className="w-1/3 px-3 py-2">{tx("Quoi faire")}</th><th className="w-24 px-3 py-2" />
          </tr></thead>
          <tbody>
            {sorted.map((r) => {
              const bad = r.sev === "bad", isOn = on === r.key;
              return (
                <Fragment key={r.key}>
                  <tr className={`border-t border-line/60 ${isOn ? "bg-bg2/40" : "even:bg-bg/50 hover:bg-bg2/40"}`}>
                    <td className="px-3 py-2"><Badge tone={bad ? "bad" : "warn"}>{AREA_LABEL[r.area]}</Badge></td>
                    <td className="px-3 py-2"><span className="flex min-w-0 items-center gap-1.5">{isDomain(r.title) && <SiteFavicon name={r.title} />}<b className="font-semibold">{r.title}</b></span>{r.sub && <span className="block truncate font-mono text-[11px] text-dim" title={r.sub}>{r.sub}</span>}</td>
                    <td className="px-3 py-2 text-muted"><Detail text={r.detail} /></td>
                    <td className="px-3 py-2 text-xs text-muted"><span className="flex items-start gap-1.5"><Wrench size={12} className="mt-0.5 shrink-0" aria-hidden />{r.fix}</span></td>
                    <td className="px-3 py-2"><span className="flex items-center justify-end gap-1">
                      {ignore && <button type="button" onClick={() => ignore(r.items.map(findingKey))} className={`${quiet} py-1`} title={tx("Ne plus signaler ce point (il revient si son détail change)")} aria-label={tx("Ne plus signaler")}><EyeOff size={14} aria-hidden /></button>}
                      <button type="button" onClick={() => setOn(isOn ? null : r.key)} aria-expanded={isOn} className={`${quiet} py-1`}>{isOn ? tx("Replier") : tx("Détail")}{isOn ? <ChevronUp size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}</button></span></td>
                  </tr>
                  {isOn && (
                    <tr><td colSpan={5} className="bg-link/5 px-4 py-3 shadow-[inset_3px_0_0_rgb(var(--link))]">
                      <ul className="mb-2 flex flex-col gap-1 text-sm">
                        {r.items.map((f) => (
                          <li key={`${f.title}/${f.detail}`} className="flex flex-wrap items-center gap-x-2">
                            {isDomain(f.title) && <SiteFavicon name={f.title} />}{f.href ? <a href={f.href} className={`${nameLink} font-semibold`}>{f.title}</a> : <b className="font-semibold">{f.title}</b>}
                            {f.sub && <span className="font-mono text-xs text-dim">{f.sub}</span>}<span className="text-muted">{f.detail}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={`${quiet} py-1`} onClick={() => open(AREA_SUB[r.area])}>{tx("Voir dans {0}", SUBS.find((s) => s.id === AREA_SUB[r.area])?.label ?? "")}</button>
                        {r.items.length === 1 && r.items[0].href && <a href={r.items[0].href} className={`${quiet} py-1`}>{tx("Ouvrir {0}", r.items[0].title)}</a>}
                        {ignore && <button type="button" className={`${quiet} py-1`} onClick={() => ignore([areaKey(r.area)])} title={tx("Couper cette vérification : plus aucun point de ce type n'est signalé")}>{tx("Ne plus vérifier : {0}", AREA_LABEL[r.area])}</button>}
                      </div>
                    </td></tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </WatchPanel>
  );
}

interface IgnoredRow { key: string; area: string; title: string; detail: string }
function ignoredRow(key: string): IgnoredRow {
  const whole = key.endsWith(":*"), [area, title, ...rest] = whole ? [key.slice(0, -2)] : key.split("|");
  return { key, area: AREA_LABEL[area as Area] ?? area, title: whole ? tx("Vérification coupée") : title, detail: rest.join("|") };
}
const ignoredKey = (r: IgnoredRow, k: string): string => r[k as "area" | "title" | "detail"].toLowerCase();

/** What the admin switched off: single findings (back when their detail changes) and whole checks; each can be put back */
function Ignored({ keys, restore }: Readonly<{ keys: string[]; restore: (key: string) => void }>) {
  const rows = useMemo(() => keys.map(ignoredRow), [keys]), { sorted, ...sort } = useSort(rows, ignoredKey, "area");
  return (
    <TableCard zebra title={tx("Points ignorés")} tone="info" count={keys.length} sort={sort} empty={<Empty>{tx("Aucun point ignoré.")}</Empty>}
      cols={[{ label: tx("Domaine"), k: "area" }, { label: tx("Quoi"), k: "title" }, { label: tx("Détail"), k: "detail" }, { label: "" }]} rowKeys={sorted.map((r) => r.key)}
      rows={sorted.map((r) => [<Badge key="a" tone="off">{r.area}</Badge>, <b key="t" className="font-semibold">{r.title}</b>, <span key="d" className="text-muted">{r.detail}</span>,
        <span key="b" className="flex justify-end"><button type="button" className={`${quiet} shrink-0 py-1`} onClick={() => restore(r.key)}>{tx("Remettre")}</button></span>])} />
  );
}

/** What the lists of this page can do with a point: the keys switched off, switch one off, put one back (an admin's tools) */
interface IgnoreCtl { keys: string[]; add: (keys: string[]) => void; remove: (key: string) => void }

/** The « stop checking this kind of point » switch of a list, and its way back */
function AreaSwitch({ ctl, area }: Readonly<{ ctl?: IgnoreCtl; area: Area }>) {
  if (!ctl) return null;
  const off = ctl.keys.includes(areaKey(area));
  return off
    ? <button type="button" className={`${quiet} py-1`} onClick={() => ctl.remove(areaKey(area))}>{tx("Remettre la vérification : {0}", AREA_LABEL[area])}</button>
    : <button type="button" className={`${quiet} py-1`} onClick={() => ctl.add([areaKey(area)])} title={tx("Couper cette vérification : plus aucun point de ce type n'est signalé")}><EyeOff size={14} aria-hidden />{tx("Ne plus vérifier : {0}", AREA_LABEL[area])}</button>;
}

/** One point of a list: « stop reporting » (back when its detail changes), or « put back » once ignored */
function IgnoreButton({ ctl, f }: Readonly<{ ctl?: IgnoreCtl; f: Finding }>) {
  if (!ctl || ctl.keys.includes(areaKey(f.area))) return null;
  const key = findingKey(f);
  return ctl.keys.includes(key)
    ? <button type="button" className={`${quiet} py-1`} onClick={() => ctl.remove(key)}>{tx("Remettre")}</button>
    : <button type="button" className={`${quiet} py-1`} onClick={() => ctl.add([key])} title={tx("Ne plus signaler ce point (il revient si son détail change)")} aria-label={tx("Ne plus signaler")}><EyeOff size={14} aria-hidden /></button>;
}

const isOff = (ctl: IgnoreCtl | undefined, f: Finding): boolean => !!ctl && (ctl.keys.includes(findingKey(f)) || ctl.keys.includes(areaKey(f.area)));

/** The five checks of a public site: true passed, false failed, null not read */
function siteChecks(r: Host): { label: string; ok: boolean | null }[] {
  const w = r.webcheck, days = w?.cert_days;
  return [
    { label: tx("HTTPS forcé"), ok: !!(r.ssl && r.ssl_forced) },
    { label: "HSTS", ok: w?.hsts ?? null },
    { label: "Block exploits", ok: !!r.block_exploits },
    { label: tx("En-têtes"), ok: w?.headers_total ? (w.headers_ok ?? 0) >= w.headers_total / 2 : null },
    { label: tx("Certificat"), ok: days == null ? null : days > CERT_SOON },
  ];
}

/** A cell of a row: greyed when its point is ignored */
const Faded = ({ off, children }: Readonly<{ off: boolean; children: ReactNode }>) => <div className={off ? "opacity-50" : ""}>{children}</div>;

interface SiteRow { r: Host; f: Finding; gaps: number; missing: string[]; checks: ReturnType<typeof siteChecks>; unread: number }

function siteRow(r: Host): SiteRow {
  const issues = siteIssues(r), checks = siteChecks(r), days = r.webcheck?.cert_days;
  const late = days != null && days <= CERT_SOON ? [tx("certificat à renouveler")] : [];
  return { r, f: siteFinding(r, issues), gaps: issues.length, missing: [...issues, ...late], checks, unread: checks.filter((c) => c.ok === null).length };
}

/** What a column of the public sites sorts on */
function siteKey(x: SiteRow, k: string): string | number {
  if (k === "missing") return x.missing.length;
  if (k === "access") return Number(!x.r.public_ok);   // the sites said public first
  return (k === "machine" ? x.r.machine ?? "" : x.r.domains[0] ?? "").toLowerCase();
}

const SITE_FACETS: Facet<SiteRow>[] = [
  { key: "missing", label: tx("Ce qui manque"), get: (x) => x.missing, tone: () => "warn" },
  { key: "public", label: tx("Accès"), get: (x) => (x.r.public_ok ? "on" : ""), name: () => tx("Public") },
  { key: "machine", label: tx("Machine"), get: (x) => x.r.machine ?? "" },
];
const siteText = (x: SiteRow): string => [...x.r.domains, x.r.machine ?? ""].join(" ");

const checkState = (ok: boolean | null): string => {
  if (ok === null) return tx("non lu");
  return ok ? tx("bon") : tx("à corriger");
};

/** What a site lacks, and nothing else; every check on hover */
function Missing({ x }: Readonly<{ x: SiteRow }>) {
  const all = x.checks.map((c) => `${c.label} : ${checkState(c.ok)}`).join("\n");
  return (
    <span className="flex flex-wrap items-center gap-1" title={all}>
      {x.missing.map((m) => <Badge key={m} tone="warn">{m}</Badge>)}
      {!x.missing.length && <span className="inline-flex items-center gap-1 text-ok"><Check size={14} aria-hidden />{tx("Tout est bon")}</span>}
      {x.unread > 0 && <Dim>{plural(x.unread, "contrôle non lu", "contrôles non lus")}</Dim>}
    </span>
  );
}

function SitesList({ snap, ctl }: Readonly<{ snap: Snapshot; ctl?: IgnoreCtl }>) {
  const rows = useMemo(() => exposedSites(snap.data.hosts).map(siteRow), [snap.data.hosts]);
  const list = useFilter(rows, SITE_FACETS, siteText), filters = useListFilters(list, { placeholder: tx("Chercher un site"), menus: ["machine"] });
  const { sorted, ...sort } = useSort(list.shown, siteKey, "missing", false);
  if (!rows.length) return <Empty>{tx("Aucun site public : tous les hôtes de Nginx Proxy Manager sont derrière une liste d'accès.")}</Empty>;
  const cells = (x: SiteRow): ReactNode[] => {
    const { r, f } = x, off = isOff(ctl, f);
    return [
      <Faded key="n" off={off}>
        <span className="flex min-w-0 items-center gap-2"><SiteIcon site={r.domains[0]} host={r} />
          <a href={`https://${r.domains[0]}`} target="_blank" rel="noopener" className={`${nameLink} min-w-0 truncate font-semibold`} title={r.domains[0]}>{r.domains[0]}</a></span>
      </Faded>,
      <Faded key="g" off={off}><Missing x={x} /></Faded>,
      <Faded key="a" off={off}><span className="flex items-center gap-1">{r.public_ok && <Badge tone="info" title={tx("Marqué « site public voulu » dans Services")}>{tx("Public")}</Badge>}{off && <Badge tone="off">{tx("ignoré")}</Badge>}</span></Faded>,
      <Faded key="m" off={off}><span className="block truncate text-muted" title={r.machine ?? undefined}>{r.machine ?? "-"}</span></Faded>,
      <span key="i" className="flex justify-end">{x.gaps > 0 && <IgnoreButton ctl={ctl} f={f} />}</span>,
    ];
  };
  return <TableCard title={tx("Sites exposés à Internet")} tone="info" tableWidth="min-w-[860px]" zebra sort={sort} tools={filters.tools} panel={filters.panel} note={ctl && <AreaSwitch ctl={ctl} area="sites" />}
    empty={<Dim>{tx("Aucun site avec ces filtres.")}</Dim>}
    cols={[{ label: tx("Site"), k: "name" }, { label: tx("Ce qui manque"), k: "missing", className: "w-[40%]" }, { label: tx("Accès"), k: "access", className: "w-36" }, { label: tx("Machine"), k: "machine", className: "w-[14%]" }, { label: "", className: "w-28" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map(({ r }) => `${r.npm}-${r.id}`)} />;
}

interface SshRow { name: string; ip: string; known: boolean; rootLogin?: string; password?: string; root: boolean; pwd: boolean; fails: number | null }

/** What a column of the SSH access sorts on; "weak": the settings to change first, then the failures */
function sshKey(x: SshRow, k: string): string | number {
  switch (k) {
    case "weak": return (Number(x.root) + Number(x.pwd)) * 1e9 + (x.fails ?? 0);
    case "root": return x.rootLogin ?? "";
    case "pwd": return x.password ?? "";
    case "fails": return x.fails ?? -1;
    default: return x.name.toLowerCase();
  }
}

function sshRows(snap: Snapshot): SshRow[] {
  const health = new Map((snap.health?.hosts ?? []).map((h) => [splitHostName(h.name)[1], h]));
  return snap.data.machine_list.filter((m) => !m.disabled && (m.info?.sshd || health.get(m.ip)?.ssh_auth?.available)).map((m) => {
    const d = m.info?.sshd, a = health.get(m.ip)?.ssh_auth;
    return { name: m.name, ip: m.ip, known: !!d, rootLogin: d?.permitrootlogin, password: d?.passwordauthentication,
      root: risky(d?.permitrootlogin), pwd: !!d?.passwordauthentication?.startsWith("yes"), fails: a?.available ? a.failed_24h : null };
  });
}

function AccessList({ snap }: Readonly<{ snap: Snapshot }>) {
  const rows = useMemo(() => sshRows(snap), [snap]);
  const { sorted, ...sort } = useSort(rows, sshKey, "weak", false);
  if (!rows.length) return <Empty>{tx("Aucune machine lue par SSH : l'accès SSH n'a rien à montrer.")}</Empty>;
  const cells = (x: SshRow): ReactNode[] => [
    <span key="n" className="block truncate font-semibold">{x.name} <Dim>{x.ip}</Dim></span>,
    <SshSetting key="r" value={x.rootLogin} warn={x.root} known={x.known} />,
    <SshSetting key="p" value={x.password} warn={x.pwd} known={x.known} />,
    x.fails == null ? <Dim key="f">-</Dim> : <Badge key="f" outline tone={failTone(x.fails)}>{x.fails}</Badge>,
  ];
  return <TableCard title={tx("Accès SSH des machines")} tone="info" tableWidth="min-w-[720px]" zebra sort={sort}
    cols={[{ label: tx("Machine"), k: "name", className: "w-[34%]" }, { label: tx("Connexion root"), k: "root" }, { label: tx("Mot de passe"), k: "pwd" }, { label: tx("Échecs sur 24 h"), k: "fails" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((x) => x.ip)} />;
}

/** Refused SSH logins in 24 h: none is fine, a few is a note, many means someone is trying */
function failTone(n: number): "ok" | "warn" | "bad" {
  if (n > 50) return "bad";
  return n ? "warn" : "ok";
}

/** One setting of a machine's SSH server, as an outlined badge (no filled background) */
function SshSetting({ value, warn, known }: Readonly<{ value?: string; warn: boolean; known: boolean }>) {
  return known ? <Badge outline tone={warn ? "warn" : "ok"}>{value || "?"}</Badge> : <Dim>-</Dim>;
}

interface PortRow { name: string; ip: string; hit: number[]; f: Finding }

/** The devices of the network with a sensitive port open */
function portRows(snap: Snapshot): PortRow[] {
  return (snap.data.network ?? []).flatMap((c) => c.devices ?? []).flatMap((d) => {
    const hit = d.ports.filter((p) => SENSITIVE[p]);
    return hit.length ? [{ name: d.hostname || d.vendor || d.ip, ip: d.ip, hit, f: portFinding(d, hit) }] : [];
  });
}

const portKey = (x: PortRow, k: string): string | number => (k === "ports" ? x.hit.length : x.name.toLowerCase());

function PortsList({ snap, ctl }: Readonly<{ snap: Snapshot; ctl?: IgnoreCtl }>) {
  const rows = useMemo(() => portRows(snap), [snap]);
  const { sorted, ...sort } = useSort(rows, portKey, "ports", false);
  if (!rows.length) return <Empty>{tx("Aucun port sensible ouvert vu sur le réseau.")}</Empty>;
  const cells = ({ name, ip, hit, f }: PortRow): ReactNode[] => {
    const off = isOff(ctl, f);
    return [
      <Faded key="n" off={off}><span className="block truncate font-semibold">{name} <Dim>{ip}</Dim>{off && <Badge tone="off">{tx("ignoré")}</Badge>}</span></Faded>,
      <Faded key="p" off={off}><span className="flex flex-wrap gap-1">{hit.map((p) => <Badge key={p} tone="warn">{p} · {SENSITIVE[p]}</Badge>)}</span></Faded>,
      <span key="i" className="flex justify-end"><IgnoreButton ctl={ctl} f={f} /></span>,
    ];
  };
  return <TableCard title={tx("Ports sensibles ouverts sur le réseau")} tone="warn" tableWidth="min-w-[640px]" zebra sort={sort} note={ctl && <AreaSwitch ctl={ctl} area="ports" />}
    cols={[{ label: tx("Appareil"), k: "name", className: "w-[34%]" }, { label: tx("Ports ouverts"), k: "ports" }, { label: "", className: "w-28" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((x) => x.ip)} />;
}

/** The tools this page reads (for its tags and its note): Fail2ban by BanviewR, else on the machines, NPM, SSH, MynetworK */
function toolsRead(snap: Snapshot) {
  const sources = f2bSources(snap.data.security), npm = Object.keys(snap.data.npm_instances ?? {}).length;
  const tools = [sources.length ? tx("Fail2ban par {0}", [...new Set(sources.map((c) => c.name))].join(", ")) : "", npm ? tx("Nginx Proxy Manager ({0})", npm) : "",
    (snap.data.network ?? []).length ? "MynetworK" : ""];
  const f2bMachines = readF2b(machineFail2ban(snap.health)).length, sshRead = snap.data.machine_list.some((m) => !m.disabled && m.info?.sshd);
  const onMachines = f2bMachines && !sources.length ? tx("Fail2ban lu sur {0}", plural(f2bMachines, "machine")) : "";
  return { tools, f2bMachines, read: [tools[0], onMachines, tools[1], sshRead ? "SSH" : "", tools[2]].filter(Boolean) };
}

type Tab = "fix" | "attacks" | "ignored";
const TABS: readonly TabDef<Tab>[] = [["fix", tx("À corriger"), Wrench], ["attacks", tx("Attaques"), Swords], ["ignored", tx("Ignorés"), EyeOff]];
const dotOf = (rows: WatchRow[]): TabDot | undefined => {
  if (!rows.length) return undefined;
  return rows.some((r) => r.sev === "bad") ? "crit" : "warn";
};

/** The tabs under the figures of the Diagnostic; the address keeps the one shown (#security/overview/attacks). ctl: an admin's tools, none for a reader */
function DiagnosticTabs({ snap, findings, part, ctl, open }: Readonly<{ snap: Snapshot; findings: Finding[]; part?: string; ctl?: IgnoreCtl; open: (s: Sub) => void }>) {
  const fix = useMemo(() => watchRows(findings.filter((f) => !f.attack)), [findings]), attacks = useMemo(() => attackRows(findings), [findings]);
  const views = TABS.filter(([id]) => id !== "ignored" || ctl), tab = views.find(([id]) => id === part)?.[0] ?? "fix";
  const nAttacks = attacks.reduce((n, r) => n + r.items.length, 0), noFail2ban = !f2bSources(snap.data.security).length && !toolsRead(snap).f2bMachines;
  return (
    <>
      <ViewTabs label={tx("Rubriques du diagnostic")} views={views} view={tab} dots={{ fix: dotOf(fix), attacks: dotOf(attacks) }}
        marks={{ fix: <Count n={fix.length} tone="off" />, attacks: <Count n={nAttacks} tone="off" />, ignored: <Count n={ctl?.keys.length ?? 0} tone="off" /> }}
        onPick={(v) => { location.hash = `security/overview${v === "fix" ? "" : `/${v}`}`; }} />
      {tab === "fix" && (fix.length ? <LookAt key="fix" title={tx("À corriger")} count={fix.length} hint={tx("le plus grave en haut · un site n'apparaît qu'une fois par manque")} rows={fix} open={open} ignore={ctl?.add} />
        : <Empty>{tx("Rien à corriger.")}</Empty>)}
      {tab === "attacks" && attacks.length > 0 && <LookAt key="attacks" title={tx("Attaques")} count={nAttacks} hint={tx("une ligne par type, les adresses dans le détail")} rows={attacks} open={open} ignore={ctl?.add} />}
      {tab === "attacks" && !attacks.length && !noFail2ban && <Empty>{tx("Aucune attaque en cours.")}</Empty>}
      {tab === "attacks" && noFail2ban && <InfoNote>{tx("Aucun Fail2ban n'est lu : reliez LogviewR ou BanviewR (Réglages, Connecteurs), ou laissez l'agent ou SSH le lire sur chaque machine, pour voir les bannissements et les menaces.")}</InfoNote>}
      {tab === "ignored" && ctl && <Ignored keys={ctl.keys} restore={ctl.remove} />}
    </>
  );
}

export function Security({ snap, route }: Readonly<{ snap: Snapshot; route: string }>) {
  const [sub, setSub] = useState<Sub>(() => routeSub(route) ?? "sites");
  useEffect(() => {   // the address follows the sub-tab (the side menu lights the right entry); a menu link sets the sub-tab
    const named = routeSub(route);
    if (named) { setSub(named); return; }
    if (route.split("/")[1] === "traffic") { location.replace("#traffic"); return; }   // now a page of its own, under Infrastructure
    if (route.split("/")[1] === "watch") { location.replace("#security/overview"); return; }   // its old address
    const opening = "overview";   // opened bare (and by the menu's dot): the Diagnostic, every finding of every page
    const target = route === "#fail2ban" ? "#security/fail2ban" : pageViewTarget(route, "security", null, opening);
    if (target) location.replace(target);
  }, [route]);   // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (s: Sub) => {   // a finding's « See in »: some areas have their page elsewhere
    const apart = APART[s];
    if (apart) { location.hash = apart; return; }
    setSub(s); location.hash = `security/${s}`;
  };
  const admin = snap.me.role === "admin", access = useAccessData(admin), now = Math.floor(Date.now() / 1000);
  const findings = useMemo(() => securityFindings(snap, access ? accessFindings(access, now) : []), [snap, access, now]);
  const sites = useMemo(() => siteIndex(snap.data.hosts), [snap.data.hosts]);   // a site name -> its service, for its icon
  const ignored = snap.data.security_ignore ?? [], [note, setNote] = useState<Note>(null);
  const saveIgnored = (keys: string[], done: string) => void act(async () => { await send("PUT", "security/ignore", { keys: [...new Set(keys)] }); }, done, setNote);
  const ignore = (add: string[]) => saveIgnored([...ignored, ...add], tx("point ignoré"));
  const restore = (key: string) => saveIgnored(ignored.filter((k) => k !== key), tx("point remis"));
  const ctl: IgnoreCtl | undefined = admin ? { keys: ignored, add: ignore, remove: restore } : undefined;
  const { tools } = toolsRead(snap);
  const bySsh = plural(snap.data.machine_list.filter((m) => !m.disabled && m.info?.sshd).length, "machine lue par SSH", "machines lues par SSH");
  if (sub === "wazuh") return <WazuhPage snap={snap} admin={admin} />;   // its own entry of the side menu, shown when a Wazuh is read
  if (sub === "fail2ban") return <SiteHosts.Provider value={sites}><Fail2banPage snap={snap} route={route} admin={admin} tool={tools[0]} /></SiteHosts.Provider>;   // its own entry of the side menu, under Security, in tabs
  const page = SUBS.find((x) => x.id === sub), overview = sub === "overview";
  return (
    <SiteHosts.Provider value={sites}>
    <PageFrame figures={overview && <Figures snap={snap} findings={findings} admin={admin} />}
      head={<PageHead icon={page?.icon ?? ShieldCheck} title={page?.label ?? tx("Sécurité")} tags={<HeadTags counts={[bySsh]} sources={tools} at={snap.data.generated} />} actions={admin && <ConnectorsLink types={["wazuh", "crowdsec", "logviewr", "banviewr"]} />} />}>
      <NoteLine note={note} />
      {overview && <DiagnosticTabs snap={snap} findings={findings} part={route.split("/")[2]} ctl={ctl} open={pick} />}
      {sub === "sites" && <SitesList snap={snap} ctl={ctl} />}
      {sub === "access" && <AccessList snap={snap} />}
      {sub === "network" && <PortsList snap={snap} ctl={ctl} />}
      {sub === "certs" && <Certificates snap={snap} />}
    </PageFrame>
    </SiteHosts.Provider>
  );
}
