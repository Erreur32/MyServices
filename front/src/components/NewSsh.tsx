// « + SSH connection »: the machine, the app's key to authorise there, then the account and the test. SSH is the last resort: when an agent can be
// installed, or already reads the machine, the window says so before anything is set.
import { KeyRound } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { read, send, type Snapshot } from "../api";
import { describeAdvice } from "../lib/access";
import { askClose, openEditor } from "../lib/editors";
import { input, quiet } from "../lib/forms";
import { tx } from "../lib/i18n";
import { pokeScan } from "../lib/scan";
import type { Advice, MachineConf, MachinesSettings } from "../types";
import { InfoNote } from "./InfoNote";
import { Overlay } from "./Overlay";
import { KeyToAuthorize, SshParams, type CheckResult } from "./SshParams";

function Step({ n, title, children }: Readonly<{ n: number; title: string; children: ReactNode }>) {
  return (
    <section className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3">
      <span className="grid h-7 w-7 place-items-center rounded-full border border-line bg-bg2 text-xs font-bold text-muted" aria-hidden>{n}</span>
      <div className="min-w-0"><h3 className="mb-2 mt-1 text-sm font-semibold text-txt">{title}</h3>{children}</div>
    </section>
  );
}

/** Why SSH may not be the way for this machine; nothing when it is */
export function SshLastResort({ ip, advice }: Readonly<{ ip: string; advice?: Advice }>) {
  if (!advice) return null;
  const agent = advice.current.includes("agent");
  if (!agent && !advice.agent_possible) return null;
  return (
    <InfoNote className="mt-2">
      {agent ? tx("L'agent lit déjà cette machine : le SSH n'apporterait rien de plus, sauf cas particulier.") : tx("Un agent est conseillé ici : sans clé à autoriser ni port à ouvrir. {0}", describeAdvice(ip, advice).why)}
      {!agent && <>{" "}<button type="button" className="font-semibold text-link hover:underline" onClick={() => openEditor({ kind: "machine", ip, tab: "agent" })}>{tx("Installer l'agent")}</button></>}
    </InfoNote>
  );
}

/** What the machine keeps once its access is written: Windows is read for its health only */
export function withSsh(m: MachineConf, alias: string): MachineConf {
  return m.os === "windows" ? { ...m, health: alias } : { ...m, ssh: alias, health: undefined };
}

function AccessSteps({ ip, m, st }: Readonly<{ ip: string; m: MachineConf; st: MachinesSettings }>) {
  const known = st.aliases.find((a) => a.ip === ip), [user, setUser] = useState(known?.user || "root"), [alias, setAlias] = useState(known?.alias ?? null);
  const windows = m.os === "windows";
  const save = async (r: { alias: string }) => {
    await send("PUT", `machines/settings/${ip}`, { machine: withSsh(m, r.alias), process: windows ? null : !!st.process_hosts[ip], extra: [] });
    setAlias(r.alias);
    void send("POST", `machines/settings/${ip}/refresh`).then(pokeScan, () => undefined);
  };
  return <>
    <Step n={2} title={tx("Autoriser la clé de MyServices")}><KeyToAuthorize user={user} kind={windows ? "windows" : "linux"} /></Step>
    <Step n={3} title={tx("Enregistrer et tester")}>
      <SshParams ip={ip} known={known} alias={alias} onUser={setUser} onApplied={save} probe={() => send<CheckResult>("POST", `machines/settings/${ip}/check`)} />
    </Step>
  </>;
}

export function NewSshEditor({ snap }: Readonly<{ snap: Snapshot }>) {
  const [st, setSt] = useState<MachinesSettings | null>(null), [advice, setAdvice] = useState<Record<string, Advice>>({}), [ip, setIp] = useState("");
  useEffect(() => {   // read once: the machine picked stays in the list after its access is saved
    read<MachinesSettings>("machines/settings").then(setSt).catch(() => undefined);
    read<{ advice: Record<string, Advice> }>("machines/advice").then((r) => setAdvice(r.advice)).catch(() => undefined);
  }, []);
  const free = Object.entries(st?.machines ?? {}).filter(([, m]) => !m.disabled && typeof m.ssh !== "string").sort(([, a], [, b]) => a.name.localeCompare(b.name));
  const off = !!ip && snap.data.machine_list.find((x) => x.ip === ip)?.ping === false;
  let body = <p className="mt-3 text-sm text-muted">{tx("Chargement…")}</p>;
  if (st && free.length === 0) body = <p className="mt-3 text-sm text-dim">{tx("Toutes les machines suivies ont déjà une connexion SSH. Une machine nouvelle s'ajoute dans Machines, « Ajouter une machine ».")}</p>;
  else if (st) body = (
    <div className="mt-3 flex flex-col gap-5">
      <p className="text-sm text-muted">{tx("Le SSH sert en dernier recours : un Mac, un ESXi sans API, ou une machine où l'agent ne s'installe pas.")}</p>
      <Step n={1} title={tx("Choisir la machine")}>
        <select className={`${input} max-w-md`} aria-label={tx("Machine")} value={ip} onChange={(e) => setIp(e.target.value)}>
          <option value="">{tx("Choisir la machine…")}</option>
          {free.map(([at, m]) => <option key={at} value={at}>{m.name} · {at}</option>)}
        </select>
        {off && <p className="mt-2 text-sm text-warn">{tx("Cette machine ne répond pas : allumez-la avant de tester.")}</p>}
        <SshLastResort ip={ip} advice={advice[ip]} />
      </Step>
      {ip && <AccessSteps key={ip} ip={ip} m={st.machines[ip]} st={st} />}
    </div>
  );
  return (
    <Overlay title={<><KeyRound size={18} aria-hidden />{tx("Nouvelle connexion SSH")}</>} onClose={askClose}>
      {body}
      <div className="mt-5 flex justify-end border-t border-line/60 pt-3"><button type="button" className={quiet} onClick={askClose}>{tx("Annuler")}</button></div>
    </Overlay>
  );
}
