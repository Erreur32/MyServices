// Dashboard banner (admin): a npm-api.sh read by an agent is older than the version of MyServices and nobody will update it by itself (a
// copy set by hand, or the agent's update turned off). Closed by browser until the next version of the script.
import { PackageOpen, X } from "lucide-react";
import { useEffect, useState } from "react";
import { read } from "../api";
import { npmWaiting } from "../lib/npmScript";
import { plural, tx } from "../lib/i18n";
import { quiet } from "../lib/forms";
import type { AgentInfo, AgentsState } from "../types";

const CLOSED = "msv-npm-banner-closed";   // the version the banner was closed for

const closedFor = (): string | null => {
  try { return localStorage.getItem(CLOSED); } catch { return null; }
};

export function NpmBanner() {
  const [waiting, setWaiting] = useState<AgentInfo[]>([]), [closed, setClosed] = useState(closedFor);
  useEffect(() => {
    read<AgentsState>("agents").then((r) => setWaiting(npmWaiting(r.agents))).catch(() => setWaiting([]));
  }, []);
  const latest = waiting[0]?.npm?.latest;
  if (!waiting.length || !latest || closed === latest) return null;
  const close = () => {
    try { localStorage.setItem(CLOSED, latest); } catch { /* private browsing: closed for this page only */ }
    setClosed(latest);
  };
  return (
    <aside className="flex flex-wrap items-center gap-3 rounded-2xl border border-warn/40 bg-warn/5 px-4 py-3" aria-label={tx("npm-api.sh à mettre à jour")}>
      <PackageOpen size={18} className="shrink-0 text-warn" aria-hidden />
      <p className="min-w-0 flex-1 text-sm text-muted">
        <b className="text-txt">{tx("npm-api.sh v{0} disponible", latest)}</b>{" · "}
        {tx("à mettre à jour sur {0} : {1}", plural(waiting.length, "machine"), waiting.map((a) => a.name).join(", "))}
      </p>
      <a href="#settings/machines/agents" className={`${quiet} no-underline`}>{tx("Voir les agents")}</a>
      <button type="button" aria-label={tx("Fermer")} title={tx("Fermer jusqu'à la prochaine version")} className="rounded-lg p-1.5 text-dim hover:bg-bg2 hover:text-txt"
        onClick={close}><X size={16} aria-hidden /></button>
    </aside>
  );
}
