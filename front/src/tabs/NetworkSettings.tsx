// The discovery: what MyServices finds by itself and what needs a click. Each part is shown with its subject (DiscoveryPart):
//   Data sources › Discovery: the state and the automatic mode, what to do, the other suggestions, those forgotten
//   Data sources › Discovery: the machines found by the network search; the apps recognised: Connectors › Found, to link
// No job setting here: the search frequency, networks and discreet mode live in Settings → Tasks and schedules, with every job.
// Neutral frames, never a coloured frame inside another: the colour stays in the badges.
import { Bell, EyeOff, Lightbulb, ListChecks, Pencil, Plug, Radar, RefreshCw, Search, Timer } from "lucide-react";
import { Fragment, useCallback, useState, type ReactNode } from "react";
import { LOGIN, LoginRequired, read, send } from "../api";
import type { Snapshot } from "../api";
import { NoteLine, Switch } from "../components/form";
import { Badge, Count, Dim, Loading, TITLE } from "../components/ui";
import { Action, MODE, MuteButton, Title, useDiscoveries, when, type DiscoveryItem } from "../components/DiscoveryCard";
import { NetworkStep } from "../components/NetworkStep";
import { unlinkedOf } from "../lib/devices";
import { dateTime } from "../lib/format";
import { reopenAssistant } from "../lib/assistant";
import { act, primary, quiet, type Note } from "../lib/forms";
import { NETSCAN_SETTING, pokeScan } from "../lib/scan";
import { usePoll } from "../lib/polling";
import { plural, tx } from "../lib/i18n";
import type { NetScan } from "../types";
import { InfoNote } from "../components/InfoNote";
import { ViewTabs, type TabDef } from "../components/ViewTabs";
import { useRoute } from "../lib/route";

interface NetSettings { every_h: number; default_h: number; max_h: number; fixed: boolean; nets: string[]; discreet: boolean; auto: boolean; ignored: { ip: string; name: string }[] }

const CARD = "rounded-2xl border border-line bg-card p-4";
const isTodo = (x: DiscoveryItem) => x.state === "todo" && x.id !== "hosts";
const byLabel = (a: DiscoveryItem, b: DiscoveryItem) => (a.app || a.title).localeCompare(b.app || b.title, undefined, { sensitivity: "base" }) || (a.machine?.name ?? "").localeCompare(b.machine?.name ?? "");

