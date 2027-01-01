// Side menu, always on the left: groups of pages that fold on a click on their title (the settings of the app at first), an alert dot per page, the sub-pages of the open page under it.
// The groups that set the app itself (zone « app » in lib/tabs.ts) sit at the bottom on a zone tinted with the colour of the theme (--zone, index.css). Folded to
// icons on demand (kept by this browser): the sub-pages of an icon then open in a small panel, on hover or on a click (Profile → Appearance).
// On a phone it is a drawer opened from the header.
import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type MouseEvent } from "react";
import { ChevronLeft, ChevronRight, CircleHelp, Settings } from "lucide-react";
import { read, type Snapshot } from "../api";
import { activeNav, leaves, navGroups, type NavGroup, type NavItem } from "../lib/tabs";
import { dnsCounts } from "../lib/dnsCompare";
import { appVersion, dateTime, hm, isRelease, longDay } from "../lib/format";
import { GITHUB, releaseOf } from "../lib/links";
import { usePoll } from "../lib/polling";
import { GithubIcon } from "./GithubIcon";
import { useRoute } from "../lib/route";
import { HEADER_LOGOS, useFlyout, useHeaderLogo } from "../theme";
import { securityFindings, type Area } from "../lib/securityFindings";
import { wazuhToWatch } from "../lib/wazuh";
import { figures } from "../lib/servicesState";
import { useDiagnosticDots } from "./diagnosticDots";
import { useDiscoveries } from "./DiscoveryCard";
import { tx } from "../lib/i18n";
import { tipText } from "../lib/richText";
import { tipAction } from "../lib/tip";

const KEY = "ms.nav.collapsed";
type Level = "crit" | "warn";
const LEVEL_BG: Record<Level, string> = { crit: "bg-bad", warn: "bg-warn" };
/** The dots of a menu entry: the alerts behind each level, a red dot and a yellow one side by side when both have some */
export type Dots = Partial<Record<Level, string[]>>;

/** The worse level an entry has, if any: what its name says to a screen reader and the folded menu's corner dot shows */
function worst(d?: Dots): Level | undefined {
  if (d?.crit?.length) return "crit";
  return d?.warn?.length ? "warn" : undefined;
}

/** Folded or not: the choice kept by this browser, else folded on a screen narrower than 1280 px */
function savedCollapsed(): boolean {
  try {
    const v = localStorage.getItem(KEY);
    return v === null ? innerWidth < 1280 : v === "1";
  } catch { return false; }
}

/** Findings of Security per sub-page: the number shown next to it in the menu */
const AREA_PAGE: Partial<Record<Area, string>> = { sites: "security-sites", ssh: "security-access", ports: "security-ports", certs: "security-certs", fail2ban: "fail2ban" };
type Counts = Record<string, number>;
type DiagDots = Record<string, Dots>;   // by sub-page id

function securityCounts(snap: Snapshot): Counts {
  const n: Counts = { "security-wazuh": wazuhToWatch(snap.data.services_status) };
  for (const f of securityFindings(snap)) { const id = AREA_PAGE[f.area]; if (id) n[id] = (n[id] ?? 0) + 1; }
  return n;
}

/** What is left to do to complete the discovery (admins only: its list is theirs), told to the menu */
function DiscoveryTodo({ onTodo }: Readonly<{ onTodo: (n: number) => void }>) {
  const [disc] = useDiscoveries();
  const todo = disc?.todo ?? 0;
  useEffect(() => onTodo(todo), [todo, onTodo]);
  return null;
}

/** How many new services wait to be kept or paused (admins only), told to the menu: read again after each collection */
function FreshTodo({ generated, onTodo }: Readonly<{ generated?: string; onTodo: (n: number) => void }>) {
  useEffect(() => {
    read<{ items: unknown[] }>("services/new").then((d) => onTodo(d.items.length)).catch(() => undefined);
  }, [generated, onTodo]);
  return null;
}

