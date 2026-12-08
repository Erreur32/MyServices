// Security › Fail2ban in tabs: Overview (figures, bans per hour and per day, active threats), Bans (the addresses banned most, the jails and
// latest bans of each source), Statistics (per jail, domains aimed at, BanviewR's 30 days), Machines (each machine's own Fail2ban) and Firewall
// (BanviewR's firewall and sets). Address #security/fail2ban/<tab>; an empty tab is hidden; a red or yellow dot on the tab with a trouble.
import { Ban, BarChart3, BrickWall, LayoutDashboard, Server } from "lucide-react";
import type { Snapshot } from "../api";
import type { SecurityConnector } from "../types";
import { counted, f2bSources } from "../lib/fail2ban";
import { plural, tx } from "../lib/i18n";
import { machineFail2ban, readF2b, type MachineF2b } from "../lib/machineFail2ban";
import { Fail2banCard, Fail2banThreats } from "../components/Fail2banCard";
import { Fail2banFirewall } from "../components/Fail2banFirewall";
import { Fail2banStats, Fail2banSummary, Fail2banTopIps, hasDeepStats, mergedStats } from "../components/Fail2banStats";
import { HeadTags } from "../components/HeadTags";
import { MachineFail2ban } from "../components/MachineFail2ban";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { ViewTabs, worseDot, type TabDef, type TabDot } from "../components/ViewTabs";
import { Empty } from "../components/ui";

export type F2bView = "apercu" | "bannissements" | "statistiques" | "machines" | "pare-feu";

const VIEWS: TabDef<F2bView>[] = [
  ["apercu", tx("Vue d'ensemble"), LayoutDashboard],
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

/** Red on Overview for an active threat; on Firewall, red or yellow for its problems; yellow on Machines when a machine's Fail2ban goes up */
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
  if (view === "apercu") return <><Fail2banSummary sources={used} /><Fail2banThreats sources={used} /></>;
  if (view === "bannissements") return <><Fail2banTopIps sources={used} all={sources} />{sources.map((c) => <Fail2banCard key={`${c.connector}/${c.name}`} c={c} />)}</>;
  if (view === "statistiques") return <Fail2banStats sources={used} all={sources} />;
  if (view === "machines") return <MachineFail2ban rows={machines} />;
  return <Fail2banFirewall sources={used} />;
}

export function Fail2banPage({ snap, route, admin, tool }: Readonly<{ snap: Snapshot; route: string; admin: boolean; tool: string }>) {
  const sources = f2bSources(snap.data.security), machines = machineFail2ban(snap.health);
  const read: Read = { sources, used: counted(sources), machines };
  const shown = f2bViews(read), view = f2bViewOf(route, shown), lit = readF2b(machines).length;
  const tabs = VIEWS.filter(([id]) => shown.includes(id));
  return (
    <div className="flex flex-col gap-4 py-4">
      <PageHead icon={Ban} title={tx("Fail2ban")} tags={<HeadTags counts={lit ? [plural(lit, "machine lue", "machines lues")] : []} sources={[tool]} at={snap.data.generated} />} actions={admin && <ConnectorsLink types={["banviewr"]} />} />
      {view ? <>
        {tabs.length > 1 && <ViewTabs label={tx("Rubriques de Fail2ban")} views={tabs} view={view} dots={f2bDots(read)} onPick={(v) => { location.hash = `security/fail2ban/${v}`; }} />}
        <ViewBody view={view} read={read} />
      </> : <Empty>{tx("Aucun Fail2ban n'est relié : reliez BanviewR dans Collecte, Connecteurs.")}</Empty>}
    </div>
  );
}
