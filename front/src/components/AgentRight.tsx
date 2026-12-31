// One line to paste on a machine that already has the agent, shown where the need is (a connector's form, a backup folder): it adds one reading
// and keeps the token and every option in place (MSV_ADD of agent/install.sh).
import { useCallback, useEffect, useState } from "react";
import { read, send } from "../api";
import { changeCommand, npmEnv } from "../lib/agentAdd";
import { backupDirs, npmProblem } from "../lib/agentCommand";
import { act, input, type Note } from "../lib/forms";
import { plural, tx } from "../lib/i18n";
import type { AgentInfo, AgentsState } from "../types";
import { Box } from "./AgentLinuxOptions";
import { Copyable, Field, NoteLine } from "./form";
import { InfoNote } from "./InfoNote";
import { NpmScript } from "./NpmScript";

const FRAME = "flex flex-col gap-2 rounded-lg border border-link/40 bg-link/5 p-3 text-sm";

/** The agents of MyServices, read again on demand */
function useAgents(): [AgentsState | null, () => void] {
  const [state, setState] = useState<AgentsState | null>(null);
  const reload = useCallback(() => { read<AgentsState>("agents").then(setState).catch(() => undefined); }, []);
  useEffect(reload, [reload]);
  return [state, reload];
}

function PasteThis({ state, agent, change }: Readonly<{ state: AgentsState; agent: AgentInfo; change: string }>) {
  const command = changeCommand(agent.url || location.origin, change, state.tls);
  return command ? <Copyable text={command} /> : <p className="text-warn">{tx("Adresse de MyServices inconnue pour cette machine : faites une « Nouvelle commande » dans Sources de données › Agents et SSH.")}</p>;
}

/** NPM read by the agent: what its npm-api.sh is, or the command that sets it (address, automatic updates; the account is asked on the machine) */
function NpmReading({ state, agent, reload }: Readonly<{ state: AgentsState; agent: AgentInfo; reload: () => void }>) {
  const there = agent.options?.npm !== undefined, own = !agent.options?.npm;
  const [address, setAddress] = useState(""), [auto, setAuto] = useState(agent.options?.npmAuto !== false);
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false);
  const update = async () => {
    setBusy(true);
    if (await act(() => send("POST", `agents/${agent.id}/update`), tx("demandée : l'agent mettra npm-api.sh à jour à son prochain relevé"), setNote)) reload();
    setBusy(false);
  };
  const wrong = npmProblem({ npm: "", npmUrl: address });
  const form = <>
    <p>{there ? tx("Collez cette commande sur la machine, en root ou avec sudo. Le compte NPM déjà donné est gardé.")
      : tx("Collez cette commande sur la machine, en root ou avec sudo. Elle installe npm-api.sh pour l'agent et demande le compte NPM dans le terminal : il reste sur la machine.")}</p>
    <div className="max-w-md">
      <Field label={tx("Adresse de l'admin de NPM vue de la machine")}><input className={input} placeholder="http://127.0.0.1:81" value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
    </div>
    <Box on={auto} onChange={setAuto}>{tx("Mettre à jour npm-api.sh automatiquement")}</Box>
    {wrong ? <p className="text-warn">{tx("Adresse attendue : http://hôte:port")}</p> : <PasteThis state={state} agent={agent} change={npmEnv(address, auto)} />}
  </>;
  return (
    <div className={FRAME}>
      {there && <p className="flex flex-wrap items-center gap-2"><b className="text-ok">✓ {tx("L'agent de {0} lit ce NPM", agent.name)}</b>
        {agent.npm && <NpmScript n={agent.npm} path={agent.options?.npm || undefined} busy={busy} onRequest={() => void update()} />}</p>}
      {!there && form}
      {there && own && <details><summary className="cursor-pointer text-link">{tx("Changer l'adresse ou les mises à jour")}</summary><div className="mt-2 flex flex-col gap-2">{form}</div></details>}
      <NoteLine note={note} />
    </div>
  );
}

/** Under a connector read by the agent of a machine: nothing when that agent already gives it */
export function AgentReading({ type, ip }: Readonly<{ type: string; ip: string }>) {
  const [state, reload] = useAgents();
  const agent = state?.agents.find((a) => a.ip === ip && a.state !== "révoqué");
  if (!state || !ip) return null;
  if (!agent) return <InfoNote tone="warn">{tx("Aucun agent sur {0} : installez-le dans Sources de données › Agents et SSH.", ip)}</InfoNote>;
  if (type === "npm") return <NpmReading key={agent.id} state={state} agent={agent} reload={reload} />;
  if (agent.options?.dns) return null;
  return (
    <div className={FRAME}>
      <p>{tx("L'agent de {0} n'a pas encore le droit de lire le DNS. Collez cette commande sur la machine, en root ou avec sudo : elle garde tout le reste.", agent.name)}</p>
      <PasteThis state={state} agent={agent} change="MSV_ADD=dns" />
    </div>
  );
}

/** The folders one agent refuses, in one command */
function FoldersOf({ state, ip, dirs }: Readonly<{ state: AgentsState; ip: string; dirs: string[] }>) {
  const agent = state.agents.find((a) => a.ip === ip && a.state !== "révoqué");
  if (agent?.kind !== "linux") return null;
  const safe = dirs.filter((d) => backupDirs(d)[0] === d), unsafe = dirs.filter((d) => !safe.includes(d));   // the installer refuses them too: the path goes in a root command
  return <>
    {safe.length > 0 && <div className={FRAME}>
      <p>{tx("L'agent de {0} n'a pas encore le droit de lire {1}. Collez cette commande sur la machine, en root ou avec sudo : elle ajoute tout d'un coup et garde le reste. La page se met à jour seule, en 10 minutes environ.",
        agent.name, plural(safe.length, tx("dossier suivi"), tx("dossiers suivis")))}</p>
      <PasteThis state={state} agent={agent} change={`MSV_ADD=backups MSV_BACKUP_DIRS=${safe.join(",")}`} />
    </div>}
    {unsafe.length > 0 && <InfoNote tone="warn">{tx("L'agent de {0} n'accepte pas {1} : seuls les chemins complets sans espace, accent ni caractère spécial sont possibles.", agent.name, unsafe.join(", "))}</InfoNote>}
  </>;
}

/** Backup folders refused by the agents: out of the list the root user of each machine keeps, which MyServices cannot change by itself. One
 *  command per machine, and the agents read once for all */
export function AgentFolders({ wanted }: Readonly<{ wanted: { ip: string; dirs: string[] }[] }>) {
  const [state] = useAgents();
  return state && <div className="flex flex-col gap-2">{wanted.map((w) => <FoldersOf key={w.ip} state={state} {...w} />)}</div>;
}