/** Entries whose number is a plain total (grey), not something to do (yellow) */
const TOTALS = new Set(["services-all", "services-installed"]);

/** How many services and installed programs there are, for the grey number of their menu entries */
function totalCounts(snap: Snapshot): Counts {
  const installed = (snap.health?.hosts ?? []).reduce((n, h) => n + (h.reachable && h.tools?.available ? h.tools.items.length : 0), 0);
  return { "services-all": figures(snap.data.hosts).total, "services-installed": installed };
}

function CountChip({ id, n }: Readonly<{ id: string; n?: number }>) {
  if (!n) return null;
  const tone = TOTALS.has(id) ? "bg-line/60 text-muted" : "bg-warn/20 text-warn";
  return <span className={`ml-auto grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold leading-none ${tone}`}>{n}</span>;
}

const levelText = (b: Level) => (b === "crit" ? tx("problème à regarder") : tx("à surveiller"));
const ROW = "flex w-full items-center gap-2.5 rounded-lg text-sm font-semibold no-underline transition-colors";
const rowTone = (on: boolean) => (on ? "bg-link/15 text-txt ring-1 ring-link/50" : "text-muted hover:bg-card hover:text-txt");

const SHOWN = 8;   // alerts listed in the dot's tooltip, then « and N more »

/** The heading of a dot's tooltip: how many alerts, and what they are */
function dotHeading(level: Level, n: number): string {
  if (level === "warn") return tx("{0} à surveiller", n);
  return n > 1 ? tx("{0} problèmes à regarder", n) : tx("{0} problème à regarder", n);
}

/** The tooltip of a dot: how many and what, the alerts behind it (as the home page words them, machines and services in bold), then what a click does */
function dotTip(level: Level, why: string[] = []): string {
  const lines = why.slice(0, SHOWN).map((t) => `• ${tipText(t)}`);
  if (why.length > SHOWN) lines.push(tx("… et {0} autres", why.length - SHOWN));
  return [dotHeading(level, why.length), ...lines, tipAction(tx("Cliquer pour voir les éléments concernés"))].join("\n");
}

function Dot({ level, item, why, onBadge }: Readonly<{ level: Level; item: NavItem; why: string[]; onBadge: (item: NavItem) => void }>) {
  return (
    <button type="button" onClick={() => onBadge(item)} aria-label={level === "crit" ? tx("Voir les problèmes") : tx("Voir ce qui est à surveiller")}
      title={dotTip(level, why)} data-tip-large className="grid h-6 w-6 place-items-center rounded-full hover:bg-bg">
      <span className={`h-2.5 w-2.5 rounded-full ${LEVEL_BG[level]}`} />
    </button>
  );
}

/** The dots of an entry, red then yellow, right-aligned left of the chevrons: the yellow one stays visible beside a red one */
function Badge({ dots, item, onBadge }: Readonly<{ dots: Dots; item: NavItem; onBadge: (item: NavItem) => void }>) {
  return (
    <span className="absolute right-8 top-1/2 flex -translate-y-1/2">
      {(["crit", "warn"] as const).map((l) => (dots[l]?.length ? <Dot key={l} level={l} item={item} why={dots[l]} onBadge={onBadge} /> : null))}
    </span>
  );
}

/** The dots of a Diagnostic, red then yellow, each with its troubles in its tooltip; no button of their own: the line they sit on opens the page */
function LineDots({ dots }: Readonly<{ dots?: Dots }>) {
  if (!worst(dots)) return null;
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1.5">
      {(["crit", "warn"] as const).map((l) => (dots?.[l]?.length
        ? <span key={l} title={dotTip(l, dots[l])} data-tip-large className={`h-2.5 w-2.5 rounded-full ${LEVEL_BG[l]}`}><span className="sr-only">{dotHeading(l, dots[l].length)}</span></span>
        : null))}
    </span>
  );
}

/** A group of pages (« Vue », « Réglages ») opens its first page but is never lit as the open one */
function subTone(group: boolean, on: boolean): string {
  if (!group) return rowTone(on);
  return on ? "text-txt hover:bg-card" : "text-muted hover:bg-card hover:text-txt";
}

