// The common frame of a data page: head, what to look at, figures, tabs, filters, content, always in that order. A page gives the parts it has.
import type { ReactNode } from "react";
import { quiet } from "../lib/forms";
import { tx } from "../lib/i18n";
import { Badge } from "./ui";

/** One line of « to look at »: same kind of trouble on one line, with the way to where it shows (another page, or a filter of this one) */
export interface Issue { key: string; sev: "bad" | "warn"; title: string; detail: string; href?: string; open?: () => void }

/** One line per trouble; nothing at all when there is none */
function LookAt({ issues }: Readonly<{ issues: Issue[] }>) {
  const small = `${quiet} !px-2 !py-0.5 text-xs no-underline`;
  return (
    <ul aria-label={tx("À regarder")} className={`divide-y divide-line/60 overflow-hidden rounded-xl border bg-card text-sm shadow-sm ${issues.some((i) => i.sev === "bad") ? "border-bad/50" : "border-warn/50"}`}>
      {issues.map((i) => (
        <li key={i.key} className="flex items-center gap-3 px-3 py-2">
          <Badge tone={i.sev}>{i.sev === "bad" ? tx("Problème") : tx("À surveiller")}</Badge>
          <span className="flex min-w-0 flex-1 flex-col gap-x-3 sm:flex-row sm:items-baseline">
            <b className="shrink-0 font-semibold">{i.title}</b><span className="truncate text-muted" title={i.detail}>{i.detail}</span>
          </span>
          {i.href && <a href={i.href} className={small}>{tx("Voir")}</a>}
          {i.open && <button type="button" onClick={i.open} className={small}>{tx("Voir")}</button>}
        </li>
      ))}
    </ul>
  );
}

export function PageFrame({ head, issues, figures, tabs, filters, children }: Readonly<{
  head: ReactNode; issues?: Issue[]; figures?: ReactNode; tabs?: ReactNode; filters?: ReactNode; children: ReactNode;
}>) {
  return (
    <div className="flex flex-col gap-4 py-4">
      {head}
      {!!issues?.length && <LookAt issues={issues} />}
      {figures && <div className="flex flex-wrap gap-2.5">{figures}</div>}
      {tabs}
      {filters && <div className="[&>*]:my-0">{filters}</div>}
      {children}
    </div>
  );
}
