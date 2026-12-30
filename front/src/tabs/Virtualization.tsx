// Virtualisation : chaque hôte Proxmox VE (pvesh par SSH, ou connecteur), VMware ESXi (vim-cmd par SSH), vCenter, Unraid ou Proxmox Datacenter Manager
// (API), KVM / libvirt, Incus / LXD ou VirtualBox (SSH) et Hyper-V (agent Windows) avec ses VM,
// reliés à leur fiche Machine (couche de rapprochement), à leur sauvegarde vzdump suivie et à leurs conteneurs Docker (SSH, Dockhand).
// Plus bas : Proxmox Backup Server, s'il est relié. Dockhand (Docker seulement) reste dans Santé. Lecture seule.
import { Box, Container, Cpu, Fan, HardDrive, Monitor, Server, Thermometer } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useSort } from "../lib/filter";
import type { Snapshot } from "../api";
import { appIcon } from "../lib/appIcons";
import { bytes, dur } from "../lib/format";
import { plural, tx } from "../lib/i18n";
import type { BackupSet, Machine, VirtualizationConnector } from "../types";
import { Badge, Card, Dim, Empty, GradientFill, SortTh } from "../components/ui";
import { ListCard, useListFilters } from "../components/ListFilters";
import { useFilter, type Facet } from "../lib/filter";
import { linkBtn } from "../lib/forms";
import { PbsCard } from "../components/InfraCards";
import { HistoryTile, useVirtHistory } from "../components/HistoryTile";
import { PeriodSwitch, usePeriod } from "../components/PeriodSwitch";
import { FoldPanel } from "../components/FoldPanel";
import { HeadTags } from "../components/HeadTags";
import { PageHead } from "../components/PageHead";
import { virtFigures } from "../lib/virtFigures";
import { levelTone, shareTone } from "../lib/figureTones";
import type { TilePoint } from "../lib/tileHistory";

const HYPERVISORS = new Set(["proxmox", "pulse", "esxi", "vcenter", "pdm", "unraid", "libvirt", "incus", "lxd", "virtualbox", "hyperv"]);
type Guest = NonNullable<VirtualizationConnector["guests"]>[number];
const LEVEL_TONE: Record<string, "ok" | "warn" | "bad" | "off"> = { ok: "ok", warn: "warn", crit: "bad", down: "bad" };

/** Gauge with its value, « 40 / 64 Go » under it when the totals are known; it fills the width its grid cell gives, so gauges line up */
function Gauge({ label, pct, used, total, icon, big = false }: Readonly<{ label: string; pct?: number | null; used?: number | null; total?: number | null; icon?: React.ReactNode; big?: boolean }>) {
  if (pct == null) return null;
  return (
    <div className={`min-w-0 ${big ? "text-sm" : "text-xs"}`}>
      <div className="flex items-center justify-between gap-2 text-muted"><span className="flex min-w-0 items-center gap-1 truncate">{icon}{label}</span><b className="tabular-nums text-txt">{Math.round(pct)} %</b></div>
      {big ? <span className="my-1 block h-3.5 w-full overflow-hidden rounded-full border border-line bg-bg2"><GradientFill pct={pct} /></span> : <span className="my-0.5 block h-2.5 w-28 overflow-hidden rounded-full border border-line bg-bg2"><GradientFill pct={pct} /></span>}
      {total ? <div className={`truncate text-dim ${big ? "text-xs" : "text-[11px]"}`}>{bytes(used)} / {bytes(total)}</div> : null}
    </div>
  );
}

/** A guest's CPU or memory: a gauge while it runs, else what it is given (« 6 CPU », « 16 Go ») */
function GuestLoad({ on, pct, label, used, total, idle }: Readonly<{ on: boolean; pct?: number | null; label: string; used?: number | null; total?: number | null; idle?: string }>) {
  if (on && pct != null) return <Gauge label={label} pct={pct} used={used} total={total} />;
  return <Dim>{idle ?? "-"}</Dim>;
}