/** The sub-pages of an entry, a level deeper for the views of a sub-page (« Vue » › UniFi…): all shown */
function SubLinks({ subs, active, depth, counts, diag, onNavigate, inPanel }: Readonly<{ subs: NavItem[]; active: string; depth: number; counts: Counts; diag: DiagDots; onNavigate: () => void; inPanel?: boolean }>) {
  const pad = ["pl-3", "pl-8"];   // in the sidebar the list is itself shifted right of the group's bar (see NavEntry), so its frame starts off the line
  return (
    <>
      {subs.map((x) => {
        const on = x.subs ? leaves(x).some((y) => y.id === active) : x.id === active;
        const inner = <><x.icon size={15} strokeWidth={1.75} aria-hidden className="shrink-0" />{x.label}<CountChip id={x.id} n={counts[x.id]} /><LineDots dots={diag[x.id]} /></>;
        const look = `${ROW} py-1.5 pr-3 text-[13px] ${pad[Math.min(depth, 1)]} ${subTone(!!x.subs, on)}`;
        return (
          <div key={x.id} className="flex flex-col gap-0.5">
            {/* « Vue », « Réglages »: a heading over its pages, always shown open, that opens the first one shown (« To watch » may be left out) */}
            <a role={inPanel ? "menuitem" : undefined} href={`#${x.subs ? leaves(x)[0].hash : x.hash}`} onClick={onNavigate} aria-current={on && !x.subs ? "page" : undefined} className={look}>{inner}</a>
            {x.subs && <SubLinks subs={x.subs} active={active} depth={depth + 1} counts={counts} diag={diag} onNavigate={onNavigate} inPanel={inPanel} />}
          </div>
        );
      })}
    </>
  );
}

/** Against the icon: downwards from its top, or upwards from its bottom in the lower half of the screen (never cut by the bottom edge) */
const flyoutPlace = (at: DOMRect) => (at.top > innerHeight / 2 ? { bottom: innerHeight - at.bottom, left: at.right } : { top: at.top, left: at.right });

/** The sub-pages of a folded entry, in a panel against its icon (fixed: the menu's scrolling box would clip it) */
function Flyout({ item, active, at, counts, diag, onNavigate }: Readonly<{ item: NavItem; active: string; at: DOMRect; counts: Counts; diag: DiagDots; onNavigate: () => void }>) {
  return (
    <div role="menu" aria-label={item.label} style={flyoutPlace(at)} className="fixed z-50 pl-2">
      <div className="w-56 rounded-xl border border-line bg-card p-1.5 shadow-2xl">
        <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-widest text-dim">{item.label}</p>
        <SubLinks subs={item.subs!} active={active} depth={0} counts={counts} diag={diag} onNavigate={onNavigate} inPanel />
      </div>
    </div>
  );
}

/** The panel of a folded entry with sub-pages: opened on hover or on a click (Profile → Appearance), closed by Escape, a click elsewhere or the focus leaving */
function useFlyoutPanel(flies: boolean) {
  const mode = useFlyout();
  const box = useRef<HTMLDivElement>(null);
  const [fly, setFly] = useState<DOMRect | null>(null);
  const show = () => setFly(box.current?.getBoundingClientRect() ?? null);
  const hide = () => setFly(null);
  useEffect(() => {
    if (!fly) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setFly(null); };
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setFly(null); };
    addEventListener("keydown", key);
    addEventListener("mousedown", away);
    return () => { removeEventListener("keydown", key); removeEventListener("mousedown", away); };
  }, [fly]);
  const blur = (e: FocusEvent) => { if (!box.current?.contains(e.relatedTarget as Node)) setFly(null); };
  const onShow = mode === "hover" ? show : undefined;
  const bind = flies ? { onMouseEnter: onShow, onMouseLeave: hide, onFocus: onShow, onBlur: blur } : {};
  const toggle = () => (fly ? hide() : show());
  return { box, fly, hide, toggle, byClick: flies && mode === "click", bind };
}

