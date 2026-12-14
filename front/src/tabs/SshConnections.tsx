// Machines → SSH connections: every machine read over SSH, where it connects (account@address:port), whether its last read went through,
// and whether SSH is still needed there: an agent reads the same health every minute, SSH stays useful only for what the agent does not read
// (backups, NPM, AdGuard, a hypervisor). Each row has its switch: off at once (« Undo » for a while), on again with the access already known,
// else the machine's window opens on its SSH tab to set one. « SSH settings » opens that window on the SSH tab (lib/editors; « + » for a new
// one picks the machine first). The app's key is the band on top, and each row tells which key the machine signs in with.
import { Cpu, Plus, PlugZap, Terminal } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { openEditor } from "../lib/editors";
import { read, send, type Snapshot } from "../api";
import type { Advice, AgentInfo, MachineConf, MachinesSettings, SystemState } from "../types";
import { AgentGaps } from "../components/AgentGaps";
import { AppKeyBand, keyOf } from "../components/AppKey";
import { Badge, Dim, SortTh, type Tone } from "../components/ui";
import { useSort } from "../lib/filter";
import { StatTile } from "../components/StatTile";
import { InfoNote } from "../components/InfoNote";
import { FoldPanel } from "../components/FoldPanel";
import { PageHead } from "../components/PageHead";
import { MachineIcon } from "../components/MachineIcon";
import { sshNeed, sshRows, sshSwitchBody, type SshNeed, type SshRow, type SshState } from "../lib/accessLists";
import { byCount, plural, tx } from "../lib/i18n";
import { NoteLine, Switch } from "../components/form";
import { act, primary, quiet, type Note } from "../lib/forms";
import { pokeScan } from "../lib/scan";

const UNDO_MS = 10_000;   // how long « Undo » stays after a switch turned off
const DIMMED = "[&>td:not(:nth-last-child(-n+2))]:opacity-50";   // a greyed row: all but its switch and its button

/** What needs SSH on a machine, in words (codes from the server, access_advice.ssh_uses) */
const USE: Record<string, string> = { backups: tx("sauvegardes"), npm: "NPM", adguard: "AdGuard", borgmatic: "borgmatic", proxmox: "Proxmox", esxi: "ESXi",
  virsh: "KVM", incus: "Incus", lxc: "LXD", vboxmanage: "VirtualBox" };
const useText = (codes: string[]) => codes.map((c) => USE[c] ?? c).join(", ");

const STATE: Record<SshState, [Tone, string]> = {
  ok: ["ok", tx("lue")],
  refused: ["bad", tx("refusée")],
  unread: ["info", tx("pas encore lue")],
  off: ["off", tx("coupée à la main")],
};

/** The two lines of a machine that must keep its SSH: why it does, and what can still be done */
function KeepSsh({ why, children }: Readonly<{ why: ReactNode; children?: ReactNode }>) {
  return (
    <span className="flex flex-col items-start gap-0.5 text-xs">
      <Badge tone="warn">{tx("SSH à garder")}</Badge>
      <span className="text-muted">{why}</span>
      {children}
    </span>
  );
}

