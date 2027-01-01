// Services › System binaries (#services/installed), on the common page frame: programs put on the machines outside apt and Docker (curl | bash, a downloaded binary), their version against the
// latest stable release of their repository and, for the ones that run all the time, whether their service runs. Read by each machine's agent or
// over SSH (msv/collect/installed.py); nothing is ever updated from here: the official command is given, to run by hand.
import type { RowGroup } from "../lib/rowGroups";
import { BellOff, EyeOff, Package, Plus, RotateCcw, Server } from "lucide-react";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { Snapshot } from "../api";
import type { GithubStatus, Host } from "../types";
import { Copyable } from "../components/form";
import { GroupBlocks } from "../components/GroupBlocks";
import { HeadTags } from "../components/HeadTags";
import { InfoNote } from "../components/InfoNote";
import { LetterAvatar } from "../components/LetterAvatar";
import { Dot } from "../components/marks";
import { Overlay } from "../components/Overlay";
import { HeadChip, ListCard, useListFilters } from "../components/ListFilters";
import { PageFrame, type Issue } from "../components/PageFrame";
import { PageHead } from "../components/PageHead";
import { RereadButton } from "../components/Reread";
import { StatTile } from "../components/StatTile";
import { Badge, ChipButton, type Tone } from "../components/ui";
import { toolIcon } from "../lib/appIcons";
import { useFilter, useSort, type Facet, type Selected } from "../lib/filter";
import { input, linkBtn, quiet, type Note } from "../lib/forms";
import { plural, tx } from "../lib/i18n";
import { addLine, askedText, ownerFix, versionKey, githubNote, setToolPref, toolRows, toolText, unreadMachines, useToolPrefs, useToolRefresh, type RunState, type ToolRow, type ToolState } from "../lib/installedTools";
import { hubPage } from "../lib/hubAgents";
import { sinceText } from "../lib/last24h";
import { useStoredFlag } from "../lib/storedFlag";
import { byMachine, byProgram, urgency, type Program } from "../lib/toolGroups";

export const STATE: Record<ToolState, [Tone, string]> = {
  err: ["bad", tx("en erreur")], maj: ["warn", tx("MAJ disponible")], absent: ["off", tx("absent")],
  owner: ["off", tx("non lu")], unknown: ["off", tx("sans release")], ok: ["ok", tx("à jour")],
};
const STATE_TIP: Partial<Record<ToolState, string>> = {
  err: tx("La commande de version n'a rien donné de lisible en 3 s : outil cassé, ou option de version à corriger"),
  absent: tx("Listé dans /etc/myservices-agent/tools mais absent de la machine"),
  owner: tx("Non lancé : un autre compte que root peut modifier ce fichier"),
  unknown: tx("Aucune release stable publiée sur GitHub pour ce dépôt (ou dépôt inconnu)"),
};
export const RUN: Record<Exclude<RunState, null>, [Tone, string]> = {
  active: ["ok", tx("en marche")], failed: ["bad", tx("en échec")], stopped: ["bad", tx("arrêté")], disabled: ["off", tx("désactivé")], absent: ["off", tx("pas de service")],
};
type Filter = "maj" | "ok" | "down" | "err";
const FILTERS: [Filter, string, (r: ToolRow) => boolean][] = [
  ["maj", tx("MAJ disponible"), (r) => r.shown === "maj"], ["ok", tx("À jour"), (r) => r.shown === "ok"],
  ["down", tx("Arrêtés"), (r) => r.down], ["err", tx("Absents ou en erreur"), (r) => r.shown === "err" || r.shown === "absent"],
];
const AGENT = "agent";
const KINDS: [string, string][] = [["outil", tx("Outils")], ["continu", tx("En continu")], [AGENT, tx("Agents de service")]];
const kindOk = (r: ToolRow, kind: string): boolean => (kind === AGENT ? Boolean(r.hub) : r.kind === kind);
const NOTES_PATH = "/releases";
const REFRESH_TIP = tx("Relire maintenant les logiciels installés, sans attendre leurs 6 h : en SSH en une minute environ, par l'agent à son prochain relevé (15 min au plus)");
type Ask = (machine: string | null) => Promise<{ ok: boolean; text: string }>;

function StateBadge({ r }: Readonly<{ r: ToolRow }>) {
  const [tone, label] = STATE[r.shown];
  return <Badge tone={tone} title={STATE_TIP[r.shown]}>{r.ignored ? tx("ignorée") : label}</Badge>;
}