/** The link of an entry: its icon, and its name when the menu is unfolded (folded: the name and the dot's meaning for screen readers) */
function EntryLink({ item, open, soft, narrow, flies, flown, badge, two, counts, onClick }: Readonly<{
  item: NavItem; open: boolean; soft: boolean; narrow: boolean; flies: boolean; flown: boolean; badge?: Level; two: boolean; counts: Counts; onClick: (e: MouseEvent) => void;
}>) {
  const named = badge ? [item.label, levelText(badge)].join(", ") : item.label;
  let room = "";   // room for the dots and the chevron
  if (!narrow && two) room = "pr-[5.5rem]";
  else if (!narrow && (badge || item.subs)) room = "pr-16";
  const Icon = item.icon;
  return (
    <a href={`#${item.hash}`} onClick={onClick} aria-current={open && !item.subs ? "page" : undefined} title={narrow ? item.label : undefined}
      aria-label={narrow ? named : undefined} aria-haspopup={flies ? "menu" : undefined} aria-expanded={flies ? flown : undefined}
      className={`${ROW} py-2 ${narrow ? "justify-center" : "px-3"} ${room} ${soft && open ? "bg-link/10 text-txt" : rowTone(open)}`}>
      <Icon size={17} strokeWidth={1.75} aria-hidden className="shrink-0" />
      {!narrow && <span className="truncate">{item.label}</span>}
      {!narrow && !item.subs && <CountChip id={item.id} n={counts[item.id]} />}
    </a>
  );
}

/** The chevron that opens or closes the sub-pages of a category */
function FoldButton({ expanded, onToggle }: Readonly<{ expanded: boolean; onToggle: () => void }>) {
  const label = expanded ? tx("Replier") : tx("Déplier");
  return (
    <button type="button" onClick={onToggle} aria-expanded={expanded} aria-label={label} title={label}
      className="absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-dim hover:bg-bg hover:text-txt">
      <ChevronRight size={14} aria-hidden className={`transition-transform ${expanded ? "rotate-90" : ""}`} />
    </button>
  );
}

function NavEntry({ item, active, narrow, dots, counts, diag, picked, onPick, onNavigate, onBadge }: Readonly<{
  item: NavItem; active: string; narrow: boolean; dots?: Dots; counts: Counts; diag: DiagDots; onNavigate: () => void; onBadge: (item: NavItem) => void;
  picked: string | null; onPick: (id: string) => void;   // the category opened by hand (one at a time), null: the one of the open page
}>) {
  const flies = narrow && !!item.subs;   // folded, with sub-pages: they open in a panel
  const panel = useFlyoutPanel(flies);
  const open = leaves(item).some((x) => x.id === active);
  const expanded = picked === null ? open : picked === item.id;
  const category = !narrow && !!item.subs;
  const badge = worst(dots), two = !!(dots?.crit?.length && dots?.warn?.length);
  const click = (e: MouseEvent) => {
    if (panel.byClick) { e.preventDefault(); panel.toggle(); return; }
    if (category) onPick(item.id);   // a category: its name opens its main page and unfolds it (only the chevron folds), the link does the rest
    panel.hide();
    onNavigate();
  };
  return (
    <div ref={panel.box} {...panel.bind} className="relative">
      {category && expanded && <span aria-hidden className="pointer-events-none absolute bottom-1 left-0 top-1 w-[3px] rounded-full bg-link/60" />}{/* the bar that shows the whole open block, group and sub-pages */}
      <span className="relative flex">
        <EntryLink item={item} open={open} soft={category && expanded} narrow={narrow} flies={flies} flown={!!panel.fly} badge={badge} two={two} counts={counts} onClick={click} />
        {badge && narrow && <span aria-hidden className={`pointer-events-none absolute right-2 top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-bg2 ${LEVEL_BG[badge]}`} />}
        {dots && badge && !narrow && <Badge dots={dots} item={item} onBadge={onBadge} />}
        {category && <FoldButton expanded={expanded} onToggle={() => onPick(expanded ? "" : item.id)} />}
      </span>
      {category && expanded && (
        <div className="ml-4 mt-1 flex flex-col gap-0.5"><SubLinks subs={item.subs!} active={active} depth={0} counts={counts} diag={diag} onNavigate={onNavigate} /></div>
      )}
      {panel.fly && <Flyout item={item} active={active} at={panel.fly} counts={counts} diag={diag} onNavigate={() => { panel.hide(); onNavigate(); }} />}
    </div>
  );
}

