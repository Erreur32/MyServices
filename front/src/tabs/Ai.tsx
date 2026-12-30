// « IA et agents »: what the AI services contain (models, agents and their platforms, MCP servers, who talks to whom, GPUs), from the AI
// connectors and GpuViewR. No probe and no form of its own: the state is the one of Services, a service is declared in Services or
// Connectors, and every row leads to the page of its service. Every sub-page is on the common page frame; the first one is the Diagnostic:
// what to look at, the figures, one line per service. Four sub-pages of the side menu: #ai/overview, models, agents, gpu.
import { Bot, Cpu, Fan, Gauge, MemoryStick, Thermometer, Workflow, Zap } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import type { Snapshot } from "../api";
import { levelTone, shareTone } from "../lib/figureTones";
import { aiAlerts, aiCards, aiFigures, aiGpus, aiLinks, aiModels, GPU_FULL, memPct, type AiAlert, type AiCard, type AiLink, type AiRole, type GpuCard, type ModelRow } from "../lib/ai";
import type { GpuRead } from "../types";
import { appIcon } from "../lib/appIcons";
import { useSort } from "../lib/filter";
import { bytes } from "../lib/format";
import { plural, tx } from "../lib/i18n";
import { goTo, usePageView } from "../lib/route";
import { Badge, Dim, Empty, FilterSwitch, GradientFill, Pct, TableCard, Td, Th } from "../components/ui";
import { Dot } from "../components/marks";
import { LABEL_BAND } from "../components/DetailSection";
import { FoldPanel } from "../components/FoldPanel";
import { FamilyTable, familyIssues, issuesHere, ServiceName, StateCell, troubleKey } from "../components/FamilyCards";
import { FilterRow, NameCell, PageFrame } from "../components/PageFrame";
import { HeadTags } from "../components/HeadTags";
import { ConnectorsLink, PageHead } from "../components/PageHead";
import { InfoNote } from "../components/InfoNote";
import { HistoryTile, useAiHistory } from "../components/HistoryTile";
import { PeriodSwitch, usePeriod } from "../components/PeriodSwitch";
import type { Period, TilePoint } from "../lib/tileHistory";
import { linkBtn } from "../lib/forms";

const VIEWS = ["overview", "models", "agents", "gpu"] as const;
const ROLE: Record<AiRole, string> = { engine: tx("moteur"), agent: tx("agent"), interface: tx("interface"), mcp: "MCP", gpu: "GPU", other: tx("autre") };
const MIB = 2 ** 20;
const num = (n?: number | null) => (n == null ? "-" : new Intl.NumberFormat().format(n));

export function Ai({ snap, route }: Readonly<{ snap: Snapshot; route: string }>) {
  const view = usePageView(route, "ai", VIEWS, "overview");
  const cards = useMemo(() => aiCards(snap), [snap]);
  const models = useMemo(() => aiModels(snap, cards), [snap, cards]);
  const gpus = useMemo(() => aiGpus(snap), [snap]);
  const alerts = useMemo(() => aiAlerts(cards, gpus), [cards, gpus]);
  const admin = snap.me.role === "admin";
  const read = [...new Set(cards.filter((c) => !c.unread && c.conn?.ok).map((c) => c.conn!.label))];
  const unread = [...new Set(cards.filter((c) => c.unread).map((c) => c.title))];
  const machines = new Set(cards.map((c) => c.machine).filter(Boolean)).size;
  const [hours, setHours] = usePeriod();
  const head = <PageHead icon={Bot} title={tx("IA et agents")} tags={<HeadTags max={1} counts={[tx("{0} services", cards.length), tx("{0} machines", machines)]} sources={read} others={unread} at={snap.data.generated} />}
    actions={<>{admin && <ConnectorsLink category="IA" />}{cards.length > 0 && view === "overview" && <PeriodSwitch value={hours} onChange={setHours} />}</>} />;
  if (!cards.length) return <PageFrame head={head}><Empty>{tx("Aucun service IA pour l'instant : un service de catégorie « IA » dans Services, ou un connecteur IA, fait apparaître cette page.")}</Empty></PageFrame>;
  if (view === "models") return <Models head={head} rows={models} cards={cards} />;
  if (view === "agents") return <Agents head={head} snap={snap} cards={cards} alerts={alerts} />;
  if (view === "gpu") return <PageFrame head={head} issues={issuesHere(alerts, "#ai/gpu")}><Gpus gpus={gpus} models={models} /></PageFrame>;
  return (
    <PageFrame head={head} issues={familyIssues(alerts)} figures={<Figures snap={snap} cards={cards} models={models} gpus={gpus} hours={hours} />}>
      <FamilyTable title={tx("Services IA")} cards={cards} roles={ROLE} content={contentText} icon={Bot} admin={admin} />
    </PageFrame>
  );
}