const hubName = (r: ToolRow) => r.hub_label ?? r.hub ?? "";

/** The service an agent works for (PatchMon, Beszel…), as a label; a link to its page when that service is followed */
function HubTag({ r, hosts }: Readonly<{ r: ToolRow; hosts: Host[] }>) {
  if (!r.hub) return null;
  const page = hubPage(r.hub, r.hub_connector, hosts), tag = <Badge tone="info">{hubName(r)}</Badge>;
  return page ? <a href={page} className="hover:brightness-125" title={tx("Ouvrir la page de {0}", hubName(r))}>{tag}</a> : tag;
}

/** Said only when the service does not run: stopped, failed or switched off */
function RunBadge({ r }: Readonly<{ r: ToolRow }>) {
  if (!r.down && r.unit_state !== "disabled") return null;
  const [tone, label] = RUN[r.unit_state!];
  return <Badge tone={tone} outline title={r.unit ?? undefined}>{label}</Badge>;
}

/** The logo of a program, else its first letter */
function ToolLogo({ r, size }: Readonly<{ r: ToolRow; size: number }>) {
  const src = toolIcon(r);
  return src ? <img src={src} alt="" className="shrink-0 object-contain" style={{ width: size, height: size }} /> : <LetterAvatar domain={r.label} size={size} />;
}

/** Notifications off, or hidden */
const PrefMarks = ({ r }: Readonly<{ r: ToolRow }>) => <>{r.muted && <BellOff size={12} className="text-dim" aria-label={tx("notifications coupées")} />}{r.hidden && <EyeOff size={12} className="text-dim" aria-label={tx("masqué")} />}</>;

/** A program: its logo, its name, and under it the service it is the agent of or `under` */
function Name({ r, hosts, marks, under }: Readonly<{ r: ToolRow; hosts: Host[]; marks?: ReactNode; under?: ReactNode }>) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <ToolLogo r={r} size={22} />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 whitespace-nowrap font-semibold"><span className="truncate" title={r.label}>{r.label}</span>{marks}</span>
        {r.hub && <span className="flex items-center gap-1.5 whitespace-nowrap text-xs text-muted">{tx("Agent de")} <HubTag r={r} hosts={hosts} /></span>}
        {under}
      </span>
    </span>
  );
}

type Pick = (id: string) => void;
const sheetTip = (r: ToolRow) => tx("Ouvrir la fiche de {0}", tx("{0} sur {1}", r.label, r.machine));
const VERSION_COLOR: Partial<Record<ToolState, string>> = { maj: "text-warn", err: "text-bad" };