/** One figure of the node strip: small label, value */
function Stat({ icon, label, children, tone }: Readonly<{ icon?: React.ReactNode; label: string; children: React.ReactNode; tone?: string }>) {
  return <span className={`inline-flex items-baseline gap-1.5 whitespace-nowrap ${tone ?? ""}`}>{icon}<span className="text-xs text-dim">{label}</span><b className="tabular-nums">{children}</b></span>;
}

/** Strip under a node: load, kernel, CPU model, temperature, fans and what its guests take; only what the host gave */
function NodeStats({ n, list }: Readonly<{ n: NonNullable<VirtualizationConnector["nodes"]>[number]; list: Guest[] }>) {
  const live = list.filter((g) => !g.template), run = live.filter((g) => g.status === "running");
  const vcpu = run.reduce((t, g) => t + (g.cpus ?? 0), 0), ram = run.reduce((t, g) => t + (g.maxmem ?? 0), 0);
  const cpu = [n.model, n.sockets && n.cores ? tx("{0}, {1}", plural(n.sockets, "socket"), plural(n.cores, "cœur")) : ""].filter(Boolean).join(" · ");
  const hot = n.temp_c != null && n.temp_c >= 85 ? "text-bad" : n.temp_c != null && n.temp_c >= 75 ? "text-warn" : "";
  const items = [
    n.load && <Stat key="load" label={tx("Charge")}>{n.load.map((x) => x.toFixed(2)).join(" · ")}</Stat>,
    n.kernel && <Stat key="kernel" label={tx("Noyau")}>{n.kernel}</Stat>,
    cpu && <Stat key="cpu" icon={<Cpu size={12} className="text-dim" aria-hidden />} label={tx("Processeur")}>{cpu}</Stat>,
    n.temp_c != null && <Stat key="temp" icon={<Thermometer size={12} className="text-dim" aria-hidden />} label={tx("Température")} tone={hot}>{n.temp_c} °C</Stat>,
    !!n.fans_rpm?.length && <Stat key="fans" icon={<Fan size={12} className="text-dim" aria-hidden />} label={tx("Ventilateurs")}>{n.fans_rpm.join(" · ")} {tx("tr/min")}</Stat>,
    live.length > 0 && <Stat key="guests" label={tx("Invités")}>{run.length} / {live.length} {tx("en marche")}{vcpu > 0 && ` · ${vcpu}${n.cpus ? ` / ${n.cpus}` : ""} vCPU`}{ram > 0 && ` · ${bytes(ram)}${n.maxmem ? ` / ${bytes(n.maxmem)}` : ""} RAM`}</Stat>,
  ].filter(Boolean);
  return items.length ? <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line/60 px-3 py-2 text-sm">{items}</div> : null;
}

/** Last vzdump of the guest among the followed sets (Sauvegardes) of this Proxmox host: the freshest one wins */
function backupOf(g: Guest, sets: BackupSet[], hostIds: Set<string>) {
  const key = `${g.type}/${g.vmid}`;
  const mine = sets.filter((s) => !s.archived && hostIds.has(s.origin) && s.locations[0]?.vzdump === key);
  return mine.toSorted((a, b) => (a.locations[0].age ?? 1e9) - (b.locations[0].age ?? 1e9))[0];
}

const guestKey = (g: Guest, k: string): string | number => {
  if (k === "status") return g.status === "running" ? 0 : 1;
  if (k === "name") return String(g.name || g.vmid).toLowerCase();
  const v = { cpu: g.cpu_pct, mem: g.mem_pct, disk: g.maxdisk, uptime: g.status === "running" ? g.uptime : 0 }[k];
  return v ?? -1;
};

