// Security › Fail2ban on the common page frame, its figures above its tabs: Diagnostic (active threats, bans per hour and per day), Bans (the addresses banned most, the jails and
// latest bans of each source), Statistics (per jail, domains aimed at, BanviewR's 30 days), Machines (each machine's own Fail2ban) and Firewall
// (BanviewR's firewall and sets). Address #security/fail2ban/<tab>; an empty tab is hidden; a red or yellow dot on the tab with a trouble.
import { Ban, BarChart3, BrickWall, Server, Stethoscope } from "lucide-react";
import type { Snapshot } from "../api";
import type { SecurityConnector } from "../types";
import { counted, f2bSources } from "../lib/fail2ban";
import { plural, tx } from "../lib/i18n";
import { machineFail2ban, readF2b, type MachineF2b } from "../lib/machineFail2ban";
import { Fail2banCard, Fail2banThreats } from "../components/Fail2banCard";
import { Fail2banFirewall } from "../components/Fail2banFirewall";
import { Fail2banCurves, Fail2banFigures, Fail2banStats, Fail2banTopIps, hasDeepStats, mergedStats } from "../components/Fail2banStats";
import { HeadTags } from "../components/HeadTags";
import { MachineFail2ban } from "../components/MachineFail2ban";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { ViewTabs, worseDot, type TabDef, type TabDot } from "../components/ViewTabs";
import { InfoNote } from "../components/InfoNote";
import { PageFrame, type Issue } from "../components/PageFrame";
import { alertFindings, firewallFindings, kept, machineJailFindings, threatFindings, type Finding } from "../lib/securityFindings";
import { Empty } from "../components/ui";

export type F2bView = "apercu" | "bannissements" | "statistiques" | "machines" | "pare-feu";

const VIEWS: TabDef<F2bView>[] = [
  ["apercu", tx("Diagnostic"), Stethoscope],
  ["bannissements", tx("Bannissements"), Ban],
  ["statistiques", tx("Statistiques"), BarChart3],
  ["machines", tx("Machines"), Server],
  ["pare-feu", tx("Pare-feu"), BrickWall],
];

type Read = { sources: SecurityConnector[]; used: SecurityConnector[]; machines: MachineF2b[] };

const hasFirewall = (used: SecurityConnector[]): boolean => used.some((c) => (c.firewall ?? []).length > 0 || !!c.firewall_error);

/** The tabs that have something to show, in their order */
export function f2bViews({ sources, used, machines }: Read): F2bView[] {
  const shown: Record<F2bView, boolean> = {
    apercu: sources.length > 0, bannissements: sources.length > 0, statistiques: hasDeepStats(mergedStats(used, sources)),
    machines: machines.length > 0, "pare-feu": hasFirewall(used),
  };
  return VIEWS.map(([id]) => id).filter((id) => shown[id]);
}

/** Red on Diagnostic for an active threat; on Firewall, red or yellow for its problems; yellow on Machines when a machine's Fail2ban goes up */
export function f2bDots({ used, machines }: Read): Partial<Record<F2bView, TabDot>> {
  const dots: Partial<Record<F2bView, TabDot>> = {};
  if (used.some((c) => (c.threats ?? []).length > 0)) dots.apercu = "crit";
  for (const i of used.flatMap((c) => (c.firewall ?? []).flatMap((h) => h.issues ?? []))) dots["pare-feu"] = worseDot(dots["pare-feu"], i.severity === "critical" ? "crit" : "warn");
  if (machines.some((m) => m.state === "rising")) dots.machines = "warn";
  return dots;
}

/** The tab named by the address (#security/fail2ban/<tab>) when it is shown, else the first one shown */
export function f2bViewOf(route: string, shown: F2bView[]): F2bView | undefined {
  const asked = route.split("/")[2] as F2bView;
  return shown.includes(asked) ? asked : shown[0];
}

function ViewBody({ view, read }: Readonly<{ view: F2bView; read: Read }>) {
  const { sources, used, machines } = read;
  if (view === "apercu") return <><Fail2banThreats sources={used} /><Fail2banCurves sources={used} /></>;
  if (view === "bannissements") return <><Fail2banTopIps sources={used} all={sources} />{sources.map((c) => <Fail2banCard key={`${c.connector}/${c.name}`} c={c} />)}</>;
  if (view === "statistiques") return <Fail2banStats sources={used} all={sources} />;
  if (view === "machines") return <MachineFail2ban rows={machines} />;
  return <Fail2banFirewall sources={used} />;
}

