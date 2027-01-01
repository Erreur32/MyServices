// The search and the filters of a list, in the header strip of its card, the same on every page: a magnifier that opens the field, a « Filters » button
// that opens the labels under the header (closed by default). What filters stays named in the header, so that a short list always says why.
import { Check, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Chip, Facet, useFilter } from "../lib/filter";
import { fieldFrame, fieldText, linkBtn } from "../lib/forms";
import { tx } from "../lib/i18n";
import { DROP_PANEL_LEFT, useDropdown } from "./Dropdown";
import { Dot } from "./marks";
import { clip, Count, TONE, type FilterOption, type Tone } from "./ui";

type Filter<T> = ReturnType<typeof useFilter<T>>;
type Group<T> = Filter<T>["chips"][number];

const CHIPS_SHOWN = 4;   // the filters named in the header; the others are counted
const TAG = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold transition-colors";
const TOOL = "inline-flex h-8 min-w-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm font-semibold transition-colors hover:bg-link/10 hover:text-txt";

/** One filter: a label with its dot and its number, tinted once on; a second click turns it off */
export function FilterTag({ on, count, tone = "info", mark, label, title, onClick }: Readonly<{ on: boolean; count?: number; tone?: Tone; mark?: ReactNode; label: ReactNode; title?: string; onClick: () => void }>) {
  const idle = `border-line bg-bg2 text-muted hover:border-link hover:text-txt ${count === 0 ? "opacity-50" : ""}`;
  const lit = `${TONE[tone]} !text-txt`;
  return (
    <button type="button" aria-pressed={on} title={title} onClick={onClick} className={`${TAG} ${on ? lit : idle}`}>
      {mark ?? <Dot tone={tone} />}{label}{count !== undefined && <span className="font-mono text-[11px] font-normal text-dim">{count}</span>}
    </button>
  );
}

/** Something that narrows the list, named in the header with the cross that removes it */
export function HeadChip({ label, tone = "info", mark, title, onRemove }: Readonly<{ label: ReactNode; tone?: Tone; mark?: ReactNode; title?: string; onRemove: () => void }>) {
  return <button type="button" onClick={onRemove} title={title ?? tx("Désactiver ce filtre")} className={`${TAG} ${TONE[tone]} !text-txt hover:brightness-125`}>{mark}{label}<X size={12} aria-hidden /></button>;
}

/** The magnifier; a click opens the field, Escape, its cross or leaving it empty closes it. It stays open as long as something is typed */
function HeadSearch({ value, onChange, placeholder, startOpen }: Readonly<{ value: string; onChange: (q: string) => void; placeholder: string; startOpen: boolean }>) {
  const [open, setOpen] = useState(startOpen), shown = open || value !== "";
  const field = useRef<HTMLInputElement>(null), glass = useRef<HTMLButtonElement>(null), follow = useRef(startOpen);   // follow: the focus goes where the click led
  useEffect(() => {
    if (follow.current) (shown ? field.current : glass.current)?.focus();
    follow.current = false;
  }, [shown]);
  const turn = (on: boolean) => { follow.current = true; setOpen(on); if (!on) onChange(""); };
  if (!shown) return <button ref={glass} type="button" className={`${TOOL} text-muted`} onClick={() => turn(true)} title={tx("Rechercher")} aria-label={tx("Rechercher")}><Search size={16} aria-hidden /></button>;
  return (
    <span className={`inline-flex h-8 items-center gap-2 pl-2.5 ${fieldFrame}`}>
      <Search size={15} className="shrink-0 text-field-txt/75" aria-hidden />
      <input ref={field} type="search" value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => { setOpen(true); onChange(e.target.value); }}
        onBlur={() => { if (!value) setOpen(false); }} onKeyDown={(e) => { if (e.key === "Escape") turn(false); }}
        className={`w-40 bg-transparent sm:w-56 [&::-webkit-search-cancel-button]:hidden ${fieldText}`} />
      <button type="button" className="px-2 text-field-txt/75 hover:text-field-txt" onClick={() => turn(false)} title={tx("Fermer la recherche")} aria-label={tx("Fermer la recherche")}><X size={14} aria-hidden /></button>
    </span>
  );
}

const picked = <T,>(chips: Group<T>[]): { facet: Facet<T>; chip: Chip }[] => chips.flatMap(({ facet, chips: all }) => all.filter((c) => c.on).map((chip) => ({ facet, chip })));

