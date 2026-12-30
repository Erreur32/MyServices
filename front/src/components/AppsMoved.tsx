// The applications that moved from the agent (or SSH) to a connector: what was taken over, what is left to do, the root rights a machine can take
// back. The page of the agents shows it all, the dashboard only what is left to do, until « Noted » is clicked. Admin only.
import { Check, Info, ListChecks } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { read } from "../api";
import { changeCommand } from "../lib/agentAdd";
import type { AgentTls } from "../lib/agentCommand";
import { openConnector } from "../lib/connectorPrefill";
import { linkBtn, quiet } from "../lib/forms";
import { hideHint, useHints } from "../lib/hints";
import { plural, tx } from "../lib/i18n";
import { Copyable } from "./form";

interface Machine { name: string; ip: string }
export interface Moves {
  done: (Machine & { via: "agent" | "ssh" })[]; proxmox: (Machine & { via: "agent" | "ssh" })[];
  npm: (Machine & { connector: string })[];   // Nginx Proxy Manager still read by an agent: it leaves the agent for its API
  unused: (Machine & { url?: string | null; drop: string[]; npm_by?: string | null })[]   // npm_by: the connector that answered in place of the agent
 ; tls?: AgentTls | null;
}

const RIGHT: Record<string, string> = { dns: tx("DNS local"), npm: "Nginx Proxy Manager", pve: "Proxmox VE" };
const small = `${quiet} px-2.5 py-1 text-xs`;
const how = (via: string) => (via === "agent" ? tx("par l'agent") : tx("par SSH"));

export const movesCount = (m: Moves) => m.done.length + m.proxmox.length + m.npm.length + m.unused.length;
/** Without what was taken over by itself */
export const movesToDo = (m: Moves): Moves => ({ ...m, done: [] });

/** One group: its name, a sentence when there is something to decide, then its lines, all aligned on the same columns */
function Group({ title, text, children }: Readonly<{ title: string; text?: string; children: ReactNode }>) {
  return (
    <section>
      <h3 className="text-sm font-semibold text-txt">{title}</h3>
      {text && <p className="mt-0.5 max-w-3xl text-xs leading-relaxed text-muted">{text}</p>}
      <ul className="mt-2 divide-y divide-line/60 rounded-lg border border-line bg-bg">{children}</ul>
    </section>
  );
}

function Line({ app, machine, ip, state, action }: Readonly<{ app: string; machine: string; ip: string; state: string; action?: ReactNode }>) {
  return (
    <li className="grid items-center gap-x-4 gap-y-1 px-3 py-2 text-sm sm:grid-cols-[11rem_minmax(0,16rem)_minmax(0,1fr)_auto]">
      <span className="truncate font-medium text-txt" title={app}>{app}</span>
      <span className="truncate text-muted">{machine} <span className="text-xs text-dim">{ip}</span></span>
      <span className="truncate text-xs text-dim" title={state}>{state}</span>
      {action ?? <span />}
    </li>
  );
}

/** Root rights a machine can take back: the command shows on demand */
function Unused({ u, tls }: Readonly<{ u: Moves["unused"][number]; tls?: AgentTls | null }>) {
  const [open, setOpen] = useState(false);
  const command = changeCommand(u.url || location.origin, `MSV_DROP=${u.drop.join(",")}`, tls);
  return <>
    <Line app={tx("Droits root")} machine={u.name} ip={u.ip} state={u.drop.map((d) => (d === "npm" && u.npm_by ? tx("{0} (connecteur « {1} » vérifié ✓)", RIGHT.npm, u.npm_by) : RIGHT[d] ?? d)).join(", ")}
      action={command && <button type="button" className={small} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? tx("Masquer") : tx("Voir la commande")}</button>} />
    {open && command && <li className="px-3 py-2"><Copyable text={command} /></li>}
  </>;
}