/** The figures of the Diagnostic with their history, each opening the page behind it; a tile only for what is read */
function Figures({ snap, cards, models, gpus, hours }: Readonly<{ snap: Snapshot; cards: AiCard[]; models: ModelRow[]; gpus: GpuCard[]; hours: Period }>) {
  const fig = aiFigures(snap, cards), agentCards = cards.filter((c) => c.role === "agent").length;
  const engines = cards.filter((c) => c.role === "engine");
  const hist = useAiHistory(hours, snap.data.generated), now = Math.floor(Date.now() / 1000);
  const ratio = (p: TilePoint) => `${p[1]}/${p[2]}`, missing = (p: TilePoint) => p[2] - p[1], level = (p: TilePoint) => `${p[1]} %`;
  const powerTop = Math.max(fig.powerLimit ?? 0, ...(hist?.power ?? []).map((p) => p[1]), 1);
  const dash = (v: number | null, unit: string) => (v == null ? "-" : `${v} ${unit}`);
  const common = { hours, now } as const, gpu = { ...common, onClick: goTo("ai/gpu") } as const;
  return (
    <>
      {gpus.length > 0 && <>
        <HistoryTile n={dash(fig.gpu, "%")} label={tx("Charge GPU")} tone={levelTone(fig.gpu, GPU_FULL)} fact={tx("{0} GPU, lus par GpuViewR", gpus.length)} scale={100} kind="curve" points={hist?.gpu ?? null} {...gpu} figure={(p) => p[1]} fmt={level} goodHigh />
        <HistoryTile n={dash(fig.vram, "%")} label={tx("Mémoire GPU")} tone={levelTone(fig.vram, GPU_FULL)} scale={100} kind="curve" points={hist?.vram ?? null} {...gpu} figure={(p) => p[1]} fmt={level} goodHigh={false} />
        <HistoryTile n={dash(fig.temp, "°C")} label={tx("Température GPU")} tone={levelTone(fig.temp, 80)} fact={tx("la plus chaude")} scale={100} kind="curve" points={hist?.temp ?? null} {...gpu} figure={(p) => p[1]} fmt={(p) => `${p[1]} °C`} goodHigh={false} />
        <HistoryTile n={dash(fig.power, "W")} label={tx("Puissance")} fact={fig.powerLimit ? tx("limite {0} W", fig.powerLimit) : undefined} scale={powerTop} kind="curve" points={hist?.power ?? null} {...gpu} figure={(p) => p[1]} fmt={(p) => `${p[1]} W`} goodHigh={false} />
      </>}
      {(fig.engines > 0 || engines.length > 0) && <HistoryTile n={fig.engines ? `${fig.enginesUp}/${fig.engines}` : engines.length} label={tx("Moteurs en ligne")} tone={shareTone(fig.enginesUp, fig.engines)}
        fact={[...new Set(engines.map((e) => e.title))].join(", ") || tx("aucun")} kind="strip" points={hist?.engines ?? null} {...common} figure={missing} fmt={(p) => plural(missing(p), "moteur hors ligne", "moteurs hors ligne")} goodHigh />}
      {(fig.models > 0 || models.length > 0) && <HistoryTile n={fig.models ? `${fig.modelsLoaded}/${fig.models}` : models.length} label={tx("Modèles chargés")} fact={tx("en mémoire, sur {0} modèles", models.length)} dips={false} kind="curve" points={hist?.models ?? null} {...common} onClick={goTo("ai/models")} figure={(p) => p[1]} fmt={ratio} goodHigh />}
      {(fig.platforms > 0 || agentCards > 0) && <HistoryTile n={fig.platforms ? `${fig.platformsUp}/${fig.platforms}` : agentCards} label={tx("Agents")} tone={fig.platforms && fig.platformsUp < fig.platforms ? "warn" : undefined}
        fact={fig.platforms ? tx("plateformes connectées") : undefined} kind="strip" points={hist?.agents ?? null} {...common} onClick={goTo("ai/agents")} figure={missing} fmt={(p) => plural(missing(p), "plateforme déconnectée", "plateformes déconnectées")} goodHigh />}
      {fig.ram != null && <HistoryTile n={`${fig.ram} %`} label={tx("Mémoire de la machine IA")} tone={levelTone(fig.ram, GPU_FULL)} scale={100} kind="curve" points={hist?.ram ?? null} {...common} figure={(p) => p[1]} fmt={level} goodHigh={false} />}
    </>
  );
}

