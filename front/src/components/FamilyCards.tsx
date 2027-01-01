// The pieces the pages of one family of services share (« IA et agents », « Domotique et caméras »): the lines of « À regarder », the table of
// the services of the family, and the button that opens the connector a service needs, already filled.
import { Plug, type LucideIcon } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { appIcon } from "../lib/appIcons";
import { openConnector, type Prefill } from "../lib/connectorPrefill";
import { useFilter, useSort, type Facet } from "../lib/filter";
import { linkBtn } from "../lib/forms";
import { tx } from "../lib/i18n";
import type { ServiceCard, Tone, WatchLine } from "../lib/serviceCards";
import { useListFilters } from "./ListFilters";
import { Dot } from "./marks";
import { NameCell, type Issue } from "./PageFrame";
import { Dim, TableCard } from "./ui";

/** Opens Connectors on the form of the connector this service needs, already filled with its address */
export function AddConnector({ prefill }: Readonly<{ prefill: Prefill }>) {
  return (
    <button type="button" onClick={() => openConnector(prefill)} className={linkBtn}>
      <Plug size={13} aria-hidden />{tx("Ajouter un connecteur")} ›
    </button>
  );
}

/** The lines of « À regarder » of a family page; a service seen but not read (off) is told on its line of the table instead */
export const familyIssues = (lines: WatchLine[]): Issue[] => lines.filter((a) => a.tone !== "off")
  .map((a) => ({ key: a.title, sev: a.tone === "bad" ? "bad" : "warn", title: a.title, detail: a.detail ?? "", href: a.hash }));

/** The troubles of the page one is on: no link to itself */
export const issuesHere = (lines: WatchLine[], hash: string): Issue[] => familyIssues(lines.filter((a) => a.hash === hash)).map((i) => ({ ...i, href: undefined }));

/** A state: its dot and its words */
export function StateCell({ tone, text }: Readonly<{ tone: Tone; text: string }>) {
  return <span className="flex min-w-0 items-center gap-1.5"><Dot tone={tone} /><span className="truncate" title={text}>{text}</span></span>;
}

/** A service of the family: its logo, its name, its version under it */
export function ServiceName({ c, icon }: Readonly<{ c: Pick<ServiceCard<string>, "title" | "engine" | "conn" | "version">; icon: LucideIcon }>) {
  return <NameCell logo={appIcon([c.title, c.engine ?? "", c.conn?.label ?? ""])} icon={icon} name={c.title} sub={c.version} />;
}

/** What a sortable table puts on top: the ones in trouble */
const TROUBLE_FIRST: Tone[] = ["bad", "warn", "off", "ok"];
export const troubleKey = (tone: Tone): number => TROUBLE_FIRST.indexOf(tone);

const TONE_NAME: Record<Tone, string> = { bad: tx("En panne"), warn: tx("Avertissement"), off: tx("Désactivé ou non testé"), ok: tx("En ligne") };
const UNREAD = "unread";

/** One line per service of the family, read or only seen by Services: its state, its machine, what it holds, the way to its page; searched and filtered from its header */
export function FamilyTable<R extends string, C extends ServiceCard<R>>({ title, cards, roles, content, icon, admin }: Readonly<{
  title: string; cards: C[]; roles: Record<R, string>; content: (c: C) => string; icon: LucideIcon; admin: boolean;
}>) {
  const keyOf = (c: C, k: string): string | number => {
    if (k === "state") return troubleKey(c.tone);
    if (k === "machine") return (c.machine ?? c.ip ?? "").toLowerCase();
    return k === "role" ? roles[c.role] : c.title.toLowerCase();
  };
  const facets = useMemo((): Facet<C>[] => [
    { key: "state", label: tx("État"), get: (c) => c.tone, name: (v) => TONE_NAME[v as Tone], order: TROUBLE_FIRST, tone: (v) => v as Tone },
    { key: "read", label: tx("Seulement"), get: (c) => (c.unread ? UNREAD : ""), name: () => tx("Contenu non lu"), tone: () => "off" },
    { key: "role", label: tx("Rôle"), get: (c) => c.role, name: (v) => roles[v as R], order: Object.keys(roles) },
    { key: "machine", label: tx("Machine"), get: (c) => c.machine ?? c.ip ?? "" },
  ], [roles]);
  const text = (c: C) => [c.title, c.machine, c.ip, c.version, c.state, roles[c.role], content(c)].filter(Boolean).join(" ");
  const f = useFilter(cards, facets, text), filters = useListFilters(f, { placeholder: tx("Nom, machine, IP, contenu…"), menus: ["machine"] });
  const { sorted, ...sort } = useSort(f.shown, keyOf, "state");
  const cells = (c: C): ReactNode[] => [
    <ServiceName key="n" c={c} icon={icon} />,
    <span key="r" className="text-muted">{roles[c.role]}</span>,
    <StateCell key="s" tone={c.tone} text={c.state} />,
    <span key="m" className="min-w-0"><span className="block truncate">{c.machine ?? "-"}</span>{c.ip && <span className="block font-mono text-xs text-dim">{c.ip}</span>}</span>,
    <span key="c" className="text-muted">{content(c)}</span>,
    <span key="a" className="flex justify-end gap-1.5">{c.prefill && admin && <AddConnector prefill={c.prefill} />}{c.serviceHash && <a href={c.serviceHash} className={linkBtn}>{tx("Fiche")}</a>}</span>,
  ];
  return <TableCard title={title} tone="info" tableWidth="min-w-[860px]" zebra sort={sort} tools={filters.tools} panel={filters.panel} empty={<Dim>{tx("Aucun service pour ce filtre.")}</Dim>}
    cols={[{ label: tx("Service"), k: "name" }, { label: tx("Rôle"), k: "role", className: "w-32" }, { label: tx("État"), k: "state", className: "w-[16%]" }, { label: tx("Machine"), k: "machine", className: "w-[16%]" }, { label: tx("Contenu"), className: "w-[30%]" }, { label: "", className: "w-52" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((c) => c.key)} />;
}
