// The tabs of a machine's page (Overview, System, Network, Services, Logs, Backups, Access and security): its cards sorted by subject, one tab shown at a
// time, its address #machines/<ip>/<tab>. A tab with a trouble carries a red or yellow dot, like the menu; an empty tab is hidden.
import { Archive, Boxes, Cpu, LayoutDashboard, Network, ScrollText, ShieldCheck } from "lucide-react";
import type { Backups } from "../types";
import { tx } from "../lib/i18n";
import { viewOfWatch, type MachineView } from "../lib/machineHash";
import type { WatchItem } from "../lib/machineWatch";
import { ViewTabs, worseDot as worse, type TabDef, type TabDot as Dot } from "../components/ViewTabs";

export type ViewDots = Partial<Record<MachineView, Dot>>;

const VIEWS: TabDef<MachineView>[] = [
  ["apercu", tx("Aperçu"), LayoutDashboard],
  ["systeme", tx("Système"), Cpu],
  ["reseau", tx("Réseau"), Network],
  ["services", tx("Services"), Boxes],
  ["journaux", tx("Journaux"), ScrollText],
  ["sauvegardes", tx("Sauvegardes"), Archive],
  ["acces", tx("Accès et sécurité"), ShieldCheck],
];

const BACKUP_DOT: Record<string, Dot> = { crit: "crit", down: "crit", warn: "warn" };

/** The dot of each tab: the notices of the machine where they are explained, its backups (its sets, the copies it keeps for others) */
export function viewDots(ip: string, watch: WatchItem[], backups?: Backups | null): ViewDots {
  const out: ViewDots = {};
  for (const w of watch) {
    if (w.tone === "info") continue;
    const v = viewOfWatch(w.kind);
    out[v] = worse(out[v], w.tone === "bad" ? "crit" : "warn");
  }
  const backup = backupDot(ip, backups);
  if (backup) out.sauvegardes = backup;
  return out;
}

/** The dot of the Backups tab: the worst of the machine's sets and of the copies it keeps for others */
function backupDot(ip: string, backups?: Backups | null): Dot | undefined {
  const host = backups?.hosts?.find((h) => h.ip === ip);
  if (!host) return undefined;
  let dot: Dot | undefined;
  for (const s of backups?.sets ?? []) {
    if (s.archived) continue;
    const levels = s.origin === host.id ? [s.level] : s.locations.filter((l) => l.host === host.id).map((l) => l.level);
    for (const l of levels) dot = worse(dot, BACKUP_DOT[l]);
  }
  return dot;
}

export function MachineTabBar({ view, dots, hidden, onPick }: Readonly<{ view: MachineView; dots: ViewDots; hidden: ReadonlySet<MachineView>; onPick: (v: MachineView) => void }>) {
  return <ViewTabs label={tx("Rubriques de la machine")} views={VIEWS.filter(([id]) => id === view || !hidden.has(id))} view={view} dots={dots} onPick={onPick} />;
}
