// The logs LogviewR reads on a machine (its biggest files, size and date only), in the Logs tab of the machine it runs on. LogviewR reads only
// logs since 2026-12-07 (Fail2ban is BanviewR's); the log issues it will check come here too.
import { ScrollText } from "lucide-react";
import { dateTime } from "../lib/format";
import { plural, tx } from "../lib/i18n";
import type { Host, SecurityConnector } from "../types";
import { DetailSection } from "./DetailSection";
import { Badge, Count } from "./ui";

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


/** One LogviewR on the machine: how many log sources it reads, its biggest files */
export function LogviewrLogs({ c }: Readonly<{ c: SecurityConnector }>) {
  return (
    <DetailSection sec="logviewr" icon={ScrollText} title={c.label || "LogviewR"} tone={c.ok ? "link" : "bad"} right={<span className="text-dim">{c.name}{c.stale ? ` · ${tx("relevé périmé")}` : ""}</span>}>
      <div className="flex flex-col gap-2 px-3 py-2.5 text-sm">
        {!c.ok && !c.stale ? <p className="text-bad">{c.message}</p> : <>
          {c.log_sources != null && <p className="text-muted">{plural(c.log_sources, "source de journaux lue", "sources de journaux lues")}</p>}
          {(c.big_logs ?? []).length > 0 && <BigLogs files={c.big_logs!} />}
        </>}
      </div>
    </DetailSection>
  );
}