function SshAdvice({ ip, need, uses, canInstall, gaps, npm, onCut }: Readonly<{ ip: string; need: SshNeed; uses: string[]; canInstall: boolean; gaps: string[]; npm: boolean; onCut: () => void }>) {
  const toAgent = () => openEditor({ kind: "machine", ip, tab: "agent" });
  const install = <button type="button" onClick={toAgent} className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-link hover:underline"><Cpu size={13} aria-hidden />{tx("Installer l'agent")}</button>;
  const agentPage = <button type="button" onClick={toAgent} className="whitespace-nowrap text-link hover:underline">{tx("Agent")}</button>;
  switch (need) {
    case "cut": return <Dim>-</Dim>;
    case "offer_agent": return install;
    case "no_agent": return <KeepSsh why={tx("Aucun agent ne s'installe sur ce système.")} />;
    case "silent": return <KeepSsh why={tx("L'agent n'envoie plus de relevé : le SSH prend le relais.")}>{agentPage}</KeepSsh>;
    case "partial": return <KeepSsh why={<AgentGaps gaps={gaps} npm={npm} />}>{agentPage}</KeepSsh>;
    case "uses": return <KeepSsh why={tx("L'agent ne lit pas : {0}", useText(uses))}>{canInstall && install}</KeepSsh>;
    default: return (
      <span className="flex flex-col items-start gap-0.5 text-xs">
        <Badge tone="info">{tx("SSH facultatif : l'agent suffit")}</Badge>
        <span className="text-muted">{tx("Le SSH relit en double ce que l'agent envoie déjà (Docker, ports) : « Couper le SSH » le désactive, rien n'est coupé tout seul.")}</span>
        <span className="flex gap-3">{agentPage}<button type="button" onClick={onCut} className="whitespace-nowrap text-link hover:underline">{tx("Couper le SSH")}</button></span>
      </span>
    );
  }
}

/** The key a machine signs in with: the app's (or its ESXi one), another key, none; refused when the read does not go through */
const KEY: Record<ReturnType<typeof keyOf>, [Tone, string]> = {
  app: ["ok", tx("clé de l'app")],
  esxi: ["ok", tx("clé ESXi")],
  other: ["info", tx("autre clé")],
  none: ["off", tx("aucune (accès manuel)")],
};

type Undo = { ip: string; name: string; before: MachineConf }[];

/** The switches of the rows, « Cut where the agent is enough » and the « Undo » band: off at once (one or several machines), on with the
 *  access already known, else the window on its SSH tab */
function useSshSwitch(st: MachinesSettings, reload: () => void) {
  const [busy, setBusy] = useState(""), [undo, setUndo] = useState<Undo>([]), [note, setNote] = useState<Note>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const put = async (ip: string, body: object) => {
    const ok = await act(() => send("PUT", `machines/settings/${ip}`, body), "", (n) => setNote(n && !n.ok ? n : null));
    if (ok) void send("POST", `machines/settings/${ip}/refresh`).then(pokeScan, () => undefined);
    return ok;
  };
  const run = async (key: string, jobs: (() => Promise<void>)[]) => {
    clearTimeout(timer.current);
    setUndo([]);
    setBusy(key);
    for (const job of jobs) await job();   // one after the other: each PUT rewrites the settings file
    setBusy("");
    reload();
  };
  const cut = async (rows: SshRow[]) => {
    const done: Undo = [];
    await run(rows.length === 1 ? rows[0].ip : "all", rows.map((r) => async () => {
      const m = st.machines[r.ip], body = m && sshSwitchBody(m, false, st.aliases, r.ip, !!st.process_hosts[r.ip]);
      if (body && (await put(r.ip, body))) done.push({ ip: r.ip, name: r.name, before: m });
    }));
    setUndo(done);
    timer.current = setTimeout(() => setUndo([]), UNDO_MS);
  };
  const flip = async (r: SshRow, on: boolean) => {
    if (!on) return cut([r]);
    const m = st.machines[r.ip], body = m && sshSwitchBody(m, true, st.aliases, r.ip, !!st.process_hosts[r.ip]);
    if (!body) { openEditor({ kind: "machine", ip: r.ip, tab: "ssh" }); return; }   // no access to take back: its window asks for one
    await run(r.ip, [async () => { await put(r.ip, body); }]);
  };
  const back = () => run("undo", undo.map((u) => async () => {
    await put(u.ip, { machine: u.before, process: u.before.os === "windows" ? null : !!st.process_hosts[u.ip], extra: [] });
  }));
  return { busy, undo, note, flip, cut, back };
}