/** One machine of a program, with its version when they differ; a click opens the sheet */
function MachineTag({ r, version, pick }: Readonly<{ r: ToolRow; version: boolean; pick: Pick }>) {
  return (
    <button type="button" onClick={() => pick(r.id)} title={sheetTip(r)} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-bg2 px-2 py-0.5 text-xs font-semibold hover:border-link hover:text-link ${r.hidden ? "opacity-60" : ""}`}>
      <Dot tone={r.down ? "bad" : STATE[r.shown][0]} />{r.machine}{version && <span className={`font-mono font-normal ${VERSION_COLOR[r.shown] ?? "text-muted"}`}>{r.version ?? "-"}</span>}<RunBadge r={r} /><PrefMarks r={r} />
    </button>
  );
}

/** The states of a program over its machines: what is not up to date, with how many; « up to date » when they all are */
function ProgramState({ rows }: Readonly<{ rows: ToolRow[] }>) {
  if (rows.length === 1) return <StateBadge r={rows[0]} />;
  const late = [...new Set(rows.map((r) => r.shown))].filter((s) => s !== "ok");
  if (!late.length) return <Badge tone="ok">{STATE.ok[1]}</Badge>;
  return <span className="flex flex-wrap gap-1.5">{late.map((s) => <Badge key={s} tone={STATE[s][0]} title={STATE_TIP[s]}>{STATE[s][1]} · {rows.filter((r) => r.shown === s).length}</Badge>)}</span>;
}

const programKey = (p: Program, k: string): string | number => {
  switch (k) {
    case "latest": return versionKey(p.latest[0]);
    case "machines": return p.rows.length;
    case "state": return urgency(p.rows[0]);   // its rows start with the one to look at first
    default: return p.label.toLowerCase();
  }
};

/** One line per program: its latest version, then each machine that has it */
function ProgramTable({ rows, hosts, pick }: Readonly<{ rows: ToolRow[]; hosts: Host[]; pick: Pick }>) {
  const programs = useMemo(() => byProgram(rows), [rows]), { sorted, ...sort } = useSort(programs, programKey, "state");
  const cells = (p: Program): ReactNode[] => [
    <Name key="n" r={p.rows[0]} hosts={hosts} />,
    <span key="l" className="font-mono text-muted">{p.latest.join(" / ") || "-"}</span>,
    <span key="m" className="flex flex-wrap items-center gap-1.5">{p.version && <span className={`mr-1 whitespace-nowrap font-mono ${VERSION_COLOR[p.rows[0].shown] ?? ""}`}>{p.version}</span>}{p.rows.map((r) => <MachineTag key={r.id} r={r} version={!p.version} pick={pick} />)}</span>,
    <ProgramState key="s" rows={p.rows} />,
  ];
  return <GroupBlocks rows={sorted} groups={null} keyOf={(p) => p.key} cells={cells} sort={sort} minWidth="min-w-[860px]"
    cols={[{ k: "label", label: tx("Logiciel"), width: "w-[24%]" }, { k: "latest", label: tx("Dernière"), width: "w-[13%]" }, { k: "machines", label: tx("Installé") }, { k: "state", label: tx("État"), width: "w-[19%]" }]} />;
}

const toolKey = (r: ToolRow, k: string): string | number => {
  switch (k) {
    case "version": return versionKey(r.version);
    case "latest": return versionKey(r.latest);
    case "state": return urgency(r);
    default: return r.label.toLowerCase();
  }
};

/** Next to the name of a machine: how many programs, and when they were last read */
const aboutMachine = (d: RowGroup<ToolRow>): ReactNode => (
  <><Badge tone="off">{plural(d.rows.length, "logiciel", "logiciels")}</Badge>{d.rows[0].readAt && <span className="whitespace-nowrap text-xs text-muted">{tx("Relu")} {sinceText(Date.parse(d.rows[0].readAt), Date.now())}</span>}</>
);

/** The programs of each machine, in its own block: what to update once connected to it */
function MachineTable({ rows, hosts, pick }: Readonly<{ rows: ToolRow[]; hosts: Host[]; pick: Pick }>) {
  const { sorted, ...sort } = useSort(rows, toolKey, "state");
  const cells = (r: ToolRow): ReactNode[] => [
    <div key="n" className={r.hidden ? "opacity-60" : ""}>
      <Name r={r} hosts={hosts} marks={<PrefMarks r={r} />} under={<button type="button" onClick={() => pick(r.id)} title={sheetTip(r)} className="block max-w-full truncate font-mono text-xs text-dim hover:text-link">{r.path}</button>} />
    </div>,
    <span key="v" className={`font-mono ${VERSION_COLOR[r.shown] ?? ""}`}>{r.version ?? "-"}</span>, <span key="l" className="font-mono text-muted">{r.latest ?? "-"}</span>,
    <span key="s" className="flex flex-wrap gap-1.5"><StateBadge r={r} /><RunBadge r={r} /></span>,
  ];
  return <GroupBlocks rows={sorted} groups={byMachine(sorted)} icon={Server} keyOf={(r) => r.id} cells={cells} sort={sort} minWidth="min-w-[760px]"
    cols={[{ k: "label", label: tx("Logiciel") }, { k: "version", label: tx("Installé"), width: "w-[17%]" }, { k: "latest", label: tx("Dernière"), width: "w-[17%]" }, { k: "state", label: tx("État"), width: "w-[24%]" }]}
    about={aboutMachine} />;
}

/** What to look at, one line per kind: stopped, missing or failing, an update to install; each filters the list */
export function toolIssues(rows: ToolRow[], show: (f: Filter) => void): Issue[] {
  const line = (key: Filter, sev: Issue["sev"], title: (n: number) => string): Issue[] => {
    const test = FILTERS.find(([k]) => k === key)![2], list = rows.filter((r) => !r.hidden && !r.muted && test(r));
    return list.length ? [{ key, sev, title: title(list.length), detail: list.map((r) => tx("{0} sur {1}", r.label, r.machine)).join(", "), open: () => show(key) }] : [];
  };
  return [...line("down", "bad", (n) => plural(n, "logiciel arrêté", "logiciels arrêtés")), ...line("err", "warn", (n) => plural(n, "absent ou en erreur", "absents ou en erreur")),
    ...line("maj", "warn", (n) => plural(n, "mise à jour disponible", "mises à jour disponibles"))];
}

const FIGURE_TONE: Record<Filter, "ok" | "warn" | "bad"> = { maj: "warn", ok: "ok", down: "bad", err: "warn" };

/** One row's sheet: versions, why, the update command to copy, and the admin's choices */
function ToolSheet({ r, hosts, admin, ask, onClose }: Readonly<{ r: ToolRow; hosts: Host[]; admin: boolean; ask: Ask; onClose: () => void }>) {
  const notes = r.latest_url || (r.repo ? `https://github.com/${r.repo}${NOTES_PATH}` : "");
  const line = (k: string, v: ReactNode) => <><dt className="whitespace-nowrap text-muted">{k}</dt><dd className="m-0 min-w-0">{v}</dd></>;
  const runLabel = r.unit_state ? RUN[r.unit_state][1] : "-";
  const runText = r.unit ? `${runLabel} (${r.unit})` : tx("outil lancé à la main, pas de service");
  const fix = r.version ? null : ownerFix(r);
  return (
    <Overlay title={<><ToolLogo r={r} size={18} />{tx("{0} sur {1}", r.label, r.machine)}<StateBadge r={r} /></>} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-3">
        <dl className="m-0 grid grid-cols-[10.5rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
          {line(tx("Chemin"), <span className="block truncate font-mono" title={r.path}>{r.path}</span>)}
          {line(tx("Version installée"), <span><span className="font-mono">{r.version ?? "-"}</span>{r.version_from === "hub" && <span className="text-muted"> · {tx("annoncée par {0}", r.hub_label ?? r.hub ?? "")}</span>}</span>)}
          {r.latest_from === "hub"
            ? line(tx("Version du serveur"), <span><span className="font-mono">{r.latest ?? "-"}</span><span className="text-muted"> · {r.hub_label}</span></span>)
            : line(tx("Dernière stable"), <span><span className="font-mono">{r.latest ?? "-"}</span>{r.repo && <span className="text-muted"> · {r.repo}</span>}</span>)}
          {r.hub && line(tx("Agent de"), <HubTag r={r} hosts={hosts} />)}
          {line(tx("Marche"), runText)}
          {r.readAt && line(tx("Relu"), sinceText(Date.parse(r.readAt), Date.now()))}
          {r.read === "as" && line(tx("Lu"), tx("sous le compte propriétaire du fichier, jamais en root"))}
          {r.raw && line(tx("Sortie lue"), <span className="block truncate font-mono text-xs text-muted" title={r.raw}>{r.raw}</span>)}
          {notes && line(tx("Notes de version"), <a href={notes} target="_blank" rel="noopener" className={linkBtn}>{tx("Ouvrir sur GitHub")}</a>)}
        </dl>
        {fix ? <div className="flex flex-col gap-1.5"><InfoNote tone="warn">{fix.text}</InfoNote>{fix.cmd && <><span className="text-sm">{tx("À lancer en root sur {0}, puis « Relire » :", r.machine)}</span><Copyable text={fix.cmd} oneLine /></>}</div>
          : STATE_TIP[r.shown] && <InfoNote>{STATE_TIP[r.shown]}</InfoNote>}
        {r.note && <InfoNote tone="warn">{r.note}</InfoNote>}
        {r.update && <div className="flex flex-col gap-1.5"><span className="text-sm">{tx("Commande de mise à jour, à lancer soi-même sur {0} :", r.machine)}</span><Copyable text={r.update} oneLine /></div>}
        {admin && <div className="flex flex-wrap gap-2">
          <RereadButton label={tx("Relire {0}", r.machine)} tip={REFRESH_TIP} run={() => ask(r.machine)} />
          {r.shown === "maj" && <button type="button" className={quiet} onClick={() => void setToolPref("ignored", r.id, true, r.latest ?? "", r.label)}>{tx("Ignorer la version {0}", r.latest ?? "")}</button>}
          {r.ignored && <button type="button" className={quiet} onClick={() => void setToolPref("ignored", r.id, false, "", r.label)}><RotateCcw size={14} aria-hidden />{tx("Ne plus ignorer")}</button>}
          <button type="button" className={quiet} onClick={() => void setToolPref("muted", r.key, !r.muted, "", r.label)}>{r.muted ? tx("Rétablir ses notifications") : tx("Couper ses notifications")}</button>
          <button type="button" className={quiet} onClick={() => void setToolPref("hidden", r.id, !r.hidden, "", r.label)}>{r.hidden ? tx("Afficher de nouveau") : tx("Masquer sur cette machine")}</button>
        </div>}
      </div>
    </Overlay>
  );
}

/** A program outside the catalog: the line to add on the machine itself (the agent never takes an order from the server) */
function AddTool({ onClose }: Readonly<{ onClose: () => void }>) {
  const [f, setF] = useState({ name: "", path: "", repo: "", arg: "--version", unit: "" });
  const field = (k: keyof typeof f, label: string, placeholder: string) => (
    <label className="flex flex-col gap-1 text-xs text-muted">{label}
      <input className={`${input} font-mono`} value={f[k]} placeholder={placeholder} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  return (
    <Overlay title={<><Plus size={18} aria-hidden />{tx("Ajouter un outil hors catalogue")}</>} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-3">
        <InfoNote>{tx("L'agent n'obéit jamais au serveur : l'ajout se fait sur la machine, avec la commande ci-dessous. L'agent le lit à son prochain relevé des logiciels (6 h au plus, ou aussitôt avec « Relire maintenant »).")}</InfoNote>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {field("name", tx("Nom"), "websocat")}{field("path", tx("Chemin"), "/usr/local/bin/websocat")}
          {field("repo", tx("Dépôt GitHub"), "vi/websocat")}{field("arg", tx("Option de version"), "--version")}
          {field("unit", tx("Service systemd (si en continu)"), "")}
        </div>
        <span className="text-sm">{tx("À coller sur la machine :")}</span>
        <Copyable text={addLine(f)} oneLine />
      </div>
    </Overlay>
  );
}

const FACETS: Facet<ToolRow>[] = [
  { key: "state", label: tx("État"), get: (r) => FILTERS.filter(([, , test]) => test(r)).map(([k]) => k), name: (v) => FILTERS.find(([k]) => k === v)?.[1] ?? v, order: ["down", "err", "maj", "ok"], tone: (v) => FIGURE_TONE[v as Filter] },
  { key: "kind", label: tx("Type"), get: (r) => KINDS.filter(([k]) => kindOk(r, k)).map(([k]) => k), name: (v) => KINDS.find(([k]) => k === v)?.[1] ?? v, order: KINDS.map(([k]) => k) },
  { key: "machine", label: tx("Machine"), get: (r) => r.machine },
];

/** The filters of the list: state, type, machine, the hidden rows on demand, the switched-off ones left out on demand */
function useToolFilters(all: ToolRow[]) {
  const [showHidden, setShowHidden] = useState(false), [noDisabled, setNoDisabled] = useStoredFlag("myservices.tools.noDisabled", false);
  const base = useMemo(() => all.filter((r) => (showHidden || !r.hidden) && !(noDisabled && r.unit_state === "disabled")), [all, showHidden, noDisabled]);
  const f = useFilter(base, FACETS, toolText);
  const nDisabled = all.filter((r) => (showHidden || !r.hidden) && r.unit_state === "disabled").length, nHidden = all.filter((r) => r.hidden).length;
  const without = tx("Sans les désactivés"), [machines, setMachines] = useStoredFlag("myservices.tools.byMachine", false);
  const aside = <>
    <ChipButton on={!machines} mark={<Package size={14} aria-hidden />} label={tx("Par logiciel")} title={tx("Une ligne par logiciel, avec les machines où il est installé")} onClick={() => setMachines(false)} />
    <ChipButton on={machines} mark={<Server size={14} aria-hidden />} label={tx("Par machine")} title={tx("Les logiciels de chaque machine, pour tout y mettre à jour")} onClick={() => setMachines(true)} />
  </>;
  const filters = useListFilters(f, { placeholder: tx("Chercher un logiciel (nom, chemin, dépôt, machine…)"), menus: ["machine"], pinned: ["kind"], aside, optionsLabel: tx("Affichage"),
    options: [
      ...(nDisabled > 0 || noDisabled ? [{ id: "disabled", label: without, on: noDisabled, count: nDisabled, toggle: () => setNoDisabled(!noDisabled) }] : []),
      ...(nHidden > 0 ? [{ id: "hidden", label: tx("Masqués"), on: showHidden, count: nHidden, toggle: () => setShowHidden(!showHidden) }] : []),
    ],
    extra: noDisabled && <HeadChip label={without} onRemove={() => setNoDisabled(false)} /> });
  return { f, filters, showHidden, View: machines ? MachineTable : ProgramTable };
}

/** What is left of the GitHub quota, which gives the latest releases; the whole sentence on hover */
function GithubTile({ g, note }: Readonly<{ g: GithubStatus; note: { text: string; tone?: "warn" } }>) {
  const left = g.remaining != null && g.limit != null ? `${g.remaining}/${g.limit}` : "-";
  return <StatTile n={left} label={tx("Requêtes GitHub restantes")} sub={g.token ? tx("avec jeton, par heure") : tx("sans jeton, par heure")} hint={note.text} tone={note.tone} />;
}

export function ServicesInstalled({ snap }: Readonly<{ snap: Snapshot }>) {
  const prefs = useToolPrefs(), admin = snap.me.role === "admin";
  const all = useMemo(() => toolRows(snap.health, prefs), [snap.health, prefs]);
  const { f, filters, showHidden, View } = useToolFilters(all);
  const [picked, setPicked] = useState(""), [adding, setAdding] = useState(false), [note, setNote] = useState<Note>(null);
  const refresh = useToolRefresh();
  const pending = refresh.state?.readings.filter((x) => x.pending) ?? [];
  const scope = f.sel.machine?.length === 1 ? f.sel.machine[0] : null;
  const unread = unreadMachines(snap.health);
  const github = githubNote(snap.health?.tools_github);
  const pick = useCallback((id: string) => setPicked(id), []);
  const sel = all.find((r) => r.id === picked);
  const kept = all.filter((r) => showHidden || !r.hidden);   // the figures count the whole page, whatever is typed in the search
  const distinct = (of: (r: ToolRow) => string) => new Set(kept.map(of)).size;
  const alone = (k: Filter) => Object.keys(f.sel).length === 1 && f.sel.state?.length === 1 && f.sel.state[0] === k;
  const only = (sel: Selected) => { f.setQuery(""); f.setSel(sel); }, show = (k: Filter) => only({ state: [k] });
  const empty = all.length ? tx("Aucun logiciel pour ce filtre.") : tx("Aucun logiciel installé à la main n'a encore été relevé.");
  const head = <PageHead icon={Package} title={tx("Binaires système")} tags={<HeadTags counts={[plural(distinct((r) => r.key), "logiciel", "logiciels"), plural(distinct((r) => r.hostId), "machine", "machines")]} at={snap.health?.timestamp} />}
    actions={admin && <>
      <RereadButton label={scope ? tx("Relire {0}", scope) : tx("Relire maintenant")} tip={REFRESH_TIP} run={() => refresh.ask(scope)} onNote={setNote} />
      <button type="button" className={quiet} onClick={() => setAdding(true)}><Plus size={14} aria-hidden />{tx("Ajouter un outil")}</button>
    </>} />;
  const notes = (
    <>
      {note && !note.ok && <InfoNote tone="warn">{note.text}</InfoNote>}
      {pending.length > 0 && <InfoNote>{askedText(pending)}</InfoNote>}
      {github?.tone && <InfoNote tone={github.tone}>{github.text}</InfoNote>}   {/* a real trouble, with what to do; the quota alone is a figure */}
      {unread.length > 0 && <InfoNote tone="warn">{tx("Agent à mettre à jour (version 12 ou plus) pour lire ses logiciels : {0}.", unread.join(", "))}</InfoNote>}
    </>
  );
  const states = all.length > 0 && FILTERS.map(([k, label, test]) => {
    const n = kept.filter(test).length;
    return <StatTile key={k} n={n} label={label} tone={n || k === "ok" ? FIGURE_TONE[k] : undefined} pressed={alone(k)} onClick={n || alone(k) ? () => only(alone(k) ? {} : { state: [k] }) : undefined} />;
  });
  const figures = (all.length > 0 || github) && <>{states}{github && <GithubTile g={snap.health!.tools_github!} note={github} />}</>;
  return (
    <PageFrame head={head} issues={toolIssues(all, show)} look={notes} figures={figures}>
      <ListCard title={tx("Installations")} n={f.shown.length} tools={filters.tools} panel={filters.panel}>
        {f.shown.length ? <View rows={f.shown} hosts={snap.data.hosts} pick={pick} /> : <p className="px-4 py-3 text-sm text-dim">{empty}</p>}
      </ListCard>
      {sel && <ToolSheet r={sel} hosts={snap.data.hosts} admin={admin} ask={refresh.ask} onClose={() => setPicked("")} />}
      {adding && <AddTool onClose={() => setAdding(false)} />}
    </PageFrame>
  );
}