/** BanviewR's own alerts: one line per kind, the machines and their jails in the detail, with the way to BanviewR, which corrects them */
function alertIssues(snap: Snapshot): Issue[] {
  const by = new Map<string, Finding[]>();
  for (const f of kept(snap, alertFindings(snap))) by.set(f.title, [...(by.get(f.title) ?? []), f]);
  return [...by].map(([title, found]) => ({
    key: `alert/${title}`, sev: found.some((f) => f.sev === "bad") ? "bad" : "warn", title, detail: found.map((f) => f.detail).join(", "), href: found[0].href }));
}

/** What to look at, on every tab: one line per kind of trouble, with the way to the tab that shows it. The threats are only counted, and not on their own tab, whose table says them */
export function f2bIssues(snap: Snapshot, view?: F2bView): Issue[] {
  const names = (nameOf: (f: Finding) => string) => (found: Finding[]): string => [...new Set(found.map(nameOf))].join(", ");
  const line = (list: Finding[], tab: F2bView, titleOf: (n: number) => string, detailOf: (found: Finding[]) => string): Issue[] => {
    const found = kept(snap, list);
    if (!found.length) return [];
    return [{ key: tab, sev: found.some((f) => f.sev === "bad") ? "bad" : "warn", title: titleOf(found.length), detail: detailOf(found), href: tab === view ? undefined : `#security/fail2ban/${tab}` }];
  };
  const silent = f2bSources(snap.data.security).filter((c) => !c.ok).map((c): Issue => ({   // no figure comes from it: said here, else its frames are simply missing
    key: `source/${c.connector}/${c.name}`, sev: "bad", title: tx("{0} ne répond pas : ses chiffres manquent", c.label), detail: c.message, href: "#settings/connectors" }));
  const unread = counted(snap.data.security).filter((c) => c.ok && c.alerts_error).map((c): Issue => ({
    key: `alerts/${c.name}`, sev: "warn", title: tx("Alertes de {0} illisibles", c.label), detail: c.alerts_error ?? "", href: "#settings/connectors" }));
  return [
    ...silent,
    ...unread,
    ...(view === "apercu" ? [] : line(threatFindings(snap), "apercu", (n) => plural(n, "menace active", "menaces actives"), () => "")),
    ...line(firewallFindings(snap), "pare-feu", (n) => plural(n, "problème du pare-feu", "problèmes du pare-feu"), names((f) => f.sub ?? f.title)),
    ...alertIssues(snap),
    ...line(machineJailFindings(snap), "machines", (n) => tx("Bannissements en hausse sur {0}", plural(n, "machine")), names((f) => f.title)),
  ].sort((a, b) => Number(b.sev === "bad") - Number(a.sev === "bad"));
}

export function Fail2banPage({ snap, route, admin, tool }: Readonly<{ snap: Snapshot; route: string; admin: boolean; tool: string }>) {
  const sources = f2bSources(snap.data.security), machines = machineFail2ban(snap.health);
  const read: Read = { sources, used: counted(sources), machines };
  const shown = f2bViews(read), view = f2bViewOf(route, shown), lit = readF2b(machines).length;
  const tabs = VIEWS.filter(([id]) => shown.includes(id));
  const head = <PageHead icon={Ban} title={tx("Fail2ban")} tags={<HeadTags counts={lit ? [plural(lit, "machine lue", "machines lues")] : []} sources={[tool]} at={snap.data.generated} />} actions={admin && <ConnectorsLink types={["banviewr"]} />} />;
  if (!view) return <PageFrame head={head}><Empty>{tx("Aucun Fail2ban n'est relié : reliez BanviewR dans Collecte, Connecteurs.")}</Empty></PageFrame>;
  return (
    <PageFrame head={head} issues={f2bIssues(snap, view)} figures={mergedStats(read.used) && <Fail2banFigures sources={read.used} />}
      tabs={tabs.length > 1 && <ViewTabs label={tx("Rubriques de Fail2ban")} views={tabs} view={view} dots={f2bDots(read)} onPick={(v) => { location.hash = `security/fail2ban/${v}`; }} />}>
      {!sources.length && <InfoNote>{tx("Seul le Fail2ban lu sur chaque machine est montré. Les onglets Diagnostic, Bannissements, Statistiques et Pare-feu demandent le connecteur BanviewR (Collecte, Connecteurs).")}</InfoNote>}
      <ViewBody view={view} read={read} />
    </PageFrame>
  );
}
