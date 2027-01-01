// The logs LogviewR reads on a machine (its biggest files, size and date only), in the Logs tab of the machine it runs on. LogviewR reads only
// logs since 2026-12-07 (Fail2ban is BanviewR's); the log issues it will check come here too.
import { ScrollText } from "lucide-react";
import { useFilter, useSort, type Facet } from "../lib/filter";
import { dateTime, int } from "../lib/format";
import { plural, tx } from "../lib/i18n";
import { silentAgents } from "../lib/logWatch";
import type { Host, LogErrors, LogMachine, LogWatch, Machine, SecurityConnector } from "../types";
import { DetailSection } from "./DetailSection";
import { InfoNote } from "./InfoNote";
import { useListFilters } from "./ListFilters";
import { Badge, Count, Dim, TableCard } from "./ui";

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** The address of the machine a connector URL leads to: the IP it names, or the one NPM sends its domain to */
export function urlMachine(url: string | null | undefined, hosts: Host[]): string | undefined {
  let host = "";
  try { host = url ? new URL(url).hostname : ""; } catch { return undefined; }
  if (IPV4.test(host)) return host;
  return hosts.find((r) => r.domains.includes(host))?.ip ?? undefined;
}

/** The LogviewR connectors that run on this machine */
export const logviewrOn = (ip: string, sources: readonly SecurityConnector[] | undefined, hosts: Host[]): SecurityConnector[] =>
  (sources ?? []).filter((c) => c.connector === "logviewr" && urlMachine(c.url, hosts) === ip);

