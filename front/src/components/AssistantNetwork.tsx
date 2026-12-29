// Étape « Le réseau » de l'assistant, volontairement simple : trois états (pas encore cherché, en cours, résultat), une seule décision
// (quelles machines suivre). Ni accès SSH, ni connecteurs, ni appareils oubliés : l'étape suivante s'occupe de la façon de lire chaque machine.
import { Check, Loader2, Monitor, Plus, RefreshCw, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { send } from "../api";
import { appIcon } from "../lib/appIcons";
import { act, primary, quiet, type Note } from "../lib/forms";
import { byCount, tx } from "../lib/i18n";
import { netState, osOf, roleOf, tagsOf, worthFollowing } from "../lib/netScan";
import { pokeScan, rereadMachines } from "../lib/scan";
import { plural } from "../lib/summary";
import type { NetHost, NetScan } from "../types";
import { NoteLine } from "./form";
import { netPercent } from "./ScanBar";

/** Ce que la machine est, en un seul mot : l'appli reconnue, sinon SSH, sinon son système probable, sinon la première étiquette */
export function whatIs(h: Pick<NetHost, "hints" | "apps" | "ssh_port" | "os" | "os_how">): string {
  return h.apps[0] ?? (h.ssh_port ? "SSH" : osOf(h)?.label ?? tagsOf(h)[0]?.label ?? "");
}

function Row({ h, on, toggle }: Readonly<{ h: NetHost; on: boolean; toggle: () => void }>) {
  const what = whatIs(h), icon = appIcon(h.apps);
  return (
    <li>
      <label className="grid cursor-pointer grid-cols-[auto_1.25rem_minmax(0,1fr)_auto] items-center gap-x-3 px-3 py-2 text-sm hover:bg-bg2/60 sm:grid-cols-[auto_1.25rem_minmax(0,1fr)_8rem_10rem]">
        <input type="checkbox" className="h-4 w-4 accent-[rgb(var(--link))]" checked={on} onChange={toggle} />
        {icon ? <img src={icon} alt="" aria-hidden className="h-5 w-5 object-contain" /> : <Monitor size={16} className="text-dim" aria-hidden />}
        <span className={`truncate font-medium ${on ? "text-txt" : "text-muted"}`} title={h.name || h.ip}>{h.name || h.ip}</span>
        <span className="font-mono text-xs text-dim">{h.name ? h.ip : ""}</span>
        <span className="hidden truncate text-xs text-muted sm:block" title={what}>{what}</span>
      </label>
    </li>
  );
}

/** Machines de la recherche à proposer : pas déjà suivies, pas oubliées, et qui valent la peine d'être suivies */
export const proposedFrom = (net: NetScan | null, known: string[]): NetHost[] =>
  (net?.found ?? []).filter((h) => !known.includes(h.ip) && !net?.ignored?.includes(h.ip) && worthFollowing(h));

export function AssistantNetwork({ net, reload, known, onManual }: Readonly<{ net: NetScan | null; reload: () => void; known: string[]; onManual: () => void }>) {
  const [busy, setBusy] = useState(false), [note, setNote] = useState<Note>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set()), [added, setAdded] = useState(0);
  const state = netState(net), preselected = useRef<number | null>(null);
  useEffect(() => {   // fin d'une recherche : les machines intéressantes sont cochées d'office (décochables)
    if (net?.phase !== "done" || !net.ended || preselected.current === net.ended) return;
    preselected.current = net.ended;
    setPicked(new Set(proposedFrom(net, known).map((h) => h.ip)));
  }, [net, known]);

  const start = async () => {
    setBusy(true); setAdded(0);
    await act(async () => { await send("POST", "network/scan"); pokeScan(); reload(); }, tx("recherche lancée"), setNote);
    setBusy(false);
  };
  const toggle = (ip: string) => setPicked((p) => {
    const n = new Set(p);
    if (!n.delete(ip)) n.add(ip);
    return n;
  });

  if (state === "idle" && !net?.found.length) {
    return (
      <div className="mt-4 rounded-xl border border-line/60 bg-bg2/60 p-5 text-center">
        <Search size={28} className="mx-auto text-dim" aria-hidden />
        <p className="mt-2 text-sm text-muted">{tx("Allumez d'abord les machines à trouver : une machine éteinte ne répond pas.")}</p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <button type="button" className={primary} disabled={busy} onClick={() => void start()}><Search size={14} aria-hidden />{tx("Lancer la recherche")}</button>
          <button type="button" className={quiet} onClick={onManual}><Plus size={14} aria-hidden />{tx("Ajouter à la main")}</button>
        </div>
        <NoteLine note={note} />
      </div>
    );
  }
  if (state === "run" && net) {
    return (
      <div className="mt-4 rounded-xl border border-line/60 bg-bg2/60 p-5" aria-live="polite">
        <p className="flex items-center gap-2 text-sm font-semibold"><Loader2 size={16} className="animate-spin text-link" aria-hidden />{tx("Recherche en cours…")} <span className="tabular-nums text-dim">{netPercent(net)} %</span></p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-line/60" aria-hidden><div className="scan-fill h-full rounded-full" style={{ width: `${Math.max(3, netPercent(net))}%` }} /></div>
        <p className="mt-2 text-xs text-dim">{tx("Machines trouvées jusqu'ici : {0}. Vous pouvez attendre ici : la liste s'affichera toute seule.", net.found.length)}</p>
      </div>
    );
  }

  const fresh = (net?.found ?? []).filter((h) => !known.includes(h.ip) && !net?.ignored?.includes(h.ip));
  const proposed = proposedFrom(net, known), others = fresh.filter((h) => !worthFollowing(h));
  const chosen = proposed.filter((h) => picked.has(h.ip));
  const addPicked = async () => {
    setBusy(true);
    const done: string[] = [];
    await act(async () => {
      await Promise.all(chosen.map(async (h) => {
        await send("PUT", `machines/settings/${h.ip}`, { machine: { name: h.name.trim() || h.ip, role: roleOf(h) }, extra: [] });
        done.push(h.ip);
      }));
    }, tx("machines ajoutées : relevé et santé lancés"), setNote);
    setAdded((n) => n + done.length); setPicked(new Set());
    await rereadMachines(done).catch(() => undefined);
    setBusy(false);
  };

  return (
    <div className="mt-4 flex flex-col gap-5">
      <dl className="grid grid-cols-3 divide-x divide-line/60 rounded-lg border border-line bg-bg2/40">
        <Figure n={known.length} label={tx("Déjà suivies")} />
        <Figure n={proposed.length} label={tx("À ajouter")} strong={proposed.length > 0} />
        <Figure n={others.length} label={tx("Autres appareils")} />
      </dl>
      {added > 0 && <output className="flex items-center gap-2 rounded-lg border border-line bg-bg2/40 px-3 py-2 text-sm text-txt"><Check size={16} className="shrink-0 text-ok" aria-hidden />{tx("{0} ajoutées. À l'étape suivante, vous choisissez comment les lire.", plural(added, "machine"))}</output>}
      {proposed.length > 0
        ? <Proposed list={proposed} picked={picked} toggle={toggle} pickAll={(on) => setPicked(new Set(on ? proposed.map((h) => h.ip) : []))} />
        : added === 0 && <p className="flex items-start gap-2 text-sm text-txt"><Check size={16} className="mt-0.5 shrink-0 text-ok" aria-hidden />{tx("Rien à ajouter : les machines utiles trouvées sont déjà suivies. Vous pouvez continuer.")}</p>}
      {proposed.length > 0 && <button type="button" className={`${primary} justify-center self-start`} disabled={busy || chosen.length === 0} onClick={() => void addPicked()}><Plus size={14} aria-hidden />
        {byCount(chosen.length, tx("Suivre la machine cochée"), tx("Suivre les {0} machines cochées", chosen.length))}</button>}
      <NoteLine note={note} />
      <div className="flex flex-col gap-2 border-t border-line/60 pt-3 text-sm text-muted">
        {others.length > 0 && <p>{tx("Autres appareils : téléphones, caméras, objets connectés. MyServices peut seulement dire s'ils répondent ; ils s'ajoutent plus tard dans Machines › Appareils non suivis.")}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-auto">{tx("Une machine manque ? Allumez-la et relancez, ou ajoutez-la.")}</span>
          <button type="button" className={`${quiet} px-2.5 py-1 text-xs`} disabled={busy} onClick={() => void start()}><RefreshCw size={14} aria-hidden />{tx("Relancer la recherche")}</button>
          <button type="button" className={`${quiet} px-2.5 py-1 text-xs`} onClick={onManual}><Plus size={14} aria-hidden />{tx("Ajouter à la main")}</button>
        </div>
      </div>
    </div>
  );
}

function Figure({ n, label, strong = false }: Readonly<{ n: number; label: string; strong?: boolean }>) {
  return (
    <div className="flex flex-col-reverse items-center px-2 py-2.5 text-center">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`text-xl font-bold tabular-nums ${strong ? "text-link" : "text-txt"}`}>{n}</dd>
    </div>
  );
}

/** Les machines à ajouter, cochées d'avance : la seule décision de l'étape */
function Proposed({ list, picked, toggle, pickAll }: Readonly<{ list: NetHost[]; picked: Set<string>; toggle: (ip: string) => void; pickAll: (on: boolean) => void }>) {
  const all = list.every((h) => picked.has(h.ip));
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-txt">{tx("Machines à ajouter")}</h3>
        <button type="button" className="text-xs text-link hover:underline" onClick={() => pickAll(!all)}>{all ? tx("Tout décocher") : tx("Tout cocher")}</button>
      </div>
      <ul className="mt-2 divide-y divide-line/60 overflow-hidden rounded-lg border border-line">{list.map((h) => <Row key={h.ip} h={h} on={picked.has(h.ip)} toggle={() => toggle(h.ip)} />)}</ul>
    </section>
  );
}
