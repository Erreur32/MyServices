// Step 4 of the setup assistant: every machine that answers, the ones left to settle first (one opened at a time), the others on one line each.
import { Check, ChevronDown, Download, KeyRound, Plug } from "lucide-react";
import { useState } from "react";
import type { AdviceView } from "../lib/access";
import { primary, quiet } from "../lib/forms";
import { tx } from "../lib/i18n";
import type { Machine } from "../types";
import { AccessChoice } from "./AccessChoice";
import { MachineIcon } from "./MachineIcon";

export interface AccessRow { m: Machine; v: AdviceView }
export interface AccessActs { onSetup: (row: AccessRow) => void; onAccept: (ip: string, on: boolean) => void }

const SETUP_ICON = { ssh: KeyRound, agent: Download, connector: Plug } as const;
const NAME = "flex min-w-0 items-center gap-3";
const small = `${quiet} shrink-0 px-2.5 py-1 text-xs`;

function Who({ m }: Readonly<{ m: Machine }>) {
  return (
    <span className={NAME}>
      <MachineIcon m={{ name: m.name, role: m.role, info: m.info, ttl: m.ttl, icon: m.icon ?? undefined }} reserve />
      <span className="min-w-0"><span className="block truncate font-medium text-txt" title={m.name}>{m.name}</span><span className="block font-mono text-xs text-dim">{m.ip}</span></span>
    </span>
  );
}

/** A machine to settle: what is advised on its line, why and the buttons once opened */
function ToSettle({ row, open, onToggle, onSetup, onAccept }: Readonly<{ row: AccessRow; open: boolean; onToggle: () => void } & AccessActs>) {
  const { m, v } = row, Icon = v.action && SETUP_ICON[v.action.setup];
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={onToggle} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-bg2/60 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <Who m={m} />
        <span className="hidden min-w-0 text-xs text-muted sm:block"><span className="block truncate">{v.now ? tx("Lue par {0}", v.now) : tx("Pas encore lue")}</span><span className="block truncate text-txt">{tx("Conseillé : {0}", v.title)}</span></span>
        <ChevronDown size={16} aria-hidden className={`text-dim transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="border-t border-line/60 bg-bg2/40 px-3 py-3 text-sm text-muted">
          <p>{v.explain ?? v.why}</p>
          {v.todo && <p className="mt-1.5">{v.todo}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {v.action && <button type="button" className={primary} onClick={() => onSetup(row)}>{Icon && <Icon size={14} aria-hidden />}{v.action.label}</button>}
            {v.status === "optimize" && <button type="button" className={quiet} title={tx("Garder la méthode actuelle : cette machine ne sera plus signalée comme à optimiser.")} onClick={() => onAccept(m.ip, true)}><Check size={14} aria-hidden />{tx("C'est suffisant ainsi")}</button>}
          </div>
        </div>
      )}
    </li>
  );
}

/** A machine with nothing to settle: how it is read, and what can still be changed */
function Settled({ row, onSetup, onAccept }: Readonly<{ row: AccessRow } & AccessActs>) {
  const { m, v } = row;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <Who m={m} />
      <span className="hidden min-w-0 truncate text-xs text-muted sm:block" title={v.why}>{v.now ? tx("Lue par {0}", v.now) : tx("Ping seul")}</span>
      {v.kept && <button type="button" className={small} onClick={() => onAccept(m.ip, false)}>{tx("Revoir")}</button>}
      {!v.kept && v.action && <button type="button" className={small} onClick={() => onSetup(row)}>{v.action.label}</button>}
      {!v.kept && !v.action && <Check size={16} className={v.now ? "text-ok" : "text-dim"} aria-label={tx("rien à faire")} />}
    </li>
  );
}

export function AssistantAccess({ rows, asleep, first, ...acts }: Readonly<{ rows: AccessRow[]; asleep: number; first: string } & AccessActs>) {
  const todo = rows.filter((r) => r.v.status !== "ok"), done = rows.filter((r) => r.v.status === "ok");
  const [picked, setPicked] = useState(first), [folded, setFolded] = useState(false);
  const opened = folded ? "" : (todo.find((r) => r.m.ip === picked) ?? todo[0])?.m.ip;   // once a machine is settled, the next one left opens
  const toggle = (ip: string) => { setFolded(opened === ip); setPicked(ip); };
  return (
    <div>
      <h2 className="text-xl font-bold">{tx("Comment lire chaque machine ?")}</h2>
      <p className="mt-2 text-sm text-muted">{tx("Une seule méthode suffit par machine, et la plus simple est conseillée. Les applications viennent à l'étape suivante.")}</p>
      <details className="mt-2 text-sm"><summary className="cursor-pointer text-link">{tx("Agent, connecteur ou SSH : la différence")}</summary><AccessChoice className="mt-2" /></details>
      {todo.length > 0
        ? <section className="mt-5">
            <h3 className="text-sm font-semibold text-txt">{tx("À régler")} <span className="font-normal text-dim">{todo.length}</span></h3>
            <ul className="mt-2 divide-y divide-line/60 overflow-hidden rounded-lg border border-line">
              {todo.map((r) => <ToSettle key={r.m.ip} row={r} open={opened === r.m.ip} onToggle={() => toggle(r.m.ip)} {...acts} />)}
            </ul>
          </section>
        : <p className="mt-5 flex items-center gap-2 text-sm text-txt"><Check size={16} className="shrink-0 text-ok" aria-hidden />{tx("Rien à régler. Vous pouvez continuer.")}</p>}
      {done.length > 0 && <section className="mt-5">
        <h3 className="text-sm font-semibold text-txt">{tx("Rien à faire")} <span className="font-normal text-dim">{done.length}</span></h3>
        <ul className="mt-2 divide-y divide-line/60 rounded-lg border border-line">{done.map((r) => <Settled key={r.m.ip} row={r} {...acts} />)}</ul>
      </section>}
      {asleep > 0 && <p className="mt-3 text-xs text-dim">{tx("Éteintes ou hors ligne : {0}. À régler quand elles seront allumées.", asleep)}</p>}
    </div>
  );
}