const LOG_COLS = "grid items-center gap-x-6 md:grid-cols-[6rem_minmax(0,1fr)_7rem_10rem]";
const BIG_LOG = 1024 ** 3;   // a log file over 1 GB is flagged (rotation missing?)
const sizeText = (n: number) => n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} ${tx("Go")}` : `${Math.max(1, Math.round(n / 1048576))} ${tx("Mo")}`;

/** The biggest log files LogviewR reads, largest first (size and date only) */
export function BigLogs({ files }: Readonly<{ files: NonNullable<SecurityConnector["big_logs"]> }>) {
  return (
    <div>
      <h3 className="mb-1 flex items-center gap-2 text-sm font-bold">{tx("Gros journaux")} <Count n={files.length} tone="off" /></h3>
      <div className={`${LOG_COLS} border-b border-line px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-dim max-md:hidden`} aria-hidden>
        <span>{tx("Source")}</span><span>{tx("Fichier")}</span><span className="text-right">{tx("Taille")}</span><span className="text-right">{tx("Modifié")}</span>
      </div>
      <ul className="flex flex-col divide-y divide-line/50 text-sm [&>li:nth-child(even)]:bg-bg/50">
        {files.map((f) => (
          <li key={`${f.plugin}/${f.path}`} className={`${LOG_COLS} gap-y-1 px-2 py-1.5`}>
            <span><Badge outline tone="off">{f.plugin}</Badge></span>
            <code className="truncate font-mono text-xs" title={f.path}>{f.path}</code>
            <span className={`text-right text-xs tabular-nums ${f.size >= BIG_LOG ? "text-warn" : "text-muted"}`}>{sizeText(f.size)}</span>
            <span className="text-xs text-dim md:text-right">{f.modified ? dateTime(Date.parse(f.modified)) : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const machineKey = (m: LogMachine, k: string): string | number => {
  if (k === "seen") return m.last_seen ?? 0;
  return k === "agent" ? m.agent ?? "" : m.name.toLowerCase();
};

function LastLogs({ m, mute }: Readonly<{ m: LogMachine; mute: boolean }>) {
  if (m.status === "local") return <Dim>{tx("lue sur place")}</Dim>;
  return <span className="flex flex-wrap items-center gap-2"><span className="tabular-nums">{m.last_seen ? dateTime(m.last_seen * 1000) : "-"}</span>{mute && <Badge tone="warn">{tx("agent muet")}</Badge>}</span>;
}

/** The machines whose logs LogviewR reads: last logs received, version of its agent, services with recent logs */
function LogMachines({ c, machines }: Readonly<{ c: SecurityConnector; machines: readonly Machine[] }>) {
  const rows = c.log_watch?.machines ?? [], mute = new Set(silentAgents(c, machines).map((m) => m.id));
  const sort = useSort(rows, machineKey, "name");
  return (
    <TableCard zebra vivid title={tx("Machines lues par LogviewR")} tone={mute.size ? "warn" : "info"} sort={sort}
      cols={[{ label: tx("Machine"), className: "w-[22%]", k: "name" }, { label: tx("Derniers journaux"), className: "w-[28%]", k: "seen" }, { label: tx("Agent"), className: "w-28", k: "agent" }, { label: tx("Services") }]}
      rows={sort.sorted.map((m) => [<b key="n" className="block truncate font-semibold" title={m.name}>{m.name}</b>, <LastLogs key="l" m={m} mute={mute.has(m.id)} />,
        <span key="a" className="tabular-nums">{m.agent ?? "-"}</span>, <Dim key="s">{m.services.join(", ") || "-"}</Dim>])} />
  );
}

const errorKey = (r: LogErrors, k: string): string | number => (k === "machine" || k === "path" ? r[k].toLowerCase() : r[k as "errors" | "warnings" | "s4xx" | "s5xx"]);
const ERROR_FACETS: Facet<LogErrors>[] = [{ key: "machine", label: tx("Machine"), get: (r) => r.machine }, { key: "plugin", label: tx("Source"), get: (r) => r.plugin }];
const errorText = (r: LogErrors) => `${r.machine} ${r.plugin} ${r.path}`;
const figure = (n: number, tone: string) => <span className={`tabular-nums ${n ? tone : "text-dim"}`}>{int(n)}</span>;

/** Errors per file, over its last lines and not over a period: figures to read, never a rise to warn about */
function LogErrorsTable({ errors }: Readonly<{ errors: NonNullable<LogWatch["errors"]> }>) {
  const f = useFilter(errors.files, ERROR_FACETS, errorText), filters = useListFilters(f, { placeholder: tx("Chercher un fichier") });
  const sort = useSort(f.shown, errorKey, "errors", false);
  if (!errors.enabled) return <InfoNote>{tx("Le résumé des erreurs est désactivé dans LogviewR.")}</InfoNote>;
  return (
    <TableCard zebra vivid title={tx("Erreurs, {0} dernières lignes de chaque fichier", int(errors.lines ?? 0))} tone="info" sort={sort} tools={filters.tools} panel={filters.panel} tableWidth="min-w-[720px]"
      empty={<Dim>{errors.files.length ? tx("Aucun fichier avec ces filtres.") : tx("Aucune erreur dans les journaux lus.")}</Dim>}
      cols={[{ label: tx("Machine"), className: "w-[14%]", k: "machine" }, { label: tx("Fichier"), k: "path" }, { label: tx("Erreurs"), className: "w-28", k: "errors" },
        { label: tx("Alertes"), className: "w-28", k: "warnings" }, { label: "4xx", className: "w-24", k: "s4xx" }, { label: "5xx", className: "w-24", k: "s5xx" }]}
      rows={sort.sorted.map((r) => [<b key="m" className="block truncate font-semibold" title={r.machine}>{r.machine}</b>,
        <span key="p" className="flex min-w-0 items-center gap-2"><Badge outline tone="off">{r.plugin}</Badge><code className="truncate font-mono text-xs" title={r.path}>{r.path}</code></span>,
        <span key="e">{figure(r.errors, "font-semibold text-bad")}</span>, <span key="w">{figure(r.warnings, "text-warn")}</span>,
        <span key="4">{figure(r.s4xx, "text-txt")}</span>, <span key="5">{figure(r.s5xx, "font-semibold text-bad")}</span>])} />
  );
}

/** One LogviewR on the machine: how many log sources it reads, its biggest files, then its machines and the errors of their logs */
export function LogviewrLogs({ c, machines = [] }: Readonly<{ c: SecurityConnector; machines?: readonly Machine[] }>) {
  const watch = c.log_watch;
  return (
    <>
      <DetailSection sec="logviewr" icon={ScrollText} title={c.label || "LogviewR"} tone={c.ok ? "link" : "bad"} right={<span className="text-dim">{c.name}{c.stale ? ` · ${tx("relevé périmé")}` : ""}</span>}>
        <div className="flex flex-col gap-2 px-3 py-2.5 text-sm">
          {!c.ok && !c.stale ? <p className="text-bad">{c.message}</p> : <>
            {c.log_sources != null && <p className="text-muted">{plural(c.log_sources, "source de journaux lue", "sources de journaux lues")}</p>}
            {(watch?.problems ?? []).map((p) => <p key={p} className="text-warn">{tx("Lecture partielle : {0}", p)}</p>)}
            {(c.big_logs ?? []).length > 0 && <BigLogs files={c.big_logs!} />}
          </>}
        </div>
      </DetailSection>
      {watch?.machines && <LogMachines c={c} machines={machines} />}
      {watch?.errors && <LogErrorsTable errors={watch.errors} />}
    </>
  );
}