/** The guests of one node: state, name, load, disk and uptime sort; the order of the connector until a column is picked */
function GuestsTable({ list, renderRow }: Readonly<{ list: Guest[]; renderRow: (g: Guest) => ReactNode }>) {
  const { sorted, ...sort } = useSort(list, guestKey, "");
  const th = (k: string, label: string) => <SortTh k={k} sort={sort} className="px-3 py-2">{label}</SortTh>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead><tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wider text-dim">
          {th("status", tx("État"))}{th("name", tx("Invité"))}<th className="px-3 py-2">{tx("Machine")}</th>{th("cpu", tx("CPU"))}
          {th("mem", tx("Mémoire"))}{th("disk", tx("Disque"))}{th("uptime", tx("En marche"))}<th className="px-3 py-2">{tx("Sauvegarde")}</th><th className="px-3 py-2">Docker</th>
        </tr></thead>
        <tbody className="divide-y divide-line/60">{sorted.map(renderRow)}</tbody>
      </table>
    </div>
  );
}

function GuestRow({ g, m, set, backups, docker, dockhand, onMachine }: Readonly<{ g: Guest; m?: Machine; set?: BackupSet; backups: boolean; docker?: number; dockhand?: { containers?: number; updates: number }; onMachine: (ip: string) => void }>) {
  const on = g.status === "running", age = set?.locations[0].age;
  return (
    <tr className={`hover:bg-bg2/50 ${on ? "" : "bg-bg/40 text-muted opacity-50 grayscale"}`}>
      <td className="px-3 py-2 align-top"><Badge tone={on ? "ok" : "off"}>{on ? tx("en marche") : tx("arrêtée")}</Badge></td>
      <td className="px-3 py-2 align-top">
        <span className="flex items-baseline gap-2"><b className="text-txt">{g.name || g.vmid}</b><Dim>{g.type === "lxc" ? "LXC" : "VM"} {g.vmid}</Dim></span>
        {(g.os || g.ip) && <span className="block text-xs text-dim">{[g.os, g.ip].filter(Boolean).join(" · ")}</span>}
        {!!g.tags?.length && <span className="mt-0.5 flex flex-wrap gap-1">{g.tags.filter((t) => !t.startsWith("_")).map((t) => <Badge key={t} tone="off">{t}</Badge>)}</span>}
      </td>
      <td className="px-3 py-2 align-top">
        {m ? <button type="button" onClick={() => onMachine(m.ip)} className="text-left hover:text-link" title={tx("Voir ses services")}>
          <span className="inline-flex items-center gap-1.5"><Monitor size={13} aria-hidden /><b>{m.name}</b></span><span className="block text-xs text-dim">{m.ip}</span></button>
          : <Dim>{tx("pas suivie")}</Dim>}
      </td>
      <td className="w-36 px-3 py-2 align-top"><GuestLoad on={on} pct={g.cpu_pct} label={g.cpus ? tx("{0} CPU", g.cpus) : tx("CPU")} idle={g.cpus ? tx("{0} CPU", g.cpus) : undefined} /></td>
      <td className="w-40 px-3 py-2 align-top"><GuestLoad on={on} pct={g.mem_pct} label={tx("RAM")} used={g.mem} total={g.maxmem} idle={g.maxmem ? bytes(g.maxmem) : undefined} /></td>
      <td className="px-3 py-2 align-top tabular-nums">{g.maxdisk ? bytes(g.maxdisk) : "-"}</td>
      <td className="px-3 py-2 align-top tabular-nums">{on && g.uptime ? dur(g.uptime) : <Dim>-</Dim>}</td>
      <td className="px-3 py-2 align-top">
        {!backups ? <Dim>-</Dim> : set ? <a href="#backups" title={set.label}><Badge tone={LEVEL_TONE[set.level] ?? "off"}>{age == null ? tx("aucune") : age < 1 ? tx("{0} h", Math.max(1, Math.round(age * 24))) : tx("{0} j", Math.round(age))}</Badge></a>
          : <a href="#settings/backups" className="text-xs text-dim hover:text-link" title={tx("Suivre ses sauvegardes vzdump dans Sauvegardes › Ajouter des sauvegardes")}>{tx("non suivie")}</a>}
      </td>
      <td className="px-3 py-2 align-top text-xs">
        {docker ? <span className="inline-flex items-center gap-1"><Container size={12} aria-hidden />{docker}</span> : null}
        {dockhand && <span className="mt-0.5 block text-dim">Dockhand{dockhand.containers != null && ` · ${dockhand.containers}`}{dockhand.updates > 0 && <span className="text-warn"> · {plural(dockhand.updates, "mise à jour", "mises à jour")}</span>}</span>}
        {!docker && !dockhand && <Dim>-</Dim>}
      </td>
    </tr>
  );
}

