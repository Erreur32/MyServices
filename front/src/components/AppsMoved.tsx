// The applications that moved from the agent (or SSH) to a connector: what was taken over, what is left to do, the root rights a machine can take
// back. On the dashboard until it is closed (this browser), and always on Machines › Agents. Admin only.
import { ListChecks, X } from "lucide-react";
import { useEffect, useState } from "react";
import { read } from "../api";
import { changeCommand } from "../lib/agentAdd";
import type { AgentTls } from "../lib/agentCommand";
import { openConnector } from "../lib/connectorPrefill";
import { quiet } from "../lib/forms";
import { tx } from "../lib/i18n";
import { Copyable } from "./form";

interface Machine { name: string; ip: string }
export interface Moves {
  done: (Machine & { via: "agent" | "ssh" })[]; proxmox: (Machine & { via: "agent" | "ssh" })[];
  unused: (Machine & { url?: string | null; drop: string[] })[]; tls?: AgentTls | null;
}

const RIGHT: Record<string, string> = { dns: tx("DNS local"), npm: "Nginx Proxy Manager", pve: "Proxmox VE" };
const how = (via: string) => (via === "agent" ? tx("par l'agent") : tx("par SSH"));

export const movesCount = (m: Moves) => m.done.length + m.proxmox.length + m.unused.length;

/** The three lists; an empty one is not shown */
export function MovesList({ m }: Readonly<{ m: Moves }>) {
  return (
    <div className="flex flex-col gap-3 text-sm">
      {m.done.length > 0 && <section>
        <h3 className="font-bold text-ok">✓ {tx("Repris, rien à faire")}</h3>
        <ul className="mt-1 flex flex-col gap-1">{m.done.map((d) => (
          <li key={d.ip}><a href={`#settings/connectors/adguard/${encodeURIComponent(d.name)}`} className="text-link hover:underline">AdGuard Home · {d.name}</a> <span className="text-dim">{d.ip}, {tx("lu {0} comme avant", how(d.via))}</span></li>
        ))}</ul>
      </section>}
      {m.proxmox.length > 0 && <section>
        <h3 className="font-bold text-warn">{tx("Conseillé : lire Proxmox par son API")}</h3>
        <p className="mt-1 text-muted">{tx("Un jeton en lecture seule remplace le script root. Rien n'est coupé tant que l'API ne répond pas. L'API ne donne ni la température ni les ventilateurs.")}</p>
        <ul className="mt-1 flex flex-col gap-1.5">{m.proxmox.map((p) => (
          <li key={p.ip} className="flex flex-wrap items-center gap-2"><b>{p.name}</b><span className="text-dim">{p.ip}, {tx("lu {0}", how(p.via))}</span>
            <button type="button" className={quiet} onClick={() => openConnector({ type: "proxmox", name: p.name, url: `https://${p.ip}:8006` })}>{tx("Créer le connecteur")}</button></li>
        ))}</ul>
      </section>}
      {m.unused.length > 0 && <section>
        <h3 className="font-bold">{tx("Facultatif : retirer les droits devenus inutiles")}</h3>
        <p className="mt-1 text-muted">{tx("L'agent ne lit plus ces applications, mais garde le droit de le faire. Pour le retirer, collez la commande sur la machine, en root ou avec sudo. Le reste est gardé.")}</p>
        <ul className="mt-1 flex flex-col gap-2">{m.unused.map((u) => {
          const command = changeCommand(u.url || location.origin, `MSV_DROP=${u.drop.join(",")}`, m.tls);
          return (
            <li key={u.ip}>
              <details><summary className="cursor-pointer"><b>{u.name}</b> <span className="text-dim">{u.ip} · {u.drop.map((d) => RIGHT[d] ?? d).join(", ")}</span></summary>
                {command && <div className="mt-1.5"><Copyable text={command} /></div>}</details>
            </li>
          );
        })}</ul>
      </section>}
    </div>
  );
}

export function useMoves(): Moves | null {
  const [moves, setMoves] = useState<Moves | null>(null);
  useEffect(() => { read<Moves>("agents/moves").then(setMoves).catch(() => setMoves(null)); }, []);
  return moves;
}

const CLOSED = "msv-apps-moved-closed";
const wasClosed = () => {
  try { return localStorage.getItem(CLOSED) === "1"; } catch { return false; }
};

export function AppsMovedBanner() {
  const moves = useMoves(), [closed, setClosed] = useState(wasClosed);
  if (closed || !moves || !(moves.done.length + moves.proxmox.length)) return null;   // rights to take back alone are no news
  const close = () => {
    try { localStorage.setItem(CLOSED, "1"); } catch { /* private browsing: closed for this page only */ }
    setClosed(true);
  };
  return (
    <aside className="rounded-2xl border border-link/50 bg-link/5 px-4 py-3" aria-label={tx("Applications lues par des connecteurs")}>
      <div className="mb-2 flex items-center gap-3">
        <ListChecks size={18} className="shrink-0 text-link" aria-hidden />
        <p className="min-w-0 flex-1 text-sm text-muted"><b className="text-txt">{tx("Les applications ont maintenant leur connecteur")}</b>{" · "}{tx("l'agent lit la machine, les connecteurs lisent les applications. À retrouver dans Machines › Agents.")}</p>
        <button type="button" aria-label={tx("Fermer")} className="rounded-lg p-1.5 text-dim hover:bg-bg2 hover:text-txt" onClick={close}><X size={16} aria-hidden /></button>
      </div>
      <MovesList m={moves} />
    </aside>
  );
}
