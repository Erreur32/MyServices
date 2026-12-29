// Last frame of the setup assistant: what MyServices reads now, and what is left to do, each line opening the place that settles it.
import { ArrowRight, ChevronRight, CircleCheck } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { read } from "../api";
import type { Snapshot } from "../api";
import { STEPS, type AssistantProgress, type AssistantStep } from "../lib/assistant";
import { recapOf, type AssistantRecap as Recap, type MachineToSet, type Way } from "../lib/assistantRecap";
import { primary } from "../lib/forms";
import { byCount, tx } from "../lib/i18n";
import { plural } from "../lib/summary";
import type { Advice } from "../types";
import { useTools, type Tools } from "./assistantTools";

const WAY: Record<Way, string> = { agent: tx("par l'agent"), ssh: tx("par SSH"), connector: tx("par un connecteur"), ping: tx("ping seul") };
const LINE = "flex w-full items-center gap-3 px-3 py-2 text-left text-sm no-underline hover:bg-bg2/60";
const SHOWN = 5;   // machines named one by one; the others are counted

function Fact({ label, value, children }: Readonly<{ label: string; value: ReactNode; children?: ReactNode }>) {
  return (
    <div className="grid gap-x-4 gap-y-0.5 px-3 py-2.5 sm:grid-cols-[9rem_3rem_minmax(0,1fr)] sm:items-baseline">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-lg font-bold tabular-nums text-txt">{value}</dd>
      <dd className="text-xs text-dim">{children}</dd>
    </div>
  );
}

function LineText({ what, detail }: Readonly<{ what: string; detail: string }>) {
  return <><span className="min-w-0 flex-1 truncate text-txt">{what}</span><span className="shrink-0 text-xs text-dim">{detail}</span><ChevronRight size={14} className="shrink-0 text-dim" aria-hidden /></>;
}

const toDo = (m: MachineToSet) => (m.status === "todo" ? tx("à régler : {0}", m.title) : tx("à optimiser : {0}", m.title));

export function RecapView({ r, tools, skipped, onMachine, onStep }: Readonly<{
  r: Recap; tools: Tools | null; skipped: AssistantStep[]; onMachine: (ip: string) => void; onStep: (id: AssistantStep) => void;
}>) {
  const found = tools?.found.length ?? 0, steps = STEPS.filter((s) => skipped.includes(s.id) && s.id !== "tools"), more = r.todo.length - SHOWN;
  const nothing = r.todo.length + found + steps.length === 0;
  return (
    <section className="mt-4 rounded-2xl border border-line bg-card p-5" aria-label={tx("Résumé")}>
      <h2 className="flex items-center gap-2 text-lg font-bold"><CircleCheck size={20} className="shrink-0 text-ok" aria-hidden />{nothing ? tx("Tout est en place") : tx("L'essentiel est en place")}</h2>
      <p className="mt-1 text-sm text-muted">{tx("Voici ce que MyServices lit aujourd'hui sur votre réseau.")}</p>
      <dl className="mt-4 divide-y divide-line/60 rounded-lg border border-line">
        <Fact label={tx("Machines")} value={r.active}>{[...r.ways.map((w) => `${w.n} ${WAY[w.way]}`), ...(r.off ? [byCount(r.off, tx("{0} éteinte, à voir plus tard", r.off), tx("{0} éteintes, à voir plus tard", r.off))] : [])].join(" · ")}</Fact>
        {tools && <Fact label={tx("Connecteurs")} value={tools.linked}>{tx("applications et outils reliés")}</Fact>}
      </dl>
      {!nothing && <>
        <h3 className="mt-5 text-sm font-semibold text-txt">{tx("Pour aller plus loin")}</h3>
        <ul className="mt-2 divide-y divide-line/60 overflow-hidden rounded-lg border border-line">
          {r.todo.slice(0, SHOWN).map((m) => <li key={m.ip}><button type="button" className={LINE} onClick={() => onMachine(m.ip)}><LineText what={m.name} detail={toDo(m)} /></button></li>)}
          {more > 0 && <li><button type="button" className={LINE} onClick={() => onMachine(r.todo[SHOWN].ip)}><LineText what={plural(more, "autre machine", "autres machines")} detail={tx("à régler ou à optimiser")} /></button></li>}
          {found > 0 && <li><a href="#settings/connectors/detected" className={LINE}><LineText what={plural(found, "application reconnue", "applications reconnues")} detail={tx("à relier")} /></a></li>}
          {steps.map((s) => <li key={s.id}><button type="button" className={LINE} onClick={() => onStep(s.id)}><LineText what={s.title} detail={tx("étape passée")} /></button></li>)}
        </ul>
      </>}
      <div className="mt-5 flex justify-end"><a href="#home" className={`${primary} no-underline`}>{tx("Aller au tableau de bord")}<ArrowRight size={14} aria-hidden /></a></div>
    </section>
  );
}

/** Nothing before the advice is read: no figure that would change under the eyes */
export function AssistantRecap({ snap, p, rev, onMachine, onStep }: Readonly<{ snap: Snapshot; p: AssistantProgress; rev: number; onMachine: (ip: string) => void; onStep: (id: AssistantStep) => void }>) {
  const [advice, setAdvice] = useState<Record<string, Advice> | null>(null), tools = useTools(snap, rev);
  useEffect(() => { read<{ advice: Record<string, Advice> }>("machines/advice").then((r) => setAdvice(r.advice)).catch(() => undefined); }, [snap.data.generated, rev]);
  if (!advice) return null;
  return <RecapView r={recapOf(snap.data.machine_list, advice, p.accepted)} tools={tools} skipped={p.skipped} onMachine={onMachine} onStep={onStep} />;
}