const GUEST_FACETS: Facet<Guest>[] = [
  { key: "type", label: tx("Type"), get: (g) => (g.type === "lxc" ? "LXC" : "VM") },
  { key: "os", label: tx("Système"), get: (g) => g.os ?? "" },
  { key: "tag", label: tx("Étiquettes"), get: (g) => (g.tags ?? []).filter((t) => !t.startsWith("_")) },
];
const guestText = (g: Guest) => [g.name, g.vmid, g.ip, g.os, g.hostname, ...(g.tags ?? [])].filter(Boolean).join(" ");

/** The guests of one node with their search and filters; the stopped ones can be hidden, on every node at once */
function GuestList({ all, hideStopped, onToggle, renderRow }: Readonly<{ all: Guest[]; hideStopped: boolean; onToggle: () => void; renderRow: (g: Guest) => ReactNode }>) {
  const stopped = all.filter((g) => g.status !== "running").length;
  const f = useFilter(hideStopped ? all.filter((g) => g.status === "running") : all, GUEST_FACETS, guestText);
  const { tools, panel } = useListFilters(f, { placeholder: tx("Nom, numéro, IP, système…"), menus: ["os", "tag"], optionsLabel: tx("Afficher aussi"),
    options: stopped > 0 ? [{ id: "stopped", label: tx("Arrêtées"), on: !hideStopped, count: stopped, toggle: onToggle }] : [],
    extra: hideStopped && stopped > 0 && <button type="button" onClick={onToggle} className={linkBtn} title={tx("Les machines virtuelles arrêtées sont masquées")}>{tx("{0} : tout afficher", plural(stopped, "masquée"))}</button> });
  return (
    <ListCard title={tx("Machines virtuelles")} n={f.shown.length} tools={tools} panel={panel}>
      {f.shown.length ? <GuestsTable list={f.shown} renderRow={renderRow} /> : <p className="px-4 py-6 text-sm text-muted">{tx("Aucune machine pour ce filtre.")}</p>}
    </ListCard>
  );
}

/** A framed category of a host: a title strip (icon, name), then its content */
function Category({ icon: Icon, title, children }: Readonly<{ icon: typeof Server; title: string; children: React.ReactNode }>) {
  return (
    <section className="overflow-hidden rounded-xl border border-line border-l-2 border-l-link">
      <h3 className="flex items-center gap-2 border-b border-line/60 bg-bg px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-dim">
        <Icon size={13} className="text-link" aria-hidden />{title}
      </h3>
      {children}
    </section>
  );
}