const PLATFORM_UP = "connected";

/** What an agent, an interface or an engine holds, by role: only what was read */
function roleText(c: AiCard): (string | false | undefined)[] {
  const ai = c.conn?.ai;
  switch (c.role) {
    case "engine": {
      const loaded = c.models.filter((m) => m.loaded).map((m) => m.name);
      return [plural(c.models.length, "modèle"), loaded.length ? tx("en mémoire : {0}", loaded.join(", ")) : tx("aucun en mémoire")];
    }
    case "agent": {
      const p = ai?.platforms ?? [];
      return [p.length > 0 && tx("{0}/{1} plateformes connectées", p.filter((x) => x.state === PLATFORM_UP).length, p.length), agentModel(c)];
    }
    case "interface":
      return [tx("{0} modèles proposés", c.models.length), !!ai?.uses?.length && tx("reliée à {0}", plural(ai.uses.length, "serveur"))];
    case "gpu":
      return (c.conn?.facts ?? []).slice(0, 2).map((f) => `${f.label} : ${f.value}`);
    default:
      return [];
  }
}

/** What a service holds, in one line */
function contentText(c: AiCard): string {
  if (c.unread) return tx("non lu");
  return [...roleText(c), c.partial && tx("lecture partielle")].filter(Boolean).join(" · ") || "-";
}

/** The model an agent says it uses */
function agentModel(c: AiCard): string | undefined {
  const use = c.conn?.ai?.uses?.find((u) => "model" in u);
  return use && "model" in use ? use.model : undefined;
}

type ModelFilter = { kind: "all" | "loaded" | "engine" | "machine"; value?: string };

function matchesFilter(m: ModelRow, f: ModelFilter): boolean {
  switch (f.kind) {
    case "all": return true;
    case "loaded": return !!m.loaded;
    case "engine": return m.engine === f.value;
    default: return m.machine === f.value;
  }
}

/** The sort key of a model for a column of the table: numbers for the sizes and the state, lower case text for the rest */
function modelKey(m: ModelRow, k: string): string | number {
  switch (k) {
    case "size": return m.size ?? -1;
    case "context": return m.context ?? -1;
    case "vram": return m.vram ?? -1;
    case "state": return Number(!m.loaded);
    case "name": return m.name.toLowerCase();
    case "engine": return m.engine.toLowerCase();
    case "machine": return (m.machine ?? "").toLowerCase();
    case "quant": return (m.quant ?? "").toLowerCase();
    case "family": return (m.family ?? "").toLowerCase();
    case "params": return (m.params ?? "").toLowerCase();
    default: return "";
  }
}

