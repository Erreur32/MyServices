// « Découvertes » : ce que MyServices cherche tout seul, ce qui demande un clic, et ce qui reste à faire (GET /discoveries).
// Liste complète en haut de Sources de données › Découverte ; rappel court sur l'accueil quand quelque chose est à faire.
import { DROP_PANEL, useDropdown } from "./Dropdown";
import { Bell, Check, ChevronRight, EyeOff, Hand, Lightbulb, Play, RefreshCw, Repeat, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { LOGIN, LoginRequired, read, send } from "../api";
import { dateTime } from "../lib/format";
import { act, button, primary, type Note } from "../lib/forms";
import { plural, tx } from "../lib/i18n";
import { onStream, streamConnected } from "../lib/stream";
import { openConnector } from "../lib/connectorPrefill";
import { pokeScan } from "../lib/scan";
import type { Machine } from "../types";
import { MachineIcon } from "./MachineIcon";
import { NoteLine } from "./form";
import { FOLD_HEADER, foldHeaderProps } from "../lib/foldHeader";

export interface DiscoveryItem {
  id: string; title: string; mode: "auto" | "first" | "manual"; what: string; last: number | null; next: number | null;
  app?: string | null; machine?: { ip: string; name: string } | null;  // appli trouvée et machine visée : titre mis en forme
  mutable?: boolean; muted?: boolean;  // rappel qu'on peut couper (et rétablir) ; coupé
  running?: boolean;                   // app to link: its container runs (false = stopped, shown apart)
  // state : todo = nécessaire , suggest = facultatif, ok / info = rien à faire
  state: "ok" | "todo" | "suggest" | "info"; note: string; action: { label: string; href?: string; run?: string; prefill?: { type: string; name: string; url: string } } | null;
}

// Un seul chargement partagé (cloche, accueil, menu Réglages, page Découverte) : une lecture toutes les 30 s quel que soit le nombre
// de composants qui l'affichent, à l'arrêt quand l'onglet est masqué.
let shared: { items: DiscoveryItem[]; muted?: string[]; todo: number; suggest: number } | null = null;
const listeners = new Set<(d: NonNullable<typeof shared>) => void>();
let timer: ReturnType<typeof setInterval> | undefined, inflight = false, again = false, offStream: (() => void) | undefined;
const loadShared = (force = true) => {
  if (inflight) { if (force) { again = true; } return; }   // asked during a read after a change: read once more when it ends, or the change is missed; a panel mounting meanwhile just waits
  inflight = true;
  read<NonNullable<typeof shared>>("discoveries")
    .then((d) => { shared = d; listeners.forEach((f) => f(d)); })
    .catch((e) => { if (e instanceof LoginRequired) location.replace(LOGIN); })
    .finally(() => { inflight = false; if (again) { again = false; loadShared(); } });
};

export function useDiscoveries() {
  const [d, setD] = useState(shared);
  useEffect(() => {
    listeners.add(setD);
    if (listeners.size === 1) {
      timer = setInterval(() => { if (!document.hidden && !streamConnected()) loadShared(false); }, 30_000);   // with the stream, the events below say when to read
      offStream = onStream("manifest", () => { if (!document.hidden) loadShared(false); });   // a pass wrote its files: something may be new
    }
    loadShared(false);
    return () => { listeners.delete(setD); if (!listeners.size) { clearInterval(timer); offStream?.(); } };
  }, []);
  return [d, () => loadShared()] as const;
}

export const MODE: Record<DiscoveryItem["mode"], { label: string; hint: string; tone: "ok" | "warn" | "info"; Icon: typeof Repeat }> = {
  auto: { label: tx("Automatique"), hint: tx("Se fait tout seul, rien à faire"), tone: "ok", Icon: RefreshCw },
  first: { label: tx("Une fois, puis automatique"), hint: tx("À lancer une première fois ; ensuite MyServices s'en occupe"), tone: "info", Icon: Repeat },
  manual: { label: tx("À la main"), hint: tx("Ne se fait jamais tout seul : à lancer quand c'est utile"), tone: "warn", Icon: Hand },
};

/** Titre d'une découverte : logo du système de la machine, puis « **Appli** trouvé sur **Machine** (ip) » (gras : l'appli et la machine seulement) */
export function Title({ x, machines }: Readonly<{ x: DiscoveryItem; machines?: Machine[] }>) {
  const m = x.machine, live = m && machines?.find((y) => y.ip === m.ip);
  const icon = live && <MachineIcon m={{ os: live.agent ? "windows" : undefined, osName: live.info?.os ?? live.agent?.os, info: live.info, ttl: live.ttl }} />;   // pas le nom ni le rôle : le logo est celui du système
  if (x.app && m) {
    return <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5">{icon}<b>{x.app}</b>{tx("trouvé sur")}<b>{m.name || m.ip}</b>{m.name && m.ip && <span className="font-normal text-dim">({m.ip})</span>}</span>;
  }
  if (m) return <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5">{icon}<b>{x.title}</b></span>;
  return <b>{x.title}</b>;
}

export const when = (ts: number | null) => (ts ? dateTime(ts * 1000) : null);

/** Forget a discovery (no bell, no home reminder, moved to « Forgotten » in Settings → Discovery) or bring it back */
export function MuteButton({ x, reload }: Readonly<{ x: DiscoveryItem; reload: () => void }>) {
  const [note, setNote] = useState<Note>(null);
  if (!x.mutable) return null;
  const mute = !x.muted;
  const forgotWhere = x.id.startsWith("connector:") ? tx("oublié : rangé dans « Oubliés », sous Connecteurs › Détectés à relier") : tx("oublié : rangé dans « Suggestions oubliées », sous Sources de données › Découverte");
  const done = mute ? forgotWhere : tx("rappelé : de nouveau proposé");
  return (
    <>
      <button type="button" className={`${button} border-line bg-bg2 text-txt hover:border-link`} onClick={() => void act(() => send("PUT", "discoveries/muted", { id: x.id, muted: mute }), done, setNote).then(() => reload())}
        title={mute ? tx("Ne plus le proposer, ni dans la cloche ni sur l'accueil. Il reste dans « Oubliés » pour le rappeler plus tard.") : tx("Le proposer de nouveau")}>
        {mute ? <EyeOff size={13} aria-hidden /> : <RotateCcw size={13} aria-hidden />}{mute ? tx("Oublier") : tx("Rappeler")}
      </button>
      <NoteLine note={note} />
    </>
  );
}

export function Action({ a, reload }: Readonly<{ a: NonNullable<DiscoveryItem["action"]>; reload: () => void }>) {
  const [note, setNote] = useState<Note>(null);
  const go = (href: string) => {   // déjà à cette adresse : l'adresse ne change pas, on prévient quand même la page (défilement, cadre allumé)
    if (location.hash === href) dispatchEvent(new HashChangeEvent("hashchange"));
    else location.hash = href;
  };
  if (a.run === "netscan") return (   // la recherche réseau : lancée par la route du cadre « Recherche sur le réseau », puis ce cadre est montré (avancement)
    <>
      <button type="button" className={primary} onClick={() => void act(async () => { await send("POST", "network/scan"); pokeScan(); }, tx("recherche lancée"), setNote)
        .then((ok) => { reload(); if (ok && a.href) go(a.href); })}><Play size={13} aria-hidden />{a.label}</button>
      <NoteLine note={note} />
    </>
  );
  if (a.prefill) return <button type="button" className={primary} onClick={() => openConnector(a.prefill!)}><SlidersHorizontal size={13} aria-hidden />{a.label}<ChevronRight size={14} aria-hidden /></button>;   // le connecteur s'ouvre déjà rempli
  if (a.href) return (
    <a href={a.href} className={`${primary} no-underline`} onClick={(e) => { e.preventDefault(); go(a.href!); }}>
      {a.label}<ChevronRight size={14} aria-hidden />
    </a>
  );
  return (
    <>
      <button type="button" className={primary} onClick={() => void act(() => send("POST", `system/tasks/${a.run}/run`), tx("lancé"), setNote).then(() => reload())}><Play size={13} aria-hidden />{a.label}</button>
      <NoteLine note={note} />
    </>
  );
}

const FOLD_KEY = "ms.home.discovery.folded";

/** Accueil : seulement ce qui est à faire (rien d'affiché quand tout est en ordre). Un cadre « notifications » : en-tête avec un badge du nombre,
 *  puis une ligne par chose à faire (logo, « Appli trouvée sur Machine », pourquoi) avec son bouton, et « Ne plus me le rappeler » quand c'est permis. */
export function DiscoveryReminder({ machines }: Readonly<{ machines?: Machine[] }>) {
  const [d, reload] = useDiscoveries();
  const [folded, setFolded] = useState(() => { try { return localStorage.getItem(FOLD_KEY) === "1"; } catch { return false; } });
  const fold = (v: boolean) => { setFolded(v); try { localStorage.setItem(FOLD_KEY, v ? "1" : "0"); } catch { /* stockage refusé : le choix ne dure que cette visite */ } };
  const todo = d?.items.filter((x) => x.state === "todo") ?? [];
  if (!todo.length) return null;
  return (
    <section className="overflow-hidden rounded-2xl border border-warn/50 bg-card shadow-sm" aria-label={tx("Découvertes à faire")}>
      <div className={`flex flex-wrap items-center gap-3 bg-warn/10 px-5 py-3.5 ${FOLD_HEADER}`} {...foldHeaderProps(() => fold(!folded))}>
        <button type="button" onClick={() => fold(!folded)} aria-expanded={!folded} title={folded ? tx("Déplier") : tx("Replier")}
          className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-warn/20 text-warn">
            <Bell size={18} aria-hidden />
            <span className="absolute -right-2 -top-2 grid h-5 min-w-5 place-items-center rounded-full bg-warn px-1 text-[11px] font-bold leading-none text-bg shadow"
              title={plural(todo.length, "chose à faire pour compléter la découverte", "choses à faire pour compléter la découverte")}>{todo.length}</span>
          </span>
          <span className="min-w-0 flex-1">
            <h2 className="text-base font-bold">{tx("À faire pour compléter la découverte")}</h2>
          </span>
          <ChevronRight size={18} className={`shrink-0 text-txt transition-transform ${folded ? "" : "rotate-90"}`} aria-hidden />
        </button>
        <a href="#settings/discovery/suggestions" className="group/go inline-flex items-center gap-1 rounded-full border border-warn/40 bg-bg2/60 px-2.5 py-1 text-xs font-semibold text-muted no-underline transition-colors hover:border-warn hover:text-txt">
          {tx("Tout voir")}<ChevronRight size={13} className="transition-transform group-hover/go:translate-x-0.5" aria-hidden />
        </a>
      </div>
      {!folded && <ul className="flex flex-col divide-y divide-line/60">
        {todo.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
            <div className="min-w-[220px] flex-1">
              <Title x={x} machines={machines} />
              <p className="mt-0.5 text-xs text-dim">{x.note || MODE[x.mode].label}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {x.action && <Action a={x.action} reload={reload} />}
              <MuteButton x={x} reload={reload} />
            </div>
          </li>
        ))}
      </ul>}
    </section>
  );
}