function Host({ c, snap, onMachine, hideStopped, onToggle }: Readonly<{ c: VirtualizationConnector; snap: Snapshot; onMachine: (ip: string) => void; hideStopped: boolean; onToggle: () => void }>) {
  const guests = (c.guests ?? []).filter((g) => !g.template).sort((a, b) => Number(b.status === "running") - Number(a.status === "running") || String(a.vmid).localeCompare(String(b.vmid), undefined, { numeric: true }));
  const machines = snap.data.machine_list;
  const sets = snap.backups?.sets ?? [];
  const hostIds = new Set((snap.backups?.hosts ?? []).filter((h) => h.ip === c.ip).map((h) => h.id));
  const envs = (snap.data.containers ?? []).flatMap((x) => x.environments ?? []);
  const machineOf = (g: Guest) => machines.find((m) => m.links?.guest?.vmid === g.vmid && m.links.guest.node === g.node && m.links.guest.instance === c.name);
  const logo = appIcon([c.connector, c.label]);
  const vmware = !["proxmox", "pdm", "pulse"].includes(c.connector);   // vzdump backups and « node » wording are Proxmox's only (Pulse reads Proxmox)
  // One section per node with its own guests and storage; a host without nodes (or guests on an unknown node) gets a section of its own
  const nodes = c.nodes ?? [];
  const storageOf = (node?: string) => (c.storage ?? []).filter((st) => (node ? st.node === node : !nodes.some((n) => n.name === st.node)));
  const orphan = !nodes.length || guests.some((g) => !nodes.some((n) => n.name === g.node)) || storageOf().length > 0;   // guests or storage on no known node (ESXi datastores)
  const perNode = nodes.map((n) => ({ node: n as typeof nodes[number] | undefined, list: guests.filter((g) => g.node === n.name) }));
  const loose = orphan ? [{ node: undefined, list: guests.filter((g) => !nodes.some((n) => n.name === g.node)) }] : [];
  const byNode = vmware ? [...loose, ...perNode] : [...perNode, ...loose];   // vCenter/ESXi: the datastores (« System » frame) come first, as the Proxmox node frame does
  return (
    <Card className={c.ok ? "" : "border-bad/40"}>
      <h2 className="-mx-4 -mt-4 flex flex-wrap items-center gap-2 rounded-t-2xl border-b border-line/60 bg-bg px-4 py-3 font-bold">{logo ? <img src={logo} alt="" className="size-5" /> : <Server size={16} aria-hidden />}{c.name}
        <Badge tone={c.ok ? "ok" : "bad"}>{c.ok ? tx("en ligne") : tx("illisible")}</Badge>
        {c.version && <span className="font-mono text-xs text-dim">{c.label} {c.version}</span>}
        {c.stale && <Badge tone="warn">{tx("relevé périmé")}</Badge>}
        {c.totals && <span className="ml-auto text-sm font-normal text-muted">{c.totals.vm} {tx("VM")}{c.totals.lxc > 0 || c.connector === "proxmox" || c.connector === "pulse" ? <> · {c.totals.lxc} {tx("LXC")}</> : null} · <b className="text-ok">{c.totals.running} {tx("en marche")}</b>{c.totals.stopped > 0 && <> · {c.totals.stopped} {tx("arrêtés")}</>}</span>}</h2>
      {!c.ok && !c.stale ? <p className="mt-3 rounded-lg bg-bad/10 px-3 py-2 text-sm text-bad">{c.message}</p> : (
        <>
          {!!c.problems?.length && <ul className="mt-3 flex flex-col gap-0.5 rounded-lg bg-warn/10 px-3 py-2 text-sm text-warn">{c.problems.map((p) => <li key={p}>⚑ {p}</li>)}</ul>}
          {byNode.map(({ node: n, list }) => (
            <div key={n?.name ?? "-"} className="mt-3 flex flex-col gap-3">
              {(n || storageOf().length > 0) && (
                <Category icon={Cpu} title={tx("Système")}>
              {n && (
                <div className="grid items-center gap-x-6 gap-y-2 bg-bg2/50 px-3 py-2.5 md:grid-cols-[minmax(0,1fr)_minmax(15rem,1.3fr)_minmax(15rem,1.3fr)]">
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <Server size={14} className="text-dim" aria-hidden /><b>{vmware ? tx("Hôte") : tx("Nœud")} {n.name}</b>
                    {c.connector === "vcenter" && <Badge tone={n.online ? "ok" : "bad"}>{n.online ? tx("connecté") : tx("injoignable")}</Badge>}
                    <span className="text-xs text-dim">{[n.model, n.cpus ? tx("{0} CPU", n.cpus) : "", n.uptime ? tx("en marche depuis {0}", dur(n.uptime)) : ""].filter(Boolean).join(" · ")}</span>
                    <Badge tone="off">{plural(list.length, "invité")}</Badge>
                  </span>
                  <Gauge big label={tx("CPU")} pct={n.cpu_pct} />
                  <Gauge big label={tx("RAM")} pct={n.mem_pct} used={n.mem} total={n.maxmem} />
                </div>
              )}
              {n && <NodeStats n={n} list={list} />}
              {(n || storageOf().length > 0) && (
                <div className="grid gap-x-6 gap-y-2 border-t border-line/60 px-3 py-2.5 sm:grid-cols-2 lg:grid-cols-4 [&:first-child]:border-t-0 [&:empty]:hidden">
                  {n && <Gauge big label={tx("Attente disque")} pct={n.iowait_pct} />}
                  {n?.root_total ? <Gauge big label={tx("Disque système")} pct={100 * (n.root_used ?? 0) / n.root_total} used={n.root_used} total={n.root_total} icon={<HardDrive size={12} className="shrink-0 text-dim" aria-hidden />} /> : null}
                  {n?.swap_total ? <Gauge big label="Swap" pct={100 * (n.swap_used ?? 0) / n.swap_total} used={n.swap_used} total={n.swap_total} /> : null}
                  {storageOf(n?.name).map((st) => <Gauge big key={`${st.node}/${st.name}`} label={st.name} pct={st.used_pct} used={st.used} total={st.total} icon={<HardDrive size={12} className="shrink-0 text-dim" aria-hidden />} />)}
                </div>
              )}
                </Category>
              )}
              {list.length > 0 && (
                <GuestList all={list} hideStopped={hideStopped} onToggle={onToggle} renderRow={(g) => {
                  const m = machineOf(g);
                  const dh = m?.links?.sources.find((x) => x.source === "dockhand" || x.source === "dozzle");
                  const env = dh && envs.find((e) => e.name === dh.environment);
                  return <GuestRow key={`${g.node}/${g.vmid}`} g={g} m={m} set={vmware ? undefined : backupOf(g, sets, hostIds)} backups={!vmware} onMachine={onMachine}
                    docker={m?.info?.docker || undefined} dockhand={dh ? { containers: dh.containers, updates: env?.updates.length ?? 0 } : undefined} />;
                }} />
              )}
            </div>
          ))}
        </>
      )}
    </Card>
  );
}