/** Section : titre avec icône et compteur, une phrase d'aide, le contenu ; `id` sert aux liens directs */
function Section({ id, icon, title, n, hint, right, children }: Readonly<{ id?: string; icon: ReactNode; title: string; n?: number; hint?: string; right?: ReactNode; children: ReactNode }>) {
  return (
    <section id={id} className={`${CARD} ${TITLE} scroll-mt-20`} aria-label={title}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="flex items-center gap-2 font-bold">{icon}{title}{n !== undefined && <Count n={n} />}</h2>
        {right && <span className="ml-auto flex flex-wrap items-center gap-2">{right}</span>}
      </div>
      {hint && <InfoNote className="mt-1">{hint}</InfoNote>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Une découverte en ligne : titre, note, dernière / prochaine fois, puis ses boutons */
function Row({ x, reload, machines }: Readonly<{ x: DiscoveryItem; reload: () => void; machines: Snapshot["data"]["machine_list"] }>) {
  const m = MODE[x.mode];
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-bg2 text-muted" title={m.hint}><m.Icon size={15} aria-hidden /></span>
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-2"><Title x={x} machines={machines} /></div>
        <p className="mt-0.5 text-sm text-muted">{x.what}</p>
        {(x.note || x.last || x.next) && (
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-dim">
            {x.note && <span>{x.note}</span>}{when(x.last) && <span>{tx("dernière fois")} {when(x.last)}</span>}{when(x.next) && <span>{tx("prochaine")} {when(x.next)}</span>}
          </p>
        )}
      </div>
      {(x.action || x.mutable) && <div className="flex flex-wrap items-center gap-1.5">{x.action && <Action a={x.action} reload={reload} />}<MuteButton x={x} reload={reload} /></div>}
    </li>
  );
}


/** The parts of the discovery, each shown with its subject: the machines found in Data sources › Discovery, the mode, the other
 *  suggestions and those forgotten in Data sources › Discovery; the apps (to activate, stopped, forgotten) are Connectors › Detected to link */
type DiscoveryPart = "mode" | "hosts" | "suggestions" | "forgotten";
/** Where an old #settings/network/<part> address now lives: the apps in Connectors, the rest on Discovery */
export const discoveryMoved = (hash: string): string => (hash.split("/")[2] === "services" ? "settings/connectors/detected" : "settings/discovery");

type DiscoveryView = "devices" | "suggestions";
const VIEWS: readonly TabDef<DiscoveryView>[] = [["devices", tx("Appareils trouvés"), Radar], ["suggestions", tx("Mode et suggestions"), Lightbulb]];
const PARTS: Record<DiscoveryView, DiscoveryPart[]> = { devices: ["hosts"], suggestions: ["mode", "suggestions", "forgotten"] };
/** The tab of an address: the devices found for #settings/discovery; any deeper one (/suggestions, a reminder's own link) the other tab */
export const discoveryView = (route: string): DiscoveryView => (route.split("/")[2] ? "suggestions" : "devices");

/** Data sources › Discovery */
export function Discovery({ snap }: Readonly<{ snap: Snapshot }>) {
  const view = discoveryView(useRoute()), [disc] = useDiscoveries();
  const todo = (disc?.items ?? []).filter(isTodo).length;
  return (
    <div className="flex flex-col gap-4">
      <ViewTabs label={tx("Découverte")} views={VIEWS} view={view} marks={todo ? { suggestions: <Count n={todo} tone="warn" /> } : {}}
        onPick={(v) => { location.hash = v === "devices" ? "#settings/discovery" : "#settings/discovery/suggestions"; }} />
      <NetworkSettings snap={snap} parts={PARTS[view]} />
    </div>
  );
}

/** The state of the network search: running, turned off, waiting for its first pass, or its rhythm; a click opens the setting */
function SearchState({ running, everyH, last }: Readonly<{ running: boolean; everyH: number; last: number | null }>) {
  if (running) return <Badge tone="info"><RefreshCw size={11} className="mr-1 inline animate-spin" aria-hidden />{tx("en cours")}</Badge>;
  const waiting = everyH > 0 && !last;
  const look = waiting ? <Badge tone="info">{tx("première recherche dans la minute")}</Badge> : <Badge tone="ok">{tx("toutes les {0} h", everyH)}<Pencil size={11} aria-hidden /></Badge>;
  return (
    <a href={NETSCAN_SETTING} className="rounded-md no-underline hover:brightness-125" title={tx("Changer la fréquence de la recherche")}>
      {everyH === 0 ? <Badge tone="off">{tx("automatique coupée")}<Pencil size={11} aria-hidden /></Badge> : look}
    </a>
  );
}

function NetworkSettings({ snap, parts }: Readonly<{ snap: Snapshot; parts: DiscoveryPart[] }>) {
  const [disc, reloadDisc] = useDiscoveries();
  const [cfg, setCfg] = useState<NetSettings | null>(null), [scan, setScan] = useState<NetScan | null>(null);
  const [note, setNote] = useState<Note>(null), [error, setError] = useState("");
  const load = useCallback(() => {
    Promise.all([read<NetSettings>("network/settings"), read<NetScan>("network/scan")])
      .then(([c, s]) => { setCfg(c); setScan(s); setError(""); })
      .catch((e) => (e instanceof LoginRequired ? location.replace(LOGIN) : setError(String(e.message || e))));
  }, []);
  const running = scan?.phase === "ping" || scan?.phase === "identify";
  usePoll(load, running ? 10_000 : 60_000);   // 10 s seulement pour suivre une recherche en cours
  const [searchNote, setSearchNote] = useState<Note>(null);   // shown under the search line, next to its button
  const scanNow = () => act(async () => { await send("POST", "network/scan"); pokeScan(); }, tx("recherche lancée"), setSearchNote).then(() => load());
  if (!cfg || !scan) return <Loading error={error} />;

  const items = disc?.items ?? [];
  const todo = items.filter(isTodo).sort(byLabel);
  const apps = items.filter((x) => x.state === "suggest" && x.id.startsWith("connector:") && x.running !== false).sort(byLabel);
  const others = items.filter((x) => x.state === "suggest" && !x.id.startsWith("connector:") && x.id !== "hosts").sort(byLabel);
  const forgotten = items.filter((x) => x.muted).sort(byLabel);   // « Forget »: out of every list above, back with « Recall »
  // put aside, one frame by category: stopped containers, forgotten apps, other forgotten suggestions
  const forgotOthers = forgotten.filter((x) => !x.id.startsWith("connector:"));   // the apps forgotten are in Connectors › Detected to link

  const last = scan.ended ? scan.ended * 1000 : null;
  const next = last && cfg.every_h ? last + cfg.every_h * 3_600_000 : null;
  const saveAuto = (on: boolean) => act(() => send("PUT", "network/settings", { auto: on }), on ? tx("mode automatique activé") : tx("mode manuel : rien n'est plus ajouté tout seul"), setNote)
    .then((ok) => { if (ok) { load(); reloadDisc(); } });

  const pages: Record<DiscoveryPart, ReactNode> = {
      // 1. En-tête : l'état, le mode, la recherche réseau
      mode: <>
      <section className={`${CARD} ${TITLE}`} aria-label={tx("Découverte")}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="flex items-center gap-2 text-lg font-bold"><Radar size={18} aria-hidden />{tx("Découverte")}</h2>
          {todo.length ? <Badge tone="warn">{plural(todo.length, "chose à faire", "choses à faire")}</Badge> : <Badge tone="ok">{tx("rien d'obligatoire à faire")}</Badge>}
          {others.length > 0 && <Badge tone="info">{plural(others.length, "suggestion facultative", "suggestions facultatives")}</Badge>}
          <span className="ml-auto flex items-center gap-2 text-sm font-semibold">{tx("Mode automatique")}<Switch on={cfg.auto} onChange={(on) => void saveAuto(on)} label={tx("Mode automatique")} /></span>
        </div>
        {/* what the mode does by itself, then what is always left to do by hand */}
        <div className="mt-2 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <b className="text-txt">{cfg.auto ? tx("Automatique") : tx("Manuel")}</b>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
              {(cfg.auto
                ? [tx("Après chaque recherche, ajout des machines avec SSH, une appli reconnue ou un service utile"), tx("Activation du SSH dès que la clé fonctionne"),
                  tx("Une machine retirée manuellement n'est plus réajoutée")]
                : [tx("Rien n'est ajouté ni activé tout seul"), tx("Vous choisissez les machines trouvées"), tx("La recherche réseau garde sa fréquence")]
              ).map((t) => <li key={t}>{t}</li>)}
            </ul>
          </div>
          <div>
            <b className="text-txt">{tx("À faire vous-même")}</b>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
              {[tx("Autoriser la clé SSH"), tx("Fournir un jeton aux connecteurs"), tx("Installer l'agent Windows")].map((t) => <li key={t}>{t}</li>)}
            </ul>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-line/60 pt-3">
          {apps.length > 0 && <a href="#settings/connectors/detected" className={`${primary} no-underline`} title={tx("Ouvre Connecteurs › Détectés à relier")}><Plug size={14} aria-hidden />{plural(apps.length, "appli à activer", "applis à activer")}</a>}
          <button type="button" className={quiet} onClick={reopenAssistant} title={tx("Rouvre l'assistant : au début s'il est fini, sinon sur l'étape en attente")}><ListChecks size={14} aria-hidden />{tx("Revoir l'assistant de démarrage")}</button>
        </div>
        <NoteLine note={note} />
      </section>

      {/* 2. À faire */}
      {todo.length > 0 && (
        <Section icon={<Bell size={16} className="text-warn" aria-hidden />} title={tx("À faire")} n={todo.length} hint={tx("Nécessaire : sans ça, MyServices ne voit pas tout.")}>
          <ul className="flex flex-col divide-y divide-line/60">{todo.map((x) => <Row key={x.id} x={x} reload={reloadDisc} machines={snap.data.machine_list} />)}</ul>
        </Section>
      )}
      </>,

      // 3. Machines sur le réseau
      hosts: <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-card px-3 py-2 text-sm">
          <Search size={15} className="text-muted" aria-hidden /><b>{tx("Recherche sur le réseau")}</b>
          <SearchState running={running} everyH={cfg.every_h} last={last} />
          {last ? <span className="text-dim">{tx("dernière :")} {dateTime(last)} · {plural(scan.found.length, "appareil")}</span> : <Dim>{tx("aucune recherche faite")}</Dim>}
          {next && !running && <span className="text-dim">{tx("prochaine à partir de {0}", dateTime(next))}</span>}
          <span className="ml-auto flex flex-wrap gap-2">
            <button type="button" className={primary} disabled={running} onClick={() => void scanNow()}>
              {last ? <><RefreshCw size={14} aria-hidden />{tx("Relancer la recherche")}</> : <><Search size={14} aria-hidden />{tx("Chercher maintenant")}</>}</button>
            <a href={NETSCAN_SETTING} className={`${quiet} no-underline`} title={tx("Fréquence, réseaux à parcourir et mode discret : dans Tâches et horaires")}><Timer size={14} aria-hidden />{tx("Réglages de la recherche")}</a>
          </span>
        </div>
        <NoteLine note={searchNote} />
        <NetworkStep net={scan} reload={load} machines={snap.data.machine_list} connected={snap.data.services_status ?? []} unlinked={unlinkedOf(snap)} hidden={cfg.ignored} />
      </div>,

      // 4. Applis à activer : only those that run (stopped and forgotten ones are put aside, below)
      // 5. Autres suggestions
      suggestions: (
        <Section id="net-backups" icon={<Lightbulb size={16} aria-hidden />} title={tx("Autres suggestions")} n={others.length}>
          {others.length ? <ul className="flex flex-col divide-y divide-line/60">{others.map((x) => <Row key={x.id} x={x} reload={reloadDisc} machines={snap.data.machine_list} />)}</ul> : <Dim>{tx("Rien ici pour l'instant.")}</Dim>}
        </Section>
      ),

      // 6. Other suggestions forgotten (the apps forgotten are in Connectors › Detected to link, with their « Recall »)
      forgotten: forgotOthers.length > 0 && (
        <Section id="net-forgotten" icon={<EyeOff size={16} className="text-muted" aria-hidden />} title={tx("Suggestions oubliées")} n={forgotOthers.length}
          hint={tx("plus rappelées dans la cloche ni sur l'accueil ; « Rappeler » les fait revenir")}>
          <ul className="flex flex-col divide-y divide-line/60">{forgotOthers.map((x) => <Row key={x.id} x={x} reload={reloadDisc} machines={snap.data.machine_list} />)}</ul>
        </Section>
      ),
  };

  return <div className="flex flex-col gap-4">{parts.map((p) => <Fragment key={p}>{pages[p]}</Fragment>)}</div>;
}