export function SshConnections({ st, snap, reload }: Readonly<{ st: MachinesSettings; snap: Snapshot; reload: () => void }>) {
  const sw = useSshSwitch(st, reload);
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [key, setKey] = useState<SystemState["ssh"] | null>(null);
  const [advice, setAdvice] = useState<Record<string, Advice>>({});
  useEffect(() => {
    read<{ agents: AgentInfo[] }>("agents").then((r) => setAgents(r.agents)).catch(() => undefined);
    read<SystemState>("system").then((r) => setKey(r.ssh)).catch(() => undefined);
    read<{ advice: Record<string, Advice> }>("machines/advice").then((r) => setAdvice(r.advice)).catch(() => undefined);
  }, []);
  const withAgent = new Set(agents.filter((a) => a.state !== "révoqué").map((a) => a.ip));
  const working = new Set(agents.filter((a) => a.state === "actif").map((a) => a.ip));
  const list = snap.data.machine_list ?? [];
  const rows = sshRows(st.machines, st.aliases, list, snap.data.connectors ?? []);
  const count = (s: SshState) => rows.filter((r) => r.state === s).length;
  const refused = count("refused");
  const usesOf = (ip: string) => st.ssh_uses?.[ip] ?? [];
  const gapsOf = (ip: string) => agents.find((a) => a.ip === ip && a.state === "actif")?.gaps ?? [];
  const npmIps = new Set(Object.values(snap.data.dns?.npm_ips ?? {}));
  const npmOf = (ip: string) => npmIps.has(ip) || agents.some((a) => a.ip === ip && a.options?.npm !== undefined);
  const needOf = (r: SshRow) => sshNeed(r.state === "off", usesOf(r.ip), withAgent.has(r.ip), working.has(r.ip), advice[r.ip]?.agent_possible, gapsOf(r.ip).length > 0);
  const needs = rows.map(needOf);
  const keep = needs.filter((n) => n === "uses" || n === "no_agent" || n === "silent" || n === "partial").length;
  const spare = rows.filter((r) => needOf(r) === "optional");   // SSH on, the agent reads all of it: greyed, cut in one click
  const sshKey = (r: SshRow, k: string): string | number => {
    if (k === "name") return r.name.toLowerCase();
    if (k === "access") return r.access ?? "";
    if (k === "need") return needOf(r);
    return r.state;
  };
  const { sorted, ...sort } = useSort(rows, sshKey, "");   // the order of the page until a column is picked
  const greyed = (r: SshRow) => r.state === "off" || needOf(r) === "optional";   // cut, or doubling the agent
  const th = (k: string, label: string) => <SortTh k={k} sort={sort} className="px-3 py-2">{label}</SortTh>;
  return (
    <div className="flex flex-col gap-4">
      <PageHead icon={Terminal} title={tx("Connexions SSH")} tags={<span className="flex flex-wrap items-center gap-1.5 text-sm"><Badge tone="info" outline>{plural(rows.length, "connexion")}</Badge></span>}
        actions={<button type="button" onClick={() => openEditor({ kind: "ssh-new" })} className={`${primary} py-1`}><Plus size={14} aria-hidden />{tx("Connexion SSH")}</button>} />
      <div className="flex gap-2.5 overflow-x-auto pb-1">
        <StatTile n={count("ok")} label={tx("Lues")} tone="ok" />
        <StatTile n={refused} label={tx("Refusées")} tone={refused ? "bad" : undefined} />
        <StatTile n={count("unread")} label={tx("Pas encore lues")} />
        <StatTile n={count("off")} label={tx("Coupées à la main")} />
        <StatTile n={keep} label={tx("SSH à garder")} tone={keep ? "warn" : undefined} />
        <StatTile n={spare.length} label={tx("SSH facultatif")} />
      </div>
      {key && <AppKeyBand ssh={key} />}
      <FoldPanel id="ssh-list" icon={Terminal} title={tx("Connexions SSH")} count={rows.length} pinned>
        <InfoNote>{tx("L'agent MyServices fait les mêmes relevés de santé et d'inventaire, sans clé SSH sur la machine. Gardez le SSH pour ce qu'il ne lit pas : sauvegardes, Proxmox ou ESXi, NPM, AdGuard. « SSH à garder » signale aussi un système sans agent possible et un agent qui n'envoie plus de relevé. Une ligne grisée « SSH facultatif » relit en double ce que l'agent envoie déjà : coupez-la d'un clic, ou toutes avec le bouton ci-dessous. Rien n'est coupé tout seul.")}</InfoNote>
        {spare.length > 0 && (
          <button type="button" className={`${quiet} mt-3 py-1`} disabled={!!sw.busy} onClick={() => void sw.cut(spare)}
            title={tx("Seulement les machines dont l'agent lit tout : jamais celles où le SSH reste nécessaire (ESXi, NAS, sauvegardes, Proxmox, NPM, AdGuard, agent muet)")}>
            <PlugZap size={14} aria-hidden />{byCount(spare.length, tx("Couper le SSH de la machine où l'agent suffit"), tx("Couper le SSH des {0} machines où l'agent suffit", spare.length))}
          </button>
        )}
        {rows.length === 0 && <p className="mt-2 text-sm text-dim">{tx("Aucune machine lue par SSH pour l'instant : l'accès s'active dans la fenêtre de réglages d'une machine, onglet SSH.")}</p>}
        {rows.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead><tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wider text-dim">
                {th("name", tx("Machine"))}{th("access", tx("Connexion"))}<th className="px-3 py-2">{tx("Clé")}</th>{th("state", tx("État"))}{th("need", tx("Besoin du SSH"))}<th className="px-3 py-2">SSH</th><th className="px-3 py-2" />
              </tr></thead>
              <tbody>
                {sorted.map((r) => {
                  const [tone, label] = STATE[r.state];
                  const seen = list.find((x) => x.ip === r.ip);
                  const [keyTone, keyLabel] = KEY[keyOf(key, seen?.ssh?.identity, seen?.ssh?.key_fp)];
                  return (
                    <tr key={r.ip} className={`border-t border-line/60 align-middle even:bg-bg/50 hover:bg-bg2/40 ${greyed(r) ? DIMMED : ""}`}>
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-2"><MachineIcon m={{ ...seen, name: r.name, os: st.machines[r.ip]?.os }} reserve /><b className="truncate">{r.name}</b><Dim>{r.ip}</Dim></span>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{r.access || <Dim>-</Dim>}</td>
                      <td className="px-3 py-2">{r.state === "off" || !seen?.ssh ? <Dim>-</Dim> : <Badge tone={keyTone} title={seen.ssh.key_fp ?? undefined}>{keyLabel}</Badge>}</td>
                      <td className="px-3 py-2"><Badge tone={tone} title={r.message || undefined}>{label}</Badge></td>
                      <td className="px-3 py-2"><SshAdvice onCut={() => void sw.cut([r])} ip={r.ip} need={needOf(r)} uses={usesOf(r.ip)} gaps={gapsOf(r.ip)} npm={npmOf(r.ip)} canInstall={!withAgent.has(r.ip) && advice[r.ip]?.agent_possible !== false} /></td>
                      <td className="px-3 py-2"><Switch on={r.state !== "off"} disabled={!!sw.busy} onChange={(on) => void sw.flip(r, on)} label={tx("Lecture par SSH de {0}", r.name)} /></td>
                      <td className="px-3 py-2 text-right"><button type="button" className={`${quiet} whitespace-nowrap py-1 text-xs`} onClick={() => openEditor({ kind: "machine", ip: r.ip, tab: "ssh" })}>{tx("Réglages SSH")}</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {sw.undo.length > 0 && (
          <div role="status" className="mt-3 flex w-fit flex-wrap items-center gap-3 rounded-lg border border-warn/50 bg-warn/10 px-3 py-2 text-sm">
            {tx("SSH coupé pour {0}.", sw.undo.map((u) => u.name).join(", "))}
            <button type="button" className="font-semibold text-link hover:underline" onClick={() => void sw.back()}>{tx("Annuler")}</button>
          </div>
        )}
        <NoteLine note={sw.note} />
      </FoldPanel>
    </div>
  );
}