function modelSize(m: ModelRow): ReactNode {
  if (m.cloud) return <Dim>{tx("cloud")}</Dim>;
  return m.size ? bytes(m.size) : "-";
}

function modelState(m: ModelRow): string {
  if (m.cloud) return tx("sur ollama.com");
  return m.loaded ? tx("chargé") : tx("sur disque");
}

function Models({ head, rows, cards }: Readonly<{ head: ReactNode; rows: ModelRow[]; cards: AiCard[] }>) {
  const [f, setF] = useState<ModelFilter>({ kind: "all" });
  const [query, setQuery] = useState("");
  const shown = rows.filter((m) => matchesFilter(m, f) && m.name.toLowerCase().includes(query.trim().toLowerCase()));
  const sort = useSort(shown, modelKey, "name");
  const engines = [...new Set(rows.map((m) => m.engine))].sort((a, b) => a.localeCompare(b)), machines = [...new Set(rows.map((m) => m.machine).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));
  const unread = cards.filter((c) => c.unread && c.role === "engine").map((c) => c.title);
  const chip = (label: string, v: ModelFilter, count?: number) => {
    const on = f.kind === v.kind && f.value === v.value;
    return <FilterSwitch key={`${v.kind}${v.value ?? ""}`} on={on} label={label} count={count} onClick={() => setF(on ? { kind: "all" } : v)} />;
  };
  if (!rows.length) return <PageFrame head={head}><Empty>{tx("Aucun modèle lu : reliez un connecteur Ollama, llama.cpp ou « API compatible OpenAI » dans Connecteurs.")}</Empty></PageFrame>;
  return (
    <PageFrame head={head} filters={
      <FilterRow query={query} setQuery={setQuery} placeholder={tx("Chercher un modèle")} count={[shown.length, rows.length]}>
        {chip(tx("Tous"), { kind: "all" }, rows.length)}{chip(tx("Chargés"), { kind: "loaded" }, rows.filter((m) => m.loaded).length)}
        {engines.length > 1 && engines.map((e) => chip(e, { kind: "engine", value: e }))}
        {machines.length > 1 && machines.map((m) => chip(m, { kind: "machine", value: m }))}
        {unread.length > 0 && <span className="ml-auto"><Dim>{tx("{0} : non lus, absents du tableau", unread.join(", "))}</Dim></span>}
      </FilterRow>}>
      <div className="overflow-x-auto rounded-2xl border border-line bg-card">
        <table className="w-full border-collapse text-sm">
          <thead><tr>
            <Th k="name" sort={sort}>{tx("Modèle")}</Th><Th k="engine" sort={sort}>{tx("Moteur")}</Th><Th k="machine" sort={sort}>{tx("Machine")}</Th>
            <Th k="size" sort={sort} className="text-right">{tx("Taille")}</Th><Th k="quant" sort={sort}>{tx("Quantif.")}</Th><Th k="family" sort={sort}>{tx("Famille")}</Th>
            <Th k="params" sort={sort}>{tx("Paramètres")}</Th><Th k="context" sort={sort} className="text-right">{tx("Contexte")}</Th>
            <Th k="state" sort={sort}>{tx("État")}</Th><Th k="vram" sort={sort} className="text-right">{tx("Mémoire GPU")}</Th>
          </tr></thead>
          <tbody className="[&>tr]:border-b [&>tr]:border-line/60 [&>tr:nth-child(even)]:bg-bg/50">
            {sort.sorted.map((m) => (
              <tr key={`${m.card?.key ?? m.via}/${m.machine}/${m.name}`} className={m.card?.serviceHash ? "cursor-pointer hover:bg-bg2" : ""} onClick={() => { if (m.card?.serviceHash) location.hash = m.card.serviceHash; }}>
                <Td className="font-mono text-[13px]">{m.name}</Td>
                <Td>{m.engine}{m.via && <span className="ml-1.5"><Badge tone="off" outline title={tx("Vu en train de tourner par GpuViewR, sans connecteur pour ce moteur")}>{m.via}</Badge></span>}</Td>
                <Td>{m.machine ?? "-"}</Td>
                <Td className="text-right tabular-nums">{modelSize(m)}</Td>
                <Td>{m.quant ?? "-"}</Td><Td>{m.family ?? "-"}</Td><Td>{m.params ?? "-"}</Td>
                <Td className="text-right tabular-nums">{num(m.context)}</Td>
                <Td><span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Dot tone={m.loaded ? "ok" : "off"} />{modelState(m)}</span></Td>
                <Td className="text-right tabular-nums">{m.vram ? bytes(m.vram) : "-"}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Dim>{tx("Un clic sur une ligne ouvre la fiche du moteur dans Services. Un même modèle sur deux moteurs apparaît deux fois, une ligne par moteur.")}</Dim>
    </PageFrame>
  );
}

/** What a column of a table of services sorts on */
function cardKey(c: AiCard, k: string): string | number {
  switch (k) {
    case "state": return troubleKey(c.tone);
    case "machine": return (c.machine ?? "").toLowerCase();
    case "model": return (agentModel(c) ?? "").toLowerCase();
    case "sessions": return c.conn?.ai?.sessions ?? -1;
    case "port": return c.port ?? -1;
    default: return c.title.toLowerCase();
  }
}

const pageLink = (c: AiCard) => <span key="a" className="flex justify-end">{c.serviceHash && <a href={c.serviceHash} className={linkBtn}>{tx("Fiche")}</a>}</span>;

function Agents({ head, snap, cards, alerts }: Readonly<{ head: ReactNode; snap: Snapshot; cards: AiCard[]; alerts: AiAlert[] }>) {
  const links = useMemo(() => aiLinks(snap, cards), [snap, cards]);
  const partialUi = cards.filter((c) => c.role === "interface" && c.partial && !c.unread);
  return (
    <PageFrame head={head} issues={issuesHere(alerts, "#ai/agents")}>
      <AgentTable agents={cards.filter((c) => c.role === "agent")} />
      <McpTable rows={cards.filter((c) => c.role === "mcp")} />
      <LinkTable links={links} />
      <InfoNote tone={partialUi.length ? "warn" : "info"}>
        {partialUi.length ? tx("{0} : donnez la clé d'API d'un admin à son connecteur pour voir à quels serveurs de modèles et d'outils elle est reliée.", partialUi.map((c) => c.title).join(", "))
          : tx("Ces liens viennent des réglages lus (Open WebUI avec la clé d'un admin) ou du nom du modèle utilisé (« déduit »). Sans source, la ligne n'apparaît pas : MyServices ne devine rien d'autre.")}
      </InfoNote>
    </PageFrame>
  );
}

/** One line per agent: its state, the platforms it is connected to, its model, its open sessions */
function AgentTable({ agents }: Readonly<{ agents: AiCard[] }>) {
  const { sorted, ...sort } = useSort(agents, cardKey, "state");
  const cells = (a: AiCard): ReactNode[] => [
    <ServiceName key="n" c={a} icon={Bot} />, <StateCell key="s" tone={a.tone} text={a.state} />, <span key="m">{a.machine ?? "-"}</span>, <Platforms key="p" a={a} />,
    <span key="o" className="font-mono text-[13px]">{agentModel(a) ?? "-"}</span>, <span key="c" className="tabular-nums">{a.conn?.ai?.sessions ?? "-"}</span>, pageLink(a),
  ];
  return <TableCard title={tx("Agents")} tone="info" tableWidth="min-w-[960px]" zebra sort={sort}
    cols={[{ label: tx("Agent"), k: "name", className: "w-[17%]" }, { label: tx("État"), k: "state", className: "w-[13%]" }, { label: tx("Machine"), k: "machine", className: "w-[12%]" }, { label: tx("Plateformes") }, { label: tx("Modèle"), k: "model", className: "w-[17%]" }, { label: tx("Sessions"), k: "sessions", className: "w-28" }, { label: "", className: "w-24" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((a) => a.key)} />;
}

/** The platforms of an agent, one per line with its error, or why they are not read */
function Platforms({ a }: Readonly<{ a: AiCard }>) {
  if (a.unread) return <Dim>{tx("Contenu non lu : aucun connecteur ne lit cet agent.")}</Dim>;
  if (a.partial) return <Dim>{tx("Adresse de la passerelle : la version seulement. Donnez l'adresse du tableau de bord (port 19119) pour voir ses plateformes et son modèle.")}</Dim>;
  const platforms = a.conn?.ai?.platforms ?? [];
  if (!platforms.length) return <Dim>-</Dim>;
  return (
    <ul className="flex flex-col gap-1">
      {platforms.map((p) => {
        const up = p.state === PLATFORM_UP;
        return <li key={p.name} className="flex min-w-0 items-center gap-1.5"><Dot tone={up ? "ok" : "bad"} /><span className="shrink-0 font-mono text-[13px]">{p.name}</span>{!up && <span className="truncate text-muted" title={p.error ?? p.state}>{p.error ?? p.state}</span>}</li>;
      })}
    </ul>
  );
}

/** The MCP servers known to Services; the one of MyServices itself is told under the table */
function McpTable({ rows }: Readonly<{ rows: AiCard[] }>) {
  const { sorted, ...sort } = useSort(rows, cardKey, "state");
  const cells = (m: AiCard): ReactNode[] => [
    <ServiceName key="n" c={m} icon={Bot} />, <StateCell key="s" tone={m.tone} text={m.state} />, <span key="m">{m.machine ?? "-"}</span>, <span key="p" className="font-mono text-[13px]">{m.port ?? "-"}</span>, pageLink(m),
  ];
  return <TableCard title={tx("Serveurs MCP")} tone="info" tableWidth="min-w-[640px]" zebra sort={sort} empty={<Dim>{tx("Aucun autre serveur MCP dans Services.")}</Dim>}
    cols={[{ label: tx("Service"), k: "name" }, { label: tx("État"), k: "state", className: "w-[20%]" }, { label: tx("Machine"), k: "machine", className: "w-[22%]" }, { label: tx("Port"), k: "port", className: "w-28" }, { label: "", className: "w-24" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((m) => m.key)}
    footer={<span className="flex flex-wrap items-center gap-x-3 gap-y-1"><Workflow size={14} aria-hidden /><b>{tx("MCP de MyServices")}</b>{tx("Ses jetons se gèrent dans Comptes et accès.")}<a href="#settings/api" className={linkBtn}>{tx("Jetons API et MCP")}</a></span>} />;
}

/** What a column of « Qui parle à qui » sorts on */
function linkKey(l: AiLink, k: string): string {
  if (k === "to") return l.toLabel.toLowerCase();
  return (k === "via" ? l.via : l.from.title).toLowerCase();
}

function LinkTable({ links }: Readonly<{ links: AiLink[] }>) {
  const { sorted, ...sort } = useSort(links, linkKey, "from");
  const cells = (l: AiLink): ReactNode[] => [
    <LinkEnd key="f" card={l.from} title={l.from.title} sub={l.from.machine} />,
    <LinkEnd key="t" card={l.to} title={l.toLabel} sub={l.toSub} />,
    <span key="v" className="flex flex-wrap items-center gap-1.5"><span className="text-muted">{l.via}</span>{l.guess && <Badge tone="warn" outline title={tx("Relié par le nom du modèle : un autre serveur peut servir le même")}>{tx("déduit")}</Badge>}</span>,
  ];
  return <TableCard title={tx("Qui parle à qui")} tone="info" tableWidth="min-w-[640px]" zebra sort={sort} empty={<Dim>{tx("Aucun lien lu pour l'instant.")}</Dim>}
    cols={[{ label: tx("Service"), k: "from", className: "w-[30%]" }, { label: tx("Parle à"), k: "to", className: "w-[32%]" }, { label: tx("Connu par"), k: "via" }]}
    rows={sorted.map(cells)} rowKeys={sorted.map((l) => `${l.from.key}>${l.toLabel}>${l.via}`)} />;
}

/** One end of a link: its logo and name, opening its page when it is a service of MyServices */
function LinkEnd({ card, title, sub }: Readonly<{ card?: AiCard; title: string; sub?: string }>) {
  const body = <NameCell logo={appIcon([title, card?.engine ?? ""])} icon={Bot} name={title} sub={sub} />;
  return card?.serviceHash ? <a href={card.serviceHash} className="block text-txt no-underline hover:text-link">{body}</a> : body;
}

function Bar({ icon, label, pct, value }: Readonly<{ icon: ReactNode; label: string; pct: number | null; value: ReactNode }>) {
  if (pct == null && value == null) return null;
  return (
    <div className="grid grid-cols-[9.5rem_minmax(0,1fr)_8rem] text-sm">
      <span className={`flex items-center gap-1.5 ${LABEL_BAND} px-4 py-1.5 text-muted`}>{icon}{label}</span>
      <span className="ml-3 block h-2.5 self-center overflow-hidden rounded-full border border-line bg-bg2">{pct != null && <GradientFill pct={pct} />}</span>
      <span className="self-center pr-4 text-right tabular-nums">{value}</span>
    </div>
  );
}

function Gpus({ gpus, models }: Readonly<{ gpus: GpuCard[]; models: ModelRow[] }>) {
  if (!gpus.length) return <EngineVram models={models} />;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {gpus.map((c) => <GpuPanel key={c.key} c={c} />)}
    </div>
  );
}

/** What a column of the GPU memory of the engines sorts on */
function vramKey(m: ModelRow, k: string): string | number {
  if (k === "vram") return m.vram ?? -1;
  if (k === "engine") return m.engine.toLowerCase();
  return (k === "machine" ? m.machine ?? "" : m.name).toLowerCase();
}

/** Without GpuViewR: the GPU memory the engines give, model by model */
function EngineVram({ models }: Readonly<{ models: ModelRow[] }>) {
  const { sorted, ...sort } = useSort(models.filter((m) => m.vram && !m.via), vramKey, "vram", false);
  const cells = (m: ModelRow): ReactNode[] => [<span key="n" className="font-mono text-[13px]">{m.name}</span>, m.engine, m.machine ?? "-", <span key="v" className="tabular-nums">{bytes(m.vram)}</span>];
  return (
    <>
      <InfoNote>{tx("GpuViewR n'est pas relié : seule la mémoire GPU donnée par les moteurs, modèle par modèle, est connue. La température, le calcul et la puissance demandent GpuViewR.")}</InfoNote>
      {sorted.length ? <TableCard title={tx("Mémoire GPU")} tone="info" tableWidth="min-w-[560px]" zebra sort={sort}
        cols={[{ label: tx("Modèle"), k: "name" }, { label: tx("Moteur"), k: "engine", className: "w-[20%]" }, { label: tx("Machine"), k: "machine", className: "w-[20%]" }, { label: tx("Mémoire GPU"), k: "vram", className: "w-36" }]}
        rows={sorted.map(cells)} rowKeys={sorted.map((m) => `${m.card?.key}/${m.name}`)} />
        : <Empty>{tx("Aucun modèle chargé en mémoire GPU pour l'instant.")}</Empty>}
    </>
  );
}

const gpuFull = (pct: number | null) => pct != null && pct >= GPU_FULL;

function gpuDot(online: boolean, pct: number | null): "off" | "warn" | "ok" {
  if (!online) return "off";
  return gpuFull(pct) ? "warn" : "ok";
}

/** « 120 W », or « 120 / 250 W » when the limit is known */
function powerValue(g: GpuRead): string | null {
  if (g.power == null) return null;
  const limit = g.power_limit ? ` / ${Math.round(g.power_limit)}` : "";
  return `${Math.round(g.power)}${limit} W`;
}

const powerPct = (g: GpuRead): number | null => (g.power != null && g.power_limit ? (g.power / g.power_limit) * 100 : null);

/** The driver, the shared memory and the peaks of the last 24 h, those that were read */
function gpuNotes(g: GpuRead): string {
  const day = g.day ?? {};
  return [g.shared && tx("mémoire partagée (VRAM + mémoire système)"), g.driver && tx("pilote {0}", g.driver),
    day.temp_max != null && tx("24 h : {0} °C au plus", Math.round(day.temp_max)), day.util_max != null && tx("calcul {0} % au plus", Math.round(day.util_max))].filter(Boolean).join(" · ");
}

function GpuBars({ g, pct }: Readonly<{ g: GpuRead; pct: number | null }>) {
  const mem = g.mem_used == null ? null : `${bytes(g.mem_used * MIB)} / ${bytes((g.mem_total ?? 0) * MIB)}`;
  const util = g.util == null ? null : <Pct value={Math.round(g.util)} />;
  const tempPct = g.temp == null ? null : (g.temp / (g.temp_limit ?? 100)) * 100;
  const temp = g.temp == null ? null : <Pct value={Math.round(g.temp)} unit="°C" />;
  return (
    <>
      <Bar icon={<MemoryStick size={13} aria-hidden />} label={tx("Mémoire")} pct={pct} value={mem} />
      <Bar icon={<Gauge size={13} aria-hidden />} label={tx("Calcul")} pct={g.util ?? null} value={util} />
      <Bar icon={<Thermometer size={13} aria-hidden />} label={tx("Température")} pct={tempPct} value={temp} />
      <Bar icon={<Zap size={13} aria-hidden />} label={tx("Puissance")} pct={powerPct(g)} value={powerValue(g)} />
      {g.fan != null && <Bar icon={<Fan size={13} aria-hidden />} label={tx("Ventilateur")} pct={g.fan} value={<Pct value={Math.round(g.fan)} />} />}
    </>
  );
}

function GpuPanel({ c }: Readonly<{ c: GpuCard }>) {
  const { key, machine, online, gpu: g, processes } = c, pct = memPct(g);
  const total = g.mem_total ? ` · ${bytes(g.mem_total * MIB)}` : "";
  return (
    <FoldPanel id={`ai-gpu-${key}`} icon={Cpu} title={g.name ?? "GPU"} tone={gpuFull(pct) ? "warn" : "off"}
      extra={<><Dot tone={gpuDot(online, pct)} /><Dim>{machine}{total}</Dim></>}>
      <div className="flex flex-col gap-2">
        <div className="-mx-4 -mt-4 flex flex-col"><GpuBars g={g} pct={pct} /></div>
        <Dim>{gpuNotes(g)}</Dim>
        {processes.length > 0 && (
          <ul className="mt-1 flex flex-col border-t border-line/60 pt-2 text-sm [&>li:nth-child(even)]:bg-bg/50">
            {processes.map((p) => (
              <li key={`${p.name}/${p.model ?? ""}`} className="grid grid-cols-[minmax(0,1fr)_6rem] gap-4 rounded px-2 py-1">
                <span className="truncate">{p.name}{p.model && <span className="text-muted"> · {p.model}</span>}</span><span className="text-right tabular-nums">{bytes(p.mem_mb * MIB)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </FoldPanel>
  );
}