const GROUPS_KEY = "ms.nav.groups";
type Folds = Record<string, boolean>;
const FOLDED_AT_FIRST: Folds = { collect: true, admin: true };   // seldom opened: folded, the menu fits a usual screen without scrolling

/** The groups folded or not: the choices kept by this browser over the first state */
function savedFolds(): Folds {
  try {
    return { ...FOLDED_AT_FIRST, ...(JSON.parse(localStorage.getItem(GROUPS_KEY) ?? "{}") as Folds) };
  } catch { return FOLDED_AT_FIRST; }
}

/** Which groups are open: the ones not folded, and the one of the page being read (`active`), until it is folded by hand */
function useGroupFolds(groups: NavGroup[], active: string) {
  const here = groups.find((g) => g.items.some((i) => leaves(i).some((x) => x.id === active)))?.id ?? "";
  const [folds, setFolds] = useState(savedFolds);
  const [reading, setReading] = useState(here);
  useEffect(() => setReading(here), [here, active]);
  const isOpen = (id: string) => id === reading || !folds[id];
  const toggle = (id: string) => {
    const next = { ...folds, [id]: isOpen(id) };
    if (id === reading) setReading("");
    setFolds(next);
    try { localStorage.setItem(GROUPS_KEY, JSON.stringify(next)); } catch { /* storage refused: the choice lasts this visit */ }
  };
  return { isOpen, toggle };
}

/** The title of a group, on a band across the menu, told apart from the pages under it: a click folds or unfolds them; folded, it carries their dots;
 *  `tight`: the group above is folded, the two bands touch (their shared border drawn once, over the gap of the list) */
function GroupTitle({ label, open, tight, levels, onToggle }: Readonly<{ label: string; open: boolean; tight: boolean; levels: Level[]; onToggle: () => void }>) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} title={open ? tx("Replier") : tx("Déplier")}
      className={`nav-group -mx-1 flex items-center gap-2 border-y border-line bg-line/50 px-3 py-1.5 text-left text-xs font-bold uppercase tracking-wider text-txt hover:bg-line ${tight ? "-mt-[3px]" : "mt-4"} ${open ? "mb-1" : ""}`}>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!open && levels.map((l) => <span key={l} className={`relative h-2.5 w-2.5 shrink-0 rounded-full ${LEVEL_BG[l]}`}><span className="sr-only">{levelText(l)}</span></span>)}
      <ChevronRight size={14} aria-hidden className={`shrink-0 text-muted transition-transform ${open ? "rotate-90" : ""}`} />
    </button>
  );
}

/** Today's date and time, the full date on hover; menu folded: the time alone */
function Clock({ narrow }: Readonly<{ narrow: boolean }>) {
  const [now, setNow] = useState(Date.now);
  usePoll(useCallback(() => setNow(Date.now()), []), 5_000, false);
  return <time dateTime={new Date(now).toISOString()} title={longDay(now)} className={`whitespace-nowrap tabular-nums ${narrow ? "text-[11px]" : "text-xs"}`}>{narrow ? hm(now) : dateTime(now)}</time>;
}

const FOOT_ICON = "grid h-7 w-7 place-items-center rounded-md hover:bg-card hover:text-link";

/** The foot of the menu: the help on the left, the date and time, then the published version (it opens Application › Informations) beside GitHub on the
 *  notes of that version (the project when it is unknown) */
