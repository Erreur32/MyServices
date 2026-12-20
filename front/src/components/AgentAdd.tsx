// Machines → Agents: a new option for agents already installed. The banner says it and how many machines can take it, the bar above the table
// picks them, the window gives one command for all and follows each machine until its report shows the option.
import { HardDrive, Loader2, Plus, X } from "lucide-react";
import { useState } from "react";
import { addGroups, hiddenFor, hideFor, nextReport, sshLoop, type AddGroup } from "../lib/agentAdd";
import type { AgentTls } from "../lib/agentCommand";
import { primary, quiet } from "../lib/forms";
import { hm } from "../lib/format";
import { byCount, tx } from "../lib/i18n";
import { usePoll } from "../lib/polling";
import type { AgentInfo } from "../types";
import { Copyable } from "./form";
import { InfoNote } from "./InfoNote";
import { Overlay } from "./Overlay";
import { Badge } from "./ui";

const CHECK = "h-4 w-4 shrink-0 accent-[rgb(var(--link))]";
const addLabel = (n: number) => byCount(n, tx("Ajouter à {0} machine", n), tx("Ajouter à {0} machines", n));

export function AddBanner({ todo, onAdd }: Readonly<{ todo: AgentInfo[]; onAdd: () => void }>) {
  const ips = todo.map((a) => a.ip), [closed, setClosed] = useState("");
  if (!todo.length || closed === ips.join() || hiddenFor(ips)) return null;
  return (
    <section className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-link/60 bg-card p-4">
      <HardDrive size={22} className="shrink-0 text-link" aria-hidden />
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="font-bold">{tx("Nouvelle option : Santé des disques")}</h2>
        <p className="text-sm text-muted">{tx("Usure, secteurs abîmés et état de chaque disque.")} {byCount(todo.length, tx("{0} machine peut l'ajouter.", todo.length), tx("{0} machines peuvent l'ajouter.", todo.length))}</p>
      </div>
      <button type="button" className={primary} onClick={onAdd}><Plus size={14} aria-hidden />{addLabel(todo.length)}</button>
      <button type="button" className={quiet} title={tx("Le bandeau revient si une autre machine est concernée ; les cases du tableau restent.")} onClick={() => { hideFor(ips); setClosed(ips.join()); }}><X size={14} aria-hidden />{tx("Plus tard")}</button>
    </section>
  );
}

/** The machines that can take the option, and the ones ticked */
export interface Pick { todo: Set<string>; on: Set<string>; set: (ips: string[], on: boolean) => void }

export function PickBar({ pick, onAdd }: Readonly<{ pick: Pick; onAdd: () => void }>) {
  const all = pick.on.size === pick.todo.size;
  if (!pick.todo.size) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line bg-bg2 px-3 py-2">
      <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
        <input type="checkbox" className={CHECK} checked={all} ref={(el) => { if (el) el.indeterminate = pick.on.size > 0 && !all; }} onChange={() => pick.set([...pick.todo], !all)} />
        {tx("Tout sélectionner ({0} sur {1})", pick.on.size, pick.todo.size)}
      </label>
      <span className="text-sm text-muted">{tx("Santé des disques")}</span>
      <button type="button" className={`${primary} ml-auto`} disabled={!pick.on.size} onClick={onAdd}><Plus size={14} aria-hidden />{addLabel(pick.on.size)}</button>
    </div>
  );
}

export function PickCell({ a, name, pick }: Readonly<{ a: AgentInfo; name: string; pick: Pick }>) {
  return (
    <td className="py-2 pl-3">
      {pick.todo.has(a.ip) && <input type="checkbox" className={`${CHECK} align-middle`} aria-label={tx("Choisir {0}", name)} checked={pick.on.has(a.ip)} onChange={(e) => pick.set([a.ip], e.target.checked)} />}
    </td>
  );
}

/** A machine whose report does not show the option yet: when the next one comes, so that the wait does not read as a failure */
function Waiting({ a }: Readonly<{ a: AgentInfo }>) {
  const r = nextReport(a, Date.now());
  return (
    <span className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
      {r && <span className="text-xs text-muted" title={tx("Dernier relevé à {0}, sans l'option", hm(r.last))}>{r.late ? tx("relevé attendu depuis {0}", hm(r.next)) : tx("prochain relevé vers {0}", hm(r.next))}</span>}
      <Badge tone={r?.late ? "warn" : "info"}><Loader2 size={12} className="animate-spin motion-reduce:animate-none" aria-hidden />{tx("En attente")}</Badge>
    </span>
  );
}

function Group({ g, waiting, nameOf }: Readonly<{ g: AddGroup; waiting: Set<string>; nameOf: (a: AgentInfo) => string }>) {
  return (
    <div className="mt-3">
      {g.command ? <Copyable text={g.command} /> : <p className="text-sm text-warn">{tx("Adresse de MyServices inconnue pour ces machines : faites une « Nouvelle commande » avec la clé de chacune.")}</p>}
      <ul className="m-0 mt-3 list-none rounded-lg border border-line p-0">
        {g.agents.map((a) => (
          <li key={a.ip} className="flex items-center gap-3 border-t border-line/60 px-3 py-2 text-sm first:border-t-0">
            <b className="truncate">{nameOf(a)}</b><span className="font-mono text-xs text-dim">{a.ip}</span>
            <span className="ml-auto">{waiting.has(a.ip) ? <Waiting a={a} /> : <Badge tone="ok">✓ {tx("Fait")}</Badge>}</span>
          </li>
        ))}
      </ul>
      {g.command && g.agents.length > 1 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-link">{tx("J'ai un accès SSH root à ces machines : tout faire d'un coup")}</summary>
          <div className="mt-2"><Copyable text={sshLoop(g)} oneLine /></div>
        </details>
      )}
    </div>
  );
}

/** `agents`: the machines picked when the window opened, as last read; `waiting`: the ones whose last report does not show the option yet; `page`: the address of this page, for an agent whose own is not known */
export function AddWindow({ agents, waiting, nameOf, page, tls, reload, onClose }: Readonly<{
  agents: AgentInfo[]; waiting: Set<string>; nameOf: (a: AgentInfo) => string; page: string; tls?: AgentTls | null; reload: () => void; onClose: () => void;
}>) {
  const left = agents.filter((a) => waiting.has(a.ip)).length;
  usePoll(reload, left ? 5000 : 60_000, false);
  return (
    <Overlay medium title={<><HardDrive size={18} aria-hidden />{tx("Ajouter « Santé des disques »")}</>} onClose={onClose}>
      <p className="mt-3 text-sm">{tx("Collez cette commande sur chaque machine de la liste, en root ou avec un compte qui a sudo.")} <b>{tx("C'est la même partout.")}</b></p>
      <InfoNote className="mt-2">{tx("Elle garde le jeton et les options déjà en place. Elle ne contient aucun secret et n'expire pas : vous pouvez fermer cette fenêtre et revenir. Le paquet smartmontools doit être installé (apt install smartmontools).")}</InfoNote>
      {addGroups(agents, page, tls).map((g) => <Group key={g.url} g={g} waiting={waiting} nameOf={nameOf} />)}
      {left > 0 && <p className="mt-3 rounded-lg border border-link/40 bg-link/10 px-3 py-2 text-sm">{tx("Commande déjà collée ? Ne la recollez pas : une ligne « En attente » n'est pas une erreur. Elle passe à « Fait » toute seule au relevé suivant de la machine, dont l'heure est indiquée.")}</p>}
      {left === 0 && <p className="mt-3 text-sm font-semibold text-ok">{tx("C'est fait sur toutes ces machines.")}</p>}
    </Overlay>
  );
}
