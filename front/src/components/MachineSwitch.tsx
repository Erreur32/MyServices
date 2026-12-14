// Next to « Back » on a machine page: the machine shown, a click lists the others (a search on top, its state dot and address on each
// line, keys ↑ ↓ Enter), and the arrows ‹ › go to the previous or next one. The way back stays the one of the page first left.
import { Check, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { tx } from "../lib/i18n";
import { swapAddress } from "../lib/returnTo";
import { switchNext, switchSearch, type SwitchLine } from "../lib/machineSwitch";
import { DROP_PANEL_LEFT, useDropdown } from "./Dropdown";
import { MachineIcon } from "./MachineIcon";
import { Dot } from "./marks";

const goTo = (ip: string) => swapAddress(`#machines/${ip}`);
const ARROW = "grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-bg2 text-muted transition-colors hover:border-link hover:text-txt disabled:pointer-events-none disabled:opacity-40";

function Arrow({ to, next }: Readonly<{ to?: SwitchLine["m"]; next: boolean }>) {
  const Icon = next ? ChevronRight : ChevronLeft;
  const what = next ? tx("Machine suivante") : tx("Machine précédente");
  return (
    <button type="button" className={ARROW} disabled={!to} onClick={() => to && goTo(to.ip)} aria-label={what} title={to ? `${what} : ${to.name}` : what}>
      <Icon size={16} aria-hidden />
    </button>
  );
}

function Line({ l, here, active, onPick, onHover }: Readonly<{ l: SwitchLine; here: boolean; active: boolean; onPick: () => void; onHover: () => void }>) {
  return (
    <li data-active={active || undefined}>
      <button type="button" tabIndex={-1} onClick={onPick} onMouseMove={onHover} aria-current={here || undefined}
        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm ${active ? "bg-bg2 text-txt" : "text-muted"} ${here ? "font-semibold text-txt" : ""} ${l.m.disabled ? "opacity-50" : ""}`}>
        <Dot tone={l.tone} />
        <MachineIcon m={l.m} scan={l.scan} />
        <span className="min-w-0 flex-1 truncate whitespace-nowrap">{l.m.name}</span>
        <span className="shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-dim">{l.m.ip}</span>
        <span className="w-3.5 shrink-0">{here && <Check size={14} className="text-link" aria-hidden />}</span>
      </button>
    </li>
  );
}

/** lines: every machine, in the order of the list and of the arrows (lib/machineSwitch switchOrder) */
export function MachineSwitch({ lines, ip }: Readonly<{ lines: SwitchLine[]; ip: string }>) {
  const { open, setOpen, box } = useDropdown();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null), search = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => switchSearch(lines, query), [lines, query]);
  const here = lines.find((l) => l.m.ip === ip);
  useEffect(() => {   // opened: empty search, on the machine shown
    if (!open) return;
    setQuery("");
    setActive(Math.max(0, lines.findIndex((l) => l.m.ip === ip)));
  }, [open]);   // eslint-disable-line react-hooks/exhaustive-deps -- only when it opens
  useEffect(() => { if (open) search.current?.focus(); }, [open]);   // opened: typing searches at once
  useEffect(() => { list.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" }); }, [active, open]);
  const pick = (l?: SwitchLine) => {
    setOpen(false);
    if (l && l.m.ip !== ip) goTo(l.m.ip);
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    const moves: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };
    if (e.key in moves) {
      e.preventDefault();
      if (shown.length) setActive((a) => (a + moves[e.key] + shown.length) % shown.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(shown[active]);
    }
  };
  if (!here) return null;
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <Arrow to={switchNext(lines, ip, -1)} next={false} />
      <div ref={box} className="relative min-w-0">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} title={tx("Choisir une autre machine")}
          className="flex h-8 min-w-0 max-w-[18rem] items-center gap-2 rounded-full border border-line bg-bg2 pl-1.5 pr-2.5 text-sm font-semibold text-txt transition-colors hover:border-link">
          <MachineIcon m={here.m} scan={here.scan} />
          <span className="min-w-0 truncate whitespace-nowrap">{here.m.name}</span>
          <ChevronDown size={14} aria-hidden className={`shrink-0 text-dim transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div className={`${DROP_PANEL_LEFT} w-[22rem] max-w-[calc(100vw-2rem)] p-1.5`}>
            <label className="mb-1.5 flex items-center gap-2 rounded-lg border border-line bg-bg px-2.5 py-1.5 focus-within:border-link">
              <Search size={14} aria-hidden className="shrink-0 text-dim" />
              <input ref={search} value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={keys}
                placeholder={tx("Chercher une machine (nom, IP)")} aria-label={tx("Chercher une machine")}
                className="min-w-0 flex-1 bg-transparent text-sm text-txt outline-none placeholder:text-dim" />
            </label>
            <ul ref={list} aria-label={tx("Machines")} className="max-h-80 overflow-y-auto">
              {shown.map((l, i) => <Line key={l.m.ip} l={l} here={l.m.ip === ip} active={i === active} onPick={() => pick(l)} onHover={() => setActive(i)} />)}
              {shown.length === 0 && <li className="px-2.5 py-2 text-sm text-dim">{tx("Aucune machine pour « {0} ».", query)}</li>}
            </ul>
          </div>
        )}
      </div>
      <Arrow to={switchNext(lines, ip, 1)} next />
    </div>
  );
}