function MenuFoot({ version, narrow, onNavigate }: Readonly<{ version: string; narrow: boolean; onNavigate: () => void }>) {
  const release = releaseOf(version), github = release ? tx("Notes de cette version sur GitHub") : tx("Projet sur GitHub");
  return (
    <div className={`flex shrink-0 items-center border-t border-line py-2 text-dim ${narrow ? "flex-col gap-1" : "justify-between gap-2 px-2"}`}>
      <a href="#help" onClick={onNavigate} title={tx("Aide")} aria-label={tx("Aide")} className={FOOT_ICON}><CircleHelp size={16} aria-hidden /></a>
      <Clock narrow={narrow} />
      <span className={`flex shrink-0 items-center ${narrow ? "flex-col gap-1" : "gap-0.5"}`}>
        {version && <a href="#about" onClick={onNavigate} title={`${tx("Informations")} · ${version}`} className={`whitespace-nowrap rounded-md font-mono font-semibold no-underline hover:text-link ${narrow ? "text-[10px]" : "text-xs"}`}>{version}</a>}
        <a href={release?.url ?? GITHUB} target="_blank" rel="noopener noreferrer" title={github} aria-label={github} className={FOOT_ICON}><GithubIcon size={16} aria-hidden /></a>
      </span>
    </div>
  );
}

/** Folds the menu to icons, or back: a small arrow on its right edge, under the logo; the whole edge can be clicked, and lights up under the mouse */
function EdgeToggle({ collapsed, label, onToggle }: Readonly<{ collapsed: boolean; label: string; onToggle: () => void }>) {
  const Arrow = collapsed ? ChevronRight : ChevronLeft;
  return (
    <button type="button" onClick={onToggle} aria-label={label} title={label} className="group absolute inset-y-0 left-full w-2 outline-none">
      <span aria-hidden className="absolute inset-y-0 -left-px w-0.5 transition-colors group-hover:bg-link/70 group-focus-visible:bg-link/70" />
      <span aria-hidden className="absolute -left-3 top-[50px] grid h-6 w-6 place-items-center rounded-full border border-line bg-card text-muted shadow transition-colors group-hover:border-link group-hover:text-txt group-focus-visible:border-link group-focus-visible:text-txt">
        <Arrow size={14} aria-hidden />
      </span>
    </button>
  );
}

