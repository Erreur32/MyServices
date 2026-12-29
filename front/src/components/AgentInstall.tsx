// Installation d'un agent sur une machine : choix du type (Windows / Linux), adresse de MyServices vue de la machine, création du jeton
// (montré une seule fois), commande à coller, puis confirmation au premier relevé. Partagé par Machines › Agents et par la fenêtre de
// l'assistant, pour que les deux disent et fassent exactement la même chose.
import { ChevronDown, ChevronRight, Download, Monitor, Plus, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { LOGIN, LoginRequired, read, send } from "../api";
import { Copyable, Field, NoteLine } from "./form";
import { Badge, Card, Dim } from "./ui";
import { AgentLinuxOptions, AgentWindowsOptions, Box } from "./AgentLinuxOptions";
import { betterAddress, cleanAgentUrl, installCommand, isPublicIp, localClear, onTlsPort, outsideProblem, tlsAddress, type AgentOptions, type AgentTls } from "../lib/agentCommand";
import { dateTime } from "../lib/format";
import { act, input, primary, quiet, type Note } from "../lib/forms";
import { tx } from "../lib/i18n";
import { usePoll } from "../lib/polling";
import type { AgentInfo, AgentsState } from "../types";
import { InfoNote } from "./InfoNote";
import { FOLD_HEADER, foldHeaderProps } from "../lib/foldHeader";

export type AgentKind = "windows" | "linux";

/** Machine pour laquelle on installe : `renew` : il en remplace un, créé tout de suite car confirmé d'abord dans la fenêtre (AgentWindow). Un nouvel agent n'est créé que par « Créer l'agent » */
export interface InstallTarget { ip: string; name: string; kind: AgentKind; renew?: boolean; sudo?: boolean; options?: AgentOptions; url?: string }

// Exemple d'adresse du LAN : en local il n'y a pas de TLS, http est voulu
const EXAMPLE_URL = "http://192.168.1.10:8090"; // NOSONAR

/** Nom d'agent accepté par le serveur (lettres, chiffres, espace, . _ @ -) tiré du nom de la machine */
const agentName = (machine: string) => machine.replace(/[^\p{L}\p{N}_ .@-]/gu, "").trim().slice(0, 64) || "agent";

const installNote = (kind: AgentKind) => kind === "linux"
  ? tx("L'installation crée un minuteur systemd (au démarrage, puis toutes les 5 min) et envoie un premier relevé. Pour retirer l'agent : révoquer ici, puis sur la machine relancer la commande avec MSV_UNINSTALL=1.")
  : tx("L'installation crée une tâche planifiée (au démarrage, puis toutes les 5 min) et envoie un premier relevé. Pour retirer l'agent : révoquer ici, puis sur le PC relancer la commande avec MSV_UNINSTALL = '1'.");

function FirstReport({ seen }: Readonly<{ seen?: AgentInfo }>) {
  if (!seen?.last_seen) return <output className="mt-3 block rounded-lg bg-bg2 px-3 py-2 text-sm text-muted">⏳ {tx("En attente du premier relevé : cette ligne se met à jour toute seule dès que le PC a envoyé le premier, sans rien à recharger.")}</output>;
  return (
    <output className="mt-3 block rounded-lg bg-ok/10 px-3 py-2">
      <span className="block text-sm font-semibold text-ok">✓ {tx("Agent installé et actif : premier relevé reçu")}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted">
        <Monitor size={16} className="shrink-0 text-ok" aria-hidden />{tx("Système détecté :")} <b className="text-base text-txt">{seen.os || tx("non précisé par l'agent")}</b>
        <Dim>· {tx("agent")} v{seen.version || "?"} · {dateTime(seen.last_seen * 1000)}</Dim>
      </span>
    </output>
  );
}

/** The boxes a command starts with: a new agent detects (Linux), reads its disks (Windows) and takes the signed updates; a new command for an
 *  agent in place keeps what its install reads */
function firstOptions(target: InstallTarget): AgentOptions {
  const fresh = !target.renew && !target.options;
  return { auto: fresh, smart: fresh, ...target.options, updates: fresh || !!target.options?.updates, sudo: !!target.sudo || !!target.options?.sudo };
}

export function AgentInstall({ target, onChanged, onClose, onSsh }: Readonly<{
  target: InstallTarget; onChanged?: () => void; onClose: () => void;
  onSsh?: () => void;   // dans l'assistant : ouvre le réglage SSH dans une fenêtre ; ailleurs, il est dans l'onglet voisin
}>) {
  const [kind, setKind] = useState<AgentKind>(target.kind);
  // Adresse de MyServices vue de la machine : celle par laquelle l'agent envoie déjà, sinon celle de la page ; le champ ne s'affiche que pour la corriger
  const proposed = target.url || location.origin;
  const [url, setUrl] = useState(proposed);
  const [before, setBefore] = useState("");   // the clear address replaced by the https one of MyServices, to go back to it
  const [created, setCreated] = useState<{ info: AgentInfo; code: string; tls?: AgentTls | null } | null>(null);   // code gardé en mémoire de la page seulement
  const [options, setOptions] = useState<AgentOptions>(() => firstOptions(target));
  const [note, setNote] = useState<Note>(null), [busy, setBusy] = useState(false), [agents, setAgents] = useState<AgentsState | null>(null);
  const command = created ? installCommand(url, created.code, created.info.kind, options, created.tls) : null;   // suit le champ « Adresse » même après la création
  const local = /^https?:\/\/(localhost|127\.|\[::1\])/i.test(url);
  const pinned = onTlsPort(url, created?.tls);   // the HTTPS port of the agents: the command carries what proves this server
  const away = isPublicIp(target.ip), problem = outsideProblem(url);

  const create = useCallback(async () => {
    setBusy(true); setNote(null);
    try {
      const made = await send<{ info: AgentInfo; code: string; https_url?: string | null; tls?: AgentTls | null }>("POST", "agents", { ip: target.ip, name: agentName(target.name), url, kind });
      const better = url === proposed ? betterAddress(url, made.https_url, location.origin) : null;   // an address typed by hand is kept, or moves to the HTTPS port of the same MyServices
      const next = better ?? (local ? null : tlsAddress(url, made.tls));
      if (next) { setBefore(url); setUrl(next); }
      setCreated(made);
      onChanged?.();
    } catch (err) {
      if (err instanceof LoginRequired) location.replace(LOGIN);
      else setNote({ ok: false, text: (err as Error).message });
    }
    setBusy(false);
  }, [target.ip, target.name, url, proposed, local, kind, onChanged]);
  /** Changed one's mind after « Créer l'agent » : l'agent et son code sont effacés, tant que la machine n'a rien envoyé */
  const cancel = async (id: number) => {
    if (await act(() => send("DELETE", `agents/${id}`), tx("révoqué et effacé"), setNote)) { onChanged?.(); onClose(); }
  };
  const started = useRef(false);
  useEffect(() => { if (target.renew && !started.current) { started.current = true; void create(); } }, [target.renew, create]);

  // Confirmation au premier relevé : les agents sont relus toutes les 5 s tant qu'il est attendu
  const reload = useCallback(() => { read<AgentsState>("agents").then(setAgents).catch(() => undefined); }, []);
  const seen = created ? agents?.agents.find((x) => x.id === created.info.id) : undefined;
  usePoll(reload, created && !seen?.last_seen ? 5000 : 60_000, false);
  useEffect(() => { if (created) reload(); }, [created, reload]);
  // Cadre « Agent créé » : replié tout seul au premier relevé reçu (une fois), dépliable ensuite
  const [folded, setFolded] = useState(false), foldedFor = useRef(0);
  useEffect(() => {
    if (created && seen?.last_seen && foldedFor.current !== created.info.id) { foldedFor.current = created.info.id; setFolded(true); onChanged?.(); }
  }, [created, seen?.last_seen, onChanged]);

  const dev = cleanAgentUrl(url)?.endsWith(":5180");   // the Vite server: its own warning is enough
  const clearNote = !dev && !away && !local && localClear(url) && <p className="mt-2 text-xs text-dim">{tx("En http, les relevés ne sont pas chiffrés : seulement sur votre réseau local.")}{!created?.tls && <>{" "}{tx("Pour les chiffrer : port https des agents, en bas de la page Agents.")}</>}</p>;
  const addressField = (
    <div className="mt-3">
      <div className="max-w-md">
        <Field label={tx("Adresse de MyServices, vue du PC")}>
          <input className={input} value={url} onChange={(e) => setUrl(e.target.value.trim())} placeholder={EXAMPLE_URL} inputMode="url" />
        </Field>
      </div>
      {dev && <p className="mt-2 text-sm text-warn">{tx("Adresse du serveur de développement (5180) : mettez celle de MyServices en service, sinon l'agent s'arrêtera avec lui.")}</p>}
      {local && <p className="mt-2 text-sm text-warn">{tx("localhost ne marchera pas depuis un autre PC : mettez l'adresse du LAN de MyServices (ex. http://192.168.1.10:8090).")}</p>}
      {away && problem === "private" && <p className="mt-2 text-sm text-warn">{tx("Cette machine est hors de votre réseau : elle ne joindra pas cette adresse. Mettez une adresse qu'elle peut joindre, par exemple celle d'un VPN (Tailscale, WireGuard). Sans cela, gardez l'accès SSH.")}</p>}
      {away && <p className="mt-2 text-sm text-muted">{tx("Machine hors de votre réseau : une fois l'agent créé, MyServices accepte cette adresse pour l'envoi des relevés et l'installation, rien d'autre (ni la page, ni l'API). Ouvrez le port sur votre box pour cette seule adresse : il lui faut une IP fixe, sinon passez par un VPN. Révoquer l'agent retire cet accès.")}</p>}
      {problem === "clear" && <p className="mt-2 text-sm text-warn">{tx("Cette adresse passe par internet en clair : le jeton de l'agent serait lisible, et l'installation la refusera. Utilisez https ou un VPN.")}</p>}
    </div>
  );

  const optionsForm = (
    <>
      {kind === "linux" ? <AgentLinuxOptions value={options} onChange={setOptions} /> : <AgentWindowsOptions value={options} onChange={setOptions} />}
      <Box on={!!options.updates} onChange={(updates) => setOptions({ ...options, updates })}>{tx("Mises à jour automatiques (recommandé) : l'agent prend les nouveaux scripts de MyServices, signés par l'auteur ; un script non signé est refusé. Décoché : chaque mise à jour demande de relancer une commande sur la machine.")}</Box>
    </>
  );

  if (created) {
    return (
      <Card tone="ok">
        <div className={`flex flex-wrap items-center gap-2 ${FOLD_HEADER}`} {...foldHeaderProps(() => setFolded(!folded))}>
          <button type="button" onClick={() => setFolded(!folded)} aria-expanded={!folded} className="flex min-w-0 flex-1 items-center gap-2 text-left">
            {folded ? <ChevronRight size={16} className="shrink-0 text-txt" aria-hidden /> : <ChevronDown size={16} className="shrink-0 text-txt" aria-hidden />}
            <h2 className="truncate font-bold text-ok">{tx("Agent «")} {created.info.name} {tx("» créé")}</h2>
            {folded && seen?.last_seen && <Badge tone="ok">✓ {tx("premier relevé reçu")}</Badge>}
          </button>
          <button type="button" className={quiet} onClick={onClose}><X size={14} />{tx("Fermer")}</button>
        </div>
        {!folded && <div className="mt-2">
          <p className="mb-2 text-sm text-warn">{tx("À copier maintenant : son code sert une seule fois, pendant 15 minutes.")}</p>
          <InfoNote className="mb-2">{created.info.kind === "linux" ? tx("Sur la machine, ouvrez un terminal en root ou avec un compte qui a sudo, et collez la commande. Elle passe par sudo dans les deux cas : en root aussi, le paquet sudo doit être installé (apt install sudo).") : tx("Sur le PC, ouvrez PowerShell en administrateur (clic droit → Exécuter en tant qu'administrateur) et collez :")}</InfoNote>
          {target.renew && optionsForm}
          {command ? <Copyable key={command} text={command} />
            : <p className="rounded-lg bg-warn/10 px-3 py-2 text-sm text-warn">{tx("Adresse de MyServices invalide : http://hôte:port, sans chemin. Corrigez-la ci-dessous, la commande se met à jour.")}</p>}
          {before && url !== before && <p className="mt-2 text-sm text-muted">{pinned ? tx("La commande passe par le port https des agents ({0}) : le jeton et les relevés sont chiffrés, et la machine n'accepte que ce serveur. Elle doit pouvoir joindre ce port.", created.tls?.port ?? "")
            : tx("La commande utilise l'adresse https de MyServices : le jeton et les relevés sont chiffrés. La machine doit pouvoir joindre ce domaine.")}{" "}
            {outsideProblem(before) !== "clear" && <button type="button" className={`${quiet} ml-1 px-2 py-0.5 text-xs`} onClick={() => setUrl(before)}>{tx("Garder {0}", before)}</button>}</p>}
          {(!command || away || before || problem === "clear") && addressField}
          {clearNote}
          {command && url.startsWith("https:") && !pinned && <InfoNote className="mt-2">{tx("Si la commande s'arrête sur une erreur de certificat (SSL, TLS), rien n'a été envoyé : cette adresse n'a pas de certificat valable pour la machine. Mettez un certificat reconnu, ou l'adresse IP locale de MyServices en http si la machine est sur votre réseau.")}</InfoNote>}
          {!target.renew && <details className="mt-3 text-sm"><summary className="cursor-pointer text-link">{tx("Modifier les options")}</summary><div className="mt-2">{optionsForm}</div></details>}
          <InfoNote className="mt-2">{installNote(created.info.kind as AgentKind)}</InfoNote>
          <FirstReport seen={seen} />
          {!target.renew && !seen?.last_seen && <button type="button" className={`${quiet} mt-3`} title={tx("L'agent et son code sont effacés : la commande ne marchera plus.")} onClick={() => void cancel(created.info.id)}><Trash2 size={14} aria-hidden />{tx("Annuler cet agent")}</button>}
          <NoteLine note={note} />
        </div>}
      </Card>
    );
  }
  if (target.renew) return <>   {/* being created, or refused: the reason, and a way out of the window */}
    <NoteLine note={note} />
    {note && <button type="button" className={`${quiet} mt-2`} onClick={onClose}><X size={14} />{tx("Fermer")}</button>}
  </>;
  return (
    <Card className="border-link/60">
      <h2 className="mb-1 flex items-center gap-2 font-bold"><Download size={16} aria-hidden />{tx("Installer l'agent sur")} {target.name} <Dim>· {target.ip}</Dim></h2>
      <p className="text-sm text-muted">{tx("Rien n'est créé avant « Créer l'agent ». Vous aurez alors une commande à coller sur la machine, valable 15 minutes.")}</p>
      <h3 className="mt-4 text-sm font-semibold text-txt">{tx("Système de la machine")}</h3>
      <fieldset className="m-0 mt-2 flex min-w-0 flex-wrap items-center gap-2 border-0 p-0" aria-label={tx("Type d'agent")}>
        {(["windows", "linux"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}
            className={`inline-flex h-8 items-center rounded-lg border px-3 text-sm font-semibold ${kind === k ? "border-link bg-link/10 text-txt" : "border-line bg-bg2 text-muted hover:border-link"}`}>{k === "windows" ? "Windows" : "Linux"}</button>
        ))}
        {kind === "linux" && onSsh && <button type="button" className={`${quiet} px-2.5 py-1 text-xs`} onClick={onSsh}>{tx("ou régler l'accès SSH de cette machine")}</button>}
      </fieldset>
      <h3 className="mb-2 mt-4 text-sm font-semibold text-txt">{tx("Ce que l'agent peut lire")}</h3>
      {optionsForm}
      {addressField}
      {clearNote}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={busy || !url} onClick={() => void create()}><Plus size={14} />{tx("Créer l'agent")}</button>
        <button type="button" className={quiet} onClick={onClose}>{tx("Annuler")}</button>
      </div>
      <NoteLine note={note} />
    </Card>
  );
}