/** The optional suggestions of the bell, in two kinds that live on different pages: apps to link (Connectors › Detected) and the other
 *  discoveries (devices not followed, backup folders…: Discovery). Only the kinds that have something are returned. */
export function suggestionGroups(items: { id: string; state: string }[]): { href: string; n: number; apps: boolean }[] {
  const suggested = items.filter((x) => x.state === "suggest");
  const others = suggested.filter((x) => !x.id.startsWith("connector:")), other = others.length, apps = suggested.length - other;
  const page = others.every((x) => x.id === "hosts") ? "#settings/discovery" : "#settings/discovery/suggestions";   // only devices found: their tab
  return [
    ...(apps ? [{ href: "#settings/connectors/detected", n: apps, apps: true }] : []),
    ...(other ? [{ href: page, n: other, apps: false }] : []),
  ];
}

/** Cloche de l'en-tête (admin) : ce qu'il reste à faire, dans un panneau qui s'ouvre au clic (chaque chose avec son bouton), puis le nombre
 *  de suggestions facultatives et un lien vers Sources de données › Découverte. Pastille orange = choses à faire ; cloche grise s'il n'y a que des suggestions. */
export function DiscoveryBell({ machines }: Readonly<{ machines?: Machine[] }>) {
  const [d, reload] = useDiscoveries();
  const { open, setOpen, box } = useDropdown();
  const n = d?.todo ?? 0, sug = d?.suggest ?? 0;
  if (!n && !sug) return null;
  const todo = d!.items.filter((x) => x.state === "todo");
  const label = n ? plural(n, "chose à faire pour compléter la découverte", "choses à faire pour compléter la découverte") : plural(sug, "suggestion facultative", "suggestions facultatives");
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} title={label} aria-label={label}
        className={`relative inline-flex h-9 w-9 items-center justify-center rounded-full border ${n ? "border-warn/50 bg-warn/10 text-warn hover:bg-warn/20" : "border-line bg-card text-muted hover:border-link hover:text-txt"}`}>
        <Bell size={16} aria-hidden />
        {n > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-warn px-1 text-[10px] font-bold leading-none text-bg">{n}</span>}
      </button>
      {open && (
        <dialog open aria-label={tx("Notifications")} className={`${DROP_PANEL} left-auto m-0 mt-2 w-[min(26rem,calc(100vw-2rem))] p-0 text-txt`}>
          <p className={`flex items-center gap-2 px-4 py-3 text-sm font-bold ${n ? "bg-warn/10 text-warn" : "text-ok"}`}>
            {n ? <><Bell size={15} aria-hidden />{tx("À faire ({0})", n)}</> : <><Check size={15} aria-hidden />{tx("Rien d'obligatoire à faire")}</>}
          </p>
          {todo.length > 0 && (
            <ul className="flex max-h-[60vh] flex-col divide-y divide-line/60 overflow-y-auto">
              {todo.map((x) => (
                <li key={x.id} className="flex flex-col gap-2 px-4 py-3 text-sm">
                  <div title={x.what}>
                    <Title x={x} machines={machines} />
                    {x.note && <p className="mt-0.5 text-xs text-warn">{x.note}</p>}
                  </div>
                  {x.action && <div className="flex flex-wrap items-center gap-1.5"><Action a={x.action} reload={reload} /></div>}
                </li>
              ))}
            </ul>
          )}
          {sug > 0 ? suggestionGroups(d!.items).map((g) => (
            <a key={g.href} href={g.href} onClick={() => setOpen(false)}
              className="flex items-center gap-2 border-t border-line/70 px-4 py-2.5 text-sm text-muted no-underline hover:bg-bg2 hover:text-txt">
              <Lightbulb size={14} className="text-link" aria-hidden />{g.apps ? plural(g.n, "appli à relier (facultatif)", "applis à relier (facultatif)") : plural(g.n, "autre suggestion de découverte (facultatif)", "autres suggestions de découverte (facultatif)")}
              <ChevronRight size={14} className="ml-auto" aria-hidden />
            </a>
          )) : (
            <a href="#settings/discovery/suggestions" onClick={() => setOpen(false)}
              className="flex items-center gap-2 border-t border-line/70 px-4 py-2.5 text-sm text-muted no-underline hover:bg-bg2 hover:text-txt">
              {tx("Tout voir")}<ChevronRight size={14} className="ml-auto" aria-hidden />
            </a>
          )}
        </dialog>
      )}
    </div>
  );
}