export function Sidebar({ snap, badges, onNavigate, onBadge, mobileOpen, onClose }: Readonly<{
  snap: Snapshot; badges: Partial<Record<string, Dots>>; onNavigate: () => void; onBadge: (item: NavItem) => void; mobileOpen: boolean; onClose: () => void;   // badges: by menu entry id, the alerts behind its red and yellow dots
}>) {
  const [collapsed, setCollapsed] = useState(savedCollapsed);
  const route = useRoute();
  const groups = navGroups(snap);   // no « To watch » sub-pages any more: the dot opens the page on its alerts
  const active = activeNav(route, groups);
  const [picked, setPicked] = useState<string | null>(null);   // one category open at a time: the one opened by hand, else the one of the open page
  useEffect(() => setPicked(null), [active]);   // a page opened: only its category stays open
  const folds = useGroupFolds(groups, active);
  const narrow = collapsed && !mobileOpen;   // the phone drawer always shows the names
  const [todo, setTodo] = useState(0), [fresh, setFresh] = useState(0);
  const security = useMemo(() => securityCounts(snap), [snap]);
  const counts = useMemo(() => ({ ...totalCounts(snap), ...security, ...dnsCounts(snap), discovery: todo, "services-fresh": fresh }), [security, snap, todo, fresh]);   // what the discovery asks for, on Data sources › Discovery; the new services to decide on
  const toggle = () => setCollapsed((c) => {
    try { localStorage.setItem(KEY, c ? "0" : "1"); } catch { /* storage refused: the choice lasts this visit */ }
    return !c;
  });
  const diag = useDiagnosticDots(snap);
  const logo = useHeaderLogo();
  const toggleLabel = collapsed ? tx("Déplier le menu") : tx("Réduire le menu");
  const published = isRelease(snap.me.version) ? snap.me.version : snap.me.released;
  const version = published ? appVersion(`v${published.replace(/^v/, "")}`) : "";   // the published version; development and branch images keep their own in the header, with their git state
  const place = mobileOpen ? "fixed inset-y-0 left-0 z-50 flex shadow-2xl" : "sticky top-0 z-20 hidden md:flex";
  const settings = groups.filter((g) => g.zone === "app");   // what sets the app, apart from what it shows: none for an account that is not admin
  const drawGroup = (g: NavGroup, n: number, list: NavGroup[]) => (
    <div key={g.id} className="flex flex-col gap-0.5">
      {narrow
        ? <span aria-hidden className="mx-auto my-2.5 h-0.5 w-9 rounded-full bg-muted/50" />
        : <GroupTitle label={g.label} open={folds.isOpen(g.id)} tight={n > 0 && !folds.isOpen(list[n - 1].id)} onToggle={() => folds.toggle(g.id)}
          levels={(["crit", "warn"] as const).filter((l) => g.items.some((i) => badges[i.id]?.[l]?.length))} />}
      {(narrow || folds.isOpen(g.id)) && g.items.map((i) => (
        <NavEntry key={i.id} item={i} active={active} narrow={narrow} dots={badges[i.id]} counts={counts} diag={diag}
          picked={picked} onPick={setPicked} onNavigate={onNavigate} onBadge={onBadge} />
      ))}
    </div>
  );
  return (
    <>
      {snap.me.role === "admin" && <><DiscoveryTodo onTodo={setTodo} /><FreshTodo generated={snap.data.generated} onTodo={setFresh} /></>}
      {mobileOpen && <button type="button" aria-label={tx("Fermer le menu")} onClick={onClose} className="fixed inset-0 z-40 bg-black/50 md:hidden" />}
      <nav aria-label={tx("Menu principal")} className={`${place} h-screen shrink-0 flex-col border-r border-line bg-bg2 ${narrow ? "w-16 px-2" : "w-60 px-3"}`}>
        <a href="#home" onClick={onNavigate} title={tx("Accueil")} className={`flex shrink-0 items-center gap-2.5 border-b border-line py-4 text-xl font-bold tracking-tight text-txt no-underline ${narrow ? "justify-center" : "px-2"}`}>
          <img src={`${import.meta.env.BASE_URL}${HEADER_LOGOS.find((l) => l.id === logo)!.file}`} alt="" width={30} height={30} className="shrink-0" />
          {narrow ? <span className="sr-only">{tx("MyServices")}</span> : tx("MyServices")}
        </a>
        <div className={`flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto ${narrow ? "-mx-2 px-2" : "-mx-3 px-3"} pb-4`}>
          {groups.filter((g) => !g.zone).map((g, n, list) => drawGroup(g, n, list))}
          <span aria-hidden className="min-h-4 flex-1" />{/* pushes the settings to the bottom of the menu when the groups leave room (folded) */}
          {settings.length > 0 && (
            <section aria-label={tx("Réglages application")} className={`zone-app flex shrink-0 flex-col gap-0.5 pb-2 ${narrow ? "-mx-2 px-2" : "-mx-3 px-3"}`}>
              {!narrow && <p className="flex items-center gap-2 whitespace-nowrap px-2 pt-3 text-sm font-bold text-txt"><Settings size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-link" />{tx("Réglages application")}</p>}
              {settings.map((g, n, list) => drawGroup(g, n, list))}
            </section>
          )}
        </div>
        <MenuFoot version={version} narrow={narrow} onNavigate={onNavigate} />
        {!mobileOpen && <EdgeToggle collapsed={collapsed} label={toggleLabel} onToggle={toggle} />}
      </nav>
    </>
  );
}