/** A question whose answer is the same for every row is not asked, unless it is picked */
const filtersBy = <T,>(f: Filter<T>, { facet, chips }: Group<T>): boolean => f.useful.includes(facet.key) || chips.some((c) => c.on);

/** The right side of the header strip: what filters (while the filters are closed), then the search, how the list is shown (`aside`) and the « Filters » button */
export function HeadTools<T>({ f, placeholder, open, setOpen, extra, aside, searchOpen = false, anyFilter = f.chips.some((g) => filtersBy(f, g)) }: Readonly<{ f: Filter<T>; placeholder: string; anyFilter?: boolean; searchOpen?: boolean; open: boolean; setOpen: (v: boolean) => void; extra?: ReactNode; aside?: ReactNode }>) {
  const on = picked(f.chips), named = open ? [] : on.slice(0, CHIPS_SHOWN), more = open ? 0 : on.length - named.length;
  return (
    <>
      {f.shown.length !== f.total && <span className="-ml-1.5 whitespace-nowrap text-sm text-muted">{tx("sur")} {f.total}</span>}
      {extra}
      {named.map(({ facet, chip }) => (
        <HeadChip key={`${facet.key}/${chip.value}`} tone={facet.tone?.(chip.value)} mark={facet.mark?.(chip.value)} label={chip.label} title={`${facet.label} : ${chip.label}. ${tx("Désactiver ce filtre")}`} onRemove={() => f.toggle(facet.key, chip.value)} />
      ))}
      {more > 0 && <button type="button" onClick={() => setOpen(true)} className={`${TAG} border-line bg-bg2 text-muted hover:text-txt`}>+{more}</button>}
      <span className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
        <HeadSearch value={f.query} onChange={f.setQuery} placeholder={placeholder} startOpen={searchOpen} />
        {aside}
        {f.active > 0 && <button type="button" onClick={f.reset} className={linkBtn}>{tx("Tout effacer")}</button>}
        {anyFilter && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`${TOOL} ${open ? "bg-link/20 text-txt ring-1 ring-link/50" : "text-muted"}`}>
          <SlidersHorizontal size={15} aria-hidden />{tx("Filtres")}{on.length > 0 && <Count n={on.length} />}
        </button>}
      </span>
    </>
  );
}

/** The labels of a question, one per answer */
function FacetTags<T>({ group: { facet, chips }, toggle }: Readonly<{ group: Group<T>; toggle: Filter<T>["toggle"] }>) {
  return <>{chips.map((c) => <FilterTag key={c.value} on={c.on} count={c.count} tone={facet.tone?.(c.value)} mark={facet.mark?.(c.value)} label={c.label} onClick={() => toggle(facet.key, c.value)} />)}</>;
}