const HIDE_KEY = "myservices.virtualization.hideStopped";

export function Virtualization({ snap, onMachine }: Readonly<{ snap: Snapshot; onMachine: (ip: string) => void }>) {
  const [hideStopped, setHideStopped] = useState(() => { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } });
  const toggleHide = () => { setHideStopped(!hideStopped); try { localStorage.setItem(HIDE_KEY, hideStopped ? "0" : "1"); } catch { /* private window: fine */ } };
  const virt = snap.data.virtualization ?? [];
  const pve = virt.filter((c) => HYPERVISORS.has(c.connector) && !c.standby), pbs = virt.filter((c) => c.connector === "proxmox-backup");
  const [hours, setHours] = usePeriod(), hist = useVirtHistory(hours, snap.data.generated), now = Math.floor(Date.now() / 1000);
  const fig = virtFigures(pve, snap.backups?.sets), common = { hours, now } as const;
  const ratio = (p: TilePoint) => `${p[1]}/${p[2]}`, missing = (p: TilePoint) => p[2] - p[1], level = (p: TilePoint) => `${p[1]} %`, hot = levelTone;
  const tools = [...new Map(pve.map((c) => [c.connector, c.label || c.connector])).entries()].map(([id, label]) => {
    const of = pve.filter((c) => c.connector === id);
    return { id, label, hosts: of.reduce((n, c) => n + (c.nodes ?? []).length, 0), guests: of.reduce((n, c) => n + (c.guests ?? []).filter((g) => !g.template).length, 0), down: of.filter((c) => !c.ok).length };
  });
  if (!pve.length && !pbs.length) return <Empty>{tx("Aucun hyperviseur trouvé : Proxmox VE, VMware ESXi, vCenter, Unraid et Proxmox Datacenter Manager se lisent par leur connecteur ; KVM / libvirt, Incus / LXD et Hyper-V par l'agent.")}</Empty>;
  const nHosts = tools.reduce((n, t) => n + t.hosts, 0);
  return (
    <div className="flex flex-col gap-4 py-1">
      <PageHead icon={Server} title={tx("Virtualisation")}
        tags={<HeadTags counts={[plural(nHosts, "hôte"), plural(fig.guests, "machine")]} sources={tools.map((t) => t.label)} at={snap.data.generated} />}
        actions={pve.length > 0 && <PeriodSwitch value={hours} onChange={setHours} />} />
      {pve.length > 0 && (
        <>
          <div className="flex flex-wrap gap-2.5 pb-1">
            <HistoryTile n={`${fig.hostsUp}/${fig.hosts}`} label={tx("Hôtes en ligne")} tone={shareTone(fig.hostsUp, fig.hosts, "bad")} kind="strip" points={hist?.hosts ?? null} {...common} figure={missing} fmt={(p) => plural(missing(p), "hôte hors ligne", "hôtes hors ligne")} goodHigh />
            <HistoryTile n={`${fig.running}/${fig.guests}`} label={tx("Machines en marche")} fact={tx("{0} machines suivies, modèles exclus", fig.guests)} dips={false} kind="curve" points={hist?.guests ?? null} {...common} figure={(p) => p[1]} fmt={ratio} goodHigh />
            <HistoryTile n={fig.cpu == null ? "-" : `${fig.cpu} %`} label={tx("Processeur moyen")} tone={hot(fig.cpu, 80)} fact={tx("des hôtes en ligne")} scale={100} kind="curve" points={hist?.cpu ?? null} {...common} figure={(p) => p[1]} fmt={level} goodHigh={false} />
            <HistoryTile n={fig.mem == null ? "-" : `${fig.mem} %`} label={tx("Mémoire moyenne")} tone={hot(fig.mem, 80)} fact={tx("des hôtes en ligne")} scale={100} kind="curve" points={hist?.mem ?? null} {...common} figure={(p) => p[1]} fmt={level} goodHigh={false} />
            <HistoryTile n={fig.storage == null ? "-" : `${fig.storage} %`} label={tx("Stockage le plus plein")} tone={hot(fig.storage, 80)} fact={fig.storageName} scale={100} kind="curve" points={hist?.storage ?? null} {...common} figure={(p) => p[1]} fmt={level} goodHigh={false} />
            {fig.backups > 0 && <HistoryTile n={`${fig.backupsOk}/${fig.backups}`} label={tx("Sauvegardes à jour")} tone={fig.backupsOk < fig.backups ? "warn" : "ok"} fact={tx("vzdump suivis dans Sauvegardes")} kind="strip" points={hist?.backups ?? null} {...common} figure={missing} fmt={(p) => tx("{0} en retard ou en échec", missing(p))} goodHigh />}
          </div>
          <div className="flex flex-wrap gap-2">
            {tools.map((t) => (
              <span key={t.id} className={`rounded-full border px-3 py-0.5 text-xs ${t.down ? "border-bad/40 text-bad" : "border-line text-muted"}`}>
                <b className="text-txt">{t.label}</b> {tx("{0} · {1}", plural(t.hosts, "hôte"), plural(t.guests, "machine"))}{t.down ? ` · ${tx("illisible")}` : ""}
              </span>
            ))}
          </div>
        </>
      )}
      {pve.map((c) => <Host key={`${c.via ?? "api"}/${c.name}`} c={c} snap={snap} onMachine={onMachine} hideStopped={hideStopped} onToggle={toggleHide} />)}
      {pbs.length > 0 && (
        <FoldPanel id="virt-pbs" icon={Box} title={tx("Proxmox Backup Server")} count={pbs.length} pinned>
          <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
            {pbs.map((c) => <PbsCard key={`${c.connector}/${c.name}`} c={c} />)}
          </div>
        </FoldPanel>
      )}
    </div>
  );
}
