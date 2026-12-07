// The tabs of a machine's page (Overview, System, Services, Logs, Backups, Access and security): its cards sorted by subject, one tab shown at a
// time, its address #machines/<ip>/<tab>. A tab with a trouble carries a red or yellow dot, like the menu; an empty tab is hidden.
import { Archive, Boxes, Cpu, LayoutDashboard, ScrollText, ShieldCheck, type LucideIcon } from "lucide-react";
import type { Backups } from "../types";
import { tx } from "../lib/i18n";
import { viewOfWatch, type MachineView } from "../lib/machineHash";
import type { WatchItem } from "../lib/machineWatch";

type Dot = "crit" | "warn";
export type ViewDots = Partial<Record<MachineView, Dot>>;

const VIEWS: [MachineView, string, LucideIcon][] = [
  ["apercu", tx("Aperçu"), LayoutDashboard],
  ["systeme", tx("Système"), Cpu],
  ["services", tx("Services"), Boxes],
  ["journaux", tx("Journaux"), ScrollText],
  ["sauvegardes", tx("Sauvegardes"), Archive],
  ["acces", tx("Accès et sécurité"), ShieldCheck],
];

const worse = (a: Dot | undefined, b: Dot | undefined): Dot | undefined => (a === "crit" || b === "crit" ? "crit" : a ?? b);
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
  return (
    <div role="tablist" aria-label={tx("Rubriques de la machine")} className="flex gap-1 overflow-x-auto border-b border-line">
      {VIEWS.filter(([id]) => id === view || !hidden.has(id)).map(([id, label, Icon]) => (
        <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => onPick(id)}
          className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-lg px-3.5 py-2 text-sm font-semibold transition-colors ${view === id ? "bg-card text-txt shadow-[inset_0_-1.5px_0_rgb(var(--link))]" : "text-muted hover:bg-bg2 hover:text-txt"}`}>
          <Icon size={15} strokeWidth={1.75} aria-hidden />{label}
          {dots[id] && <span className={`h-2 w-2 rounded-full ${dots[id] === "crit" ? "bg-bad" : "bg-warn"}`} title={dots[id] === "crit" ? tx("problème à regarder") : tx("à surveiller")} />}
        </button>
      ))}
    </div>
  );
}