/** A question with many answers (machine, domain…): one button that opens the list, and names what is picked */
function FacetMenu<T>({ group: { facet, chips }, toggle }: Readonly<{ group: Group<T>; toggle: Filter<T>["toggle"] }>) {
  const { open, setOpen, box } = useDropdown(), on = chips.filter((c) => c.on).map((c) => c.label).join(", ");
  return (
    <div ref={box} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} title={on || undefined} onClick={() => setOpen(!open)}
        className={`${TAG} max-w-72 ${on ? "border-link bg-link/25 text-txt" : "border-dashed border-dim bg-bg2 text-muted hover:border-link hover:text-txt"}`}>
        {!on && <Plus size={12} aria-hidden />}<span className="truncate">{on ? `${facet.label} : ${on}` : facet.label}</span>
      </button>
      {open && (
        <div role="menu" aria-label={facet.label} className={DROP_PANEL_LEFT}>
          <div className="max-h-72 min-w-56 max-w-[80vw] overflow-y-auto p-1">
            {[...chips].sort((a, b) => a.label.localeCompare(b.label)).map((c) => (
              <button key={c.value} type="button" role="menuitemcheckbox" aria-checked={c.on} onClick={() => toggle(facet.key, c.value)}
                className={`flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2 py-1.5 text-left text-sm hover:bg-bg2 ${c.on ? "font-semibold text-txt" : "text-muted"}`}>
                <Check size={14} className={`shrink-0 text-link ${c.on ? "" : "invisible"}`} aria-hidden />{facet.mark?.(c.value)}<span className="truncate">{c.label}</span>
                <span className="ml-auto pl-3 font-mono text-[11px] font-normal text-dim">{c.count}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PanelRow({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
      <span className="w-28 shrink-0 whitespace-nowrap pt-0.5 text-xs font-semibold text-muted">{label}</span><div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

/** Under the header, once open, on a blue ground so that it stands apart from the list: one row of labels per question, then the long ones as menus */
export function FilterPanel<T>({ f, menus = [], options = [], optionsLabel = "" }: Readonly<{ f: Filter<T>; menus?: string[]; options?: FilterOption[]; optionsLabel?: string }>) {
  const groups = f.chips.filter((g) => g.chips.length > 0 && filtersBy(f, g)), long = groups.filter((g) => menus.includes(g.facet.key));
  const wide = groups.length - long.length > 4 ? "xl:grid xl:grid-cols-2 xl:gap-x-8" : "";   // many questions: two columns
  return (
    <div className={`-mt-px flex flex-col gap-2.5 border-y border-link/50 bg-link/10 px-4 py-3 ${wide}`}>
      {groups.filter((g) => !menus.includes(g.facet.key)).map(({ facet, chips }) => (
        <PanelRow key={facet.key} label={facet.label}>
          <FacetTags group={{ facet, chips }} toggle={f.toggle} />
        </PanelRow>
      ))}
      {options.length > 0 && <PanelRow label={optionsLabel}>{options.map((o) => <FilterTag key={o.id} on={o.on} count={o.count} mark={o.mark} label={o.label} onClick={o.toggle} />)}</PanelRow>}
      {!groups.length && !options.length && <span className="text-sm text-muted">{tx("Rien pour ce filtre.")}</span>}
      {long.length > 0 && <PanelRow label={tx("Filtrer par")}>{long.map((g) => <FacetMenu key={g.facet.key} group={g} toggle={f.toggle} />)}</PanelRow>}
    </div>
  );
}

/** The two parts a card takes: `tools` in its header strip, `panel` under it (null while closed). `menus`: the questions with many answers;
 *  `extra`: what else narrows the list (HeadChip); `aside`: how it is shown (cards or table, grouping);
 *  `pinned`: the questions whose labels stay in the header, whether the filters are open or not; `searchOpen`: a page one comes to in order to search */
export function useListFilters<T>(f: Filter<T>, { placeholder, extra, aside, searchOpen, pinned = [], ...panel }: Readonly<{ placeholder: string; extra?: ReactNode; aside?: ReactNode; searchOpen?: boolean; pinned?: string[]; menus?: string[]; options?: FilterOption[]; optionsLabel?: string }>): { tools: ReactNode; panel: ReactNode } {
  const rest = { ...f, chips: f.chips.filter((g) => !pinned.includes(g.facet.key)) }, out = f.chips.filter((g) => pinned.includes(g.facet.key) && filtersBy(f, g));
  const [wanted, setWanted] = useState(false), anyFilter = !!panel.options?.length || rest.chips.some((g) => filtersBy(f, g)), open = wanted && anyFilter;   // nothing to filter by: no button
  return { tools: <HeadTools f={rest} anyFilter={anyFilter} placeholder={placeholder} open={open} setOpen={setWanted} extra={<>{out.map((g) => <FacetTags key={g.facet.key} group={g} toggle={f.toggle} />)}{extra}</>} aside={aside} searchOpen={searchOpen} />, panel: open ? <FilterPanel f={rest} {...panel} /> : null };
}

/** The same card for a list that is not a table: the header strip, the filters, then the list */
export function ListCard({ title, n, tools, panel, footer, children }: Readonly<{ title: string; n: number; tools: ReactNode; panel: ReactNode; footer?: ReactNode; children: ReactNode }>) {
  const edge = clip(!!panel);
  return (
    <section className={`${edge.card} rounded-2xl border border-line bg-card shadow-sm`}>
      <div className={`${edge.head} flex flex-wrap items-center gap-3 border-b border-line/60 bg-bg px-4 py-3`}><h3 className="font-bold">{title}</h3><Count n={n} tone="off" />{tools}</div>
      {panel}
      <div className={panel ? `overflow-hidden ${edge.body}` : ""}>{children}</div>
      {footer && <div className="border-t border-line/60 px-4 py-2 text-xs text-dim">{footer}</div>}
    </section>
  );
}