/** The groups, what is left to do first; an empty one is not shown */
export function MovesList({ m }: Readonly<{ m: Moves }>) {
  return (
    <div className="flex flex-col gap-4">
      {m.proxmox.length > 0 && <Group title={tx("Conseillé : lire Proxmox par son API")}
        text={tx("Il faut un jeton en lecture seule. La lecture actuelle continue tant que l'API ne répond pas. Température et ventilateurs ne sont pas donnés par l'API.")}>
        {m.proxmox.map((p) => <Line key={p.ip} app="Proxmox VE" machine={p.name} ip={p.ip} state={tx("lu {0}", how(p.via))}
          action={<button type="button" className={small} onClick={() => openConnector({ type: "proxmox", name: p.name, url: `https://${p.ip}:8006` })}>{tx("Créer le connecteur")}</button>} />)}
      </Group>}
      {m.npm.length > 0 && <Group title={tx("Conseillé : lire Nginx Proxy Manager par son API")}
        text={tx("L'agent ne le lira plus dans une prochaine version. Rien ne se perd : l'API donne les mêmes listes. Il faut un compte NPM en lecture seule, sans double authentification.")}>
        {m.npm.map((n) => <Line key={`${n.ip}/${n.connector}`} app="Nginx Proxy Manager" machine={n.name} ip={n.ip} state={tx("lu {0}", how("agent"))}
          action={<a href={`#settings/connectors/npm/${encodeURIComponent(n.connector)}`} className={`${small} no-underline`}>{tx("Passer à l'API")}</a>} />)}
      </Group>}
      {m.unused.length > 0 && <Group title={tx("Facultatif : retirer les droits devenus inutiles")}
        text={tx("L'agent ne lit plus ces applications, mais garde le droit de le faire. La commande se colle sur la machine, en root ou avec sudo ; le reste est gardé.")}>
        {m.unused.map((u) => <Unused key={u.ip} u={u} tls={m.tls} />)}
      </Group>}
      {m.done.length > 0 && <Group title={tx("Repris, rien à faire")}>
        {m.done.map((d) => <Line key={d.ip} app="AdGuard Home" machine={d.name} ip={d.ip} state={tx("lu {0} comme avant", how(d.via))}
          action={<a href={`#settings/connectors/adguard/${encodeURIComponent(d.name)}`} className={linkBtn}>{tx("Ouvrir")}</a>} />)}
      </Group>}
    </div>
  );
}

export function useMoves(): Moves | null {
  const [moves, setMoves] = useState<Moves | null>(null);
  useEffect(() => { read<Moves>("agents/moves").then(setMoves).catch(() => setMoves(null)); }, []);
  return moves;
}

const HINT = "apps-moved-npm";   // validated once, it leaves both pages in this browser; Appearance shows it again with the other hints

function Noted() {
  return <button type="button" className={`${small} shrink-0`} onClick={() => hideHint(HINT)}><Check size={14} aria-hidden />{tx("C'est noté")}</button>;
}

/** On Agents and SSH › Agents: a hint of one line (the look of InfoNote), opened for the detail; it is no section of the page */
export function MovesNote({ m }: Readonly<{ m: Moves }>) {
  const { hidden } = useHints(HINT), todo = movesCount(movesToDo(m));
  if (hidden || !movesCount(m)) return null;
  return (
    <div role="note" className="flex items-start gap-3 rounded-lg border border-line bg-bg2/40 px-3 py-2 text-xs text-muted">
      <details className="min-w-0 flex-1 py-1">
        <summary className="cursor-pointer">
          <Info size={14} className="mx-1 inline text-link" aria-hidden />{tx("Applications passées aux connecteurs")}{" · "}{todo ? <b className="text-txt">{plural(todo, "conseil")}</b> : tx("rien à faire")}
        </summary>
        <div className="mt-3 pb-1"><MovesList m={m} /></div>
      </details>
      <Noted />
    </div>
  );
}

export function AppsMovedBanner() {
  const { hidden } = useHints(HINT), moves = useMoves();
  const todo = moves && movesToDo(moves);
  if (hidden || !todo || !movesCount(todo)) return null;
  return (
    <aside className="rounded-2xl border border-line bg-bg2/40 px-4 py-3" aria-label={tx("À faire après la mise à jour")}>
      <div className="mb-3 flex items-center gap-3">
        <ListChecks size={18} className="shrink-0 text-link" aria-hidden />
        <b className="min-w-0 flex-1 text-sm">{tx("À faire après la mise à jour")}</b>
        <Noted />
      </div>
      <MovesList m={todo} />
    </aside>
  );
}
