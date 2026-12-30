// Security › Certificates: the certificate of every service (Web-Check and Uptime Kuma), the first to expire on top, in a table to search and sort.
import { useMemo, type ReactNode } from "react";
import type { Snapshot } from "../api";
import { useFilter, useSort, type Facet } from "../lib/filter";
import { tx } from "../lib/i18n";
import { certIssue } from "../lib/status";
import { useListFilters } from "./ListFilters";
import { SiteFavicon } from "./SiteFavicon";
import { Badge, Dim, Empty, TableCard } from "./ui";

export const CERT_SOON = 30;   // days
const CERT_URGENT = 7;

interface CertRow { name: string; days: number; by: string; machine: string; issue: string }

/** One row per site: the shortest time left that a tool gives, and what is wrong with its certificate */
export function expiryRows(snap: Snapshot): CertRow[] {
  const out = new Map<string, CertRow>();
  for (const r of snap.data.hosts) {
    const name = r.domains?.[0];
    if (!name) continue;
    const found: [number | null | undefined, string][] = [[r.webcheck?.cert_days, "Web-Check"], ...(r.uptime ?? []).map((u): [number | null | undefined, string] => [u.cert_days, "Uptime Kuma"])];
    for (const [days, by] of found) if (days != null && (!out.has(name) || days < out.get(name)!.days)) out.set(name, { name, days, by, machine: r.machine ?? "", issue: certIssue(r) || "" });
  }
  return [...out.values()];
}

const certKey = (c: CertRow, k: string): string | number => (k === "days" ? c.days : c[k as "name" | "by" | "machine" | "issue"].toLowerCase());

function daysTone(days: number): "bad" | "warn" | "ok" {
  if (days < CERT_URGENT) return "bad";
  return days <= CERT_SOON ? "warn" : "ok";
}

const FACETS: Facet<CertRow>[] = [
  { key: "soon", label: tx("Seulement"), get: (c) => (c.days <= CERT_SOON ? "on" : ""), name: () => tx("Moins de {0} jours", CERT_SOON), tone: () => "warn" },
  { key: "machine", label: tx("Machine"), get: (c) => c.machine || "" }, { key: "by", label: tx("Lu par"), get: (c) => c.by },
];
const certText = (c: CertRow) => c.name;

export function Certificates({ snap }: Readonly<{ snap: Snapshot }>) {
  const rows = useMemo(() => expiryRows(snap), [snap]);
  const f = useFilter(rows, FACETS, certText), filters = useListFilters(f, { placeholder: tx("Chercher un site"), menus: ["machine"] });
  const { sorted, ...sort } = useSort(f.shown, certKey, "days");
  if (!rows.length) return <Empty>{tx("Aucun certificat lu : Web-Check ou Uptime Kuma donnent la date d'expiration de chaque site.")}</Empty>;
  const cells = (c: CertRow): ReactNode[] => [
    <span key="n" className="flex min-w-0 items-center gap-2"><SiteFavicon name={c.name} /><b className="truncate font-semibold" title={c.name}>{c.name}</b></span>,
    <Badge key="d" tone={daysTone(c.days)}>{c.days < 0 ? tx("expiré") : tx("{0} j", c.days)}</Badge>,
    c.issue ? <span key="i" className="text-warn">{c.issue}</span> : <Dim key="i">-</Dim>,
    <span key="m" className="block truncate text-muted">{c.machine || "-"}</span>,
    <span key="b" className="text-muted">{c.by}</span>,
  ];
  return (
    <TableCard title={tx("Certificats")} tone="info" tableWidth="min-w-[760px]" zebra sort={sort} tools={filters.tools} panel={filters.panel} empty={<Dim>{tx("Aucun site avec ces filtres.")}</Dim>}
      cols={[{ label: tx("Site"), k: "name" }, { label: tx("Expire dans"), k: "days", className: "w-36" }, { label: tx("À regarder"), k: "issue", className: "w-[26%]" }, { label: tx("Machine"), k: "machine", className: "w-[16%]" }, { label: tx("Lu par"), k: "by", className: "w-32" }]}
      rows={sorted.map(cells)} rowKeys={sorted.map((c) => c.name)} />
  );
}
