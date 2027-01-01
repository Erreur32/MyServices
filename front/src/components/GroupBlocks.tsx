// A table by group (DNS names by domain, programs by machine): each group its own framed block (a tbody, so the columns stay aligned from one to the
// next) with a gap between two and a header row marked on the left in the colour of its worst row. Without groups, a plain table.
import { Globe, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import type { CheckTone } from "../lib/cloudflare";
import type { RowGroup } from "../lib/rowGroups";
import { tx } from "../lib/i18n";
import { useStoredFlag } from "../lib/storedFlag";
import { Badge, ChipButton, SortTh, type ColumnSort } from "./ui";

interface BlockCol { k: string; label: string; width?: string }

const EDGE: Record<CheckTone, string> = { ok: "border-l-ok", info: "border-l-link", warn: "border-l-warn", bad: "border-l-bad" };

/** By domain unless turned off: one choice for the lists of the DNS page, and its button */
export function useByDomain(): { grouped: boolean; button: ReactNode } {
  const [grouped, setGrouped] = useStoredFlag("myservices.dns.byDomain", true);
  return { grouped, button: <ChipButton on={grouped} mark={<Globe size={14} aria-hidden />} label={tx("Par domaine")} title={tx("Regrouper les noms sous leur domaine")} onClick={() => setGrouped(!grouped)} /> };
}

/** groups: null for a plain list of `rows`. cells: the content of each column. about: what the header says of a group next to its name (how many rows, its DNS host…) */
export function GroupBlocks<T>({ groups, rows, keyOf, cells, cols, sort, about, minWidth, icon: Icon = Globe }: Readonly<{
  groups: RowGroup<T>[] | null; rows: T[]; keyOf: (r: T) => string; cells: (r: T) => ReactNode[]; cols: BlockCol[]; sort: ColumnSort; about?: (d: RowGroup<T>) => ReactNode; minWidth: string; icon?: LucideIcon;
}>) {
  const line = (r: T) => (
    <tr key={keyOf(r)} className="border-t border-line/60 align-top even:bg-bg/50 hover:bg-bg2/40">{cells(r).map((cell, i) => <td key={cols[i].k} className="break-words px-3 py-2">{cell}</td>)}</tr>
  );
  return (
    <div className={`overflow-x-auto ${groups ? "px-3 pb-3" : ""}`}>
      <table className={`w-full table-fixed border-collapse text-sm ${minWidth}`}>
        <thead><tr className="border-b border-line text-left text-[11px] font-bold uppercase tracking-wider text-dim">
          {cols.map((c) => <SortTh key={c.k} k={c.k} sort={sort} className={`whitespace-nowrap px-3 py-2 ${c.width ?? ""}`}>{c.label}</SortTh>)}
        </tr></thead>
        {!groups && <tbody>{rows.map(line)}</tbody>}
        {groups?.map((d, i) => (
          <Fragment key={d.key}>
            {i > 0 && <tbody aria-hidden><tr><td colSpan={cols.length} className="h-4 p-0" /></tr></tbody>}
            <tbody className="border-2 border-line">
              <tr className="bg-bg"><td colSpan={cols.length} className={`border-l-4 px-3 py-2.5 ${EDGE[d.tone]}`}>
                <span className="flex flex-wrap items-center gap-2.5">
                  <Icon size={16} className="text-dim" aria-hidden /><b className="text-base">{d.title}</b>{about?.(d)}
                  {d.todo > 0 && <Badge tone={d.tone === "bad" ? "bad" : "warn"}>{d.todo} {tx("à traiter")}</Badge>}
                </span>
              </td></tr>
              {d.rows.map(line)}
            </tbody>
          </Fragment>
        ))}
      </table>
    </div>
  );
}
