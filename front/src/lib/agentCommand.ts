// Commande d'installation de l'agent (Windows ou Linux) : recalculée à chaque changement de l'adresse de MyServices (le code à usage
// unique reste en mémoire de la page). Même règle d'adresse que le serveur (agents.clean_url) : http(s)://hôte[:port], sans chemin.
import { tx } from "./i18n";
import { trimEndChar } from "./textScan";

/** Adresse nettoyée (sans « / » final) si elle est utilisable par l'agent, sinon null */
export function cleanAgentUrl(raw: string): string | null {
  const url = trimEndChar(raw.trim(), "/");
  return /^https?:\/\/([A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(:\d{1,5})?$/.test(url) ? url : null;
}

const PRIVATE_IP = /^(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/;
const VPN_IP = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;   // the addresses Tailscale gives (100.64.0.0/10)

/** Machine hors du réseau local : une adresse IPv4 publique */
export const isPublicIp = (ip: string) => /^\d+\.\d+\.\d+\.\d+$/.test(ip) && !PRIVATE_IP.test(ip) && !VPN_IP.test(ip);

/** Ce qui ne va pas dans cette adresse pour un agent hors du réseau : « private » il ne la joindra pas, « clear » son jeton passerait en clair sur internet */
export function outsideProblem(url: string): "private" | "clear" | null {
  const base = cleanAgentUrl(url);
  if (!base) return null;
  const host = new URL(base).hostname;
  if (VPN_IP.test(host) || host.endsWith(".ts.net")) return null;
  if (PRIVATE_IP.test(host) || !host.includes(".") || /\.(lan|local|home|internal)$/i.test(host)) return "private";
  return base.startsWith("http:") ? "clear" : null;
}

/** Plain http that stays on the local network: allowed, but nothing is encrypted (a VPN encrypts by itself) */
export const localClear = (url: string) => url.startsWith("http:") && outsideProblem(url) === "private";

/** The https address to use instead of `url`, or null: `url` is already https, or no https address of MyServices is known (its own domain, else the page opened) */
export function betterAddress(url: string, own: string | null | undefined, page: string): string | null {
  if (!url.startsWith("http:")) return null;
  return [own, page].map((a) => cleanAgentUrl(a ?? "")).find((a) => a?.startsWith("https:")) ?? null;
}

/** The HTTPS port of the agents, while it is open: `pin` proves the key of the certificate MyServices made itself (curl), `sha256` the certificate (PowerShell, with the class `check`) */
export interface AgentTls { port: number; pin: string; sha256: string; check: string }

/** The same MyServices on that port, instead of a plain http address; null when the port is closed, or when nothing needs replacing */
export function tlsAddress(url: string, tls: AgentTls | null | undefined): string | null {
  const base = cleanAgentUrl(url);
  return tls && base?.startsWith("http:") ? `https://${new URL(base).hostname}:${tls.port}` : null;
}

/** This address is that port: the machine must be told which certificate to accept */
export const onTlsPort = (url: string, tls: AgentTls | null | undefined) => !!tls && url.startsWith("https:") && cleanAgentUrl(url)?.endsWith(`:${tls.port}`) === true;

/** Options of a Linux agent, the variables of agent/install.sh. `npm`: absent = not read, empty = have the script installed, else its path;
 *  `updates` (Windows too): the machine takes the new scripts of this server; absent: the installer decides (a new install refuses)
 *  `noPve`: Proxmox VE is left to its connector
 *  `npmAuto`: false = the agent never updates the npm-api.sh it installed (true or absent: it does) */
export interface AgentOptions { auto?: boolean; sudo?: boolean; smart?: boolean; docker?: boolean; dns?: boolean; backups?: boolean; backupDirs?: string; borgmatic?: boolean; npm?: string; npmUrl?: string; npmAuto?: boolean;
  noPve?: boolean; updates?: boolean }

const SAFE_PATH = /^\/[A-Za-z0-9._/-]+$/;   // what the installer accepts; nothing else goes in a command to paste
const NPM_URL = /^http:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;

/** The folders typed that the installer accepts */
export const backupDirs = (raw: string) => raw.split(/[\s,]+/).filter((d) => SAFE_PATH.test(d));

// A full Windows folder that may go between the quotes of a PowerShell command (no quote, no comma: the separator), no « .. » (agent/install.ps1)
const WIN_DIR = /^[A-Za-z]:(\\[^\\/:*?"<>|',\r\n]+)+$/;

function noTrailingSlash(d: string): string {
  let out = d.trim();
  while (out.endsWith("\\")) {
    out = out.slice(0, -1);
  }
  return out;
}

/** The Windows folders typed that the installer accepts (spaces are allowed in a Windows name: only commas separate them) */
export const winBackupDirs = (raw: string) => raw.split(",").map(noTrailingSlash).filter((d) => WIN_DIR.test(d) && !d.split("\\").includes(".."));

/** What is typed for NPM cannot go in the command */
export function npmProblem({ npm, npmUrl }: AgentOptions): boolean {
  if (npm === undefined) return false;
  const path = npm.trim(), address = (npmUrl ?? "").trim();
  return path ? !SAFE_PATH.test(path) : address !== "" && !NPM_URL.test(address);
}

/** One plain sentence per box: what it reads, then what happens on a machine without it. Shared by the install form and the badge tooltips */
export const boxHelp = () => ({
  auto: tx("Détecter tout seul (recommandé) : sudo, santé des disques et dossiers de sauvegarde sont activés seulement s'ils existent sur la machine. Aucun droit n'est donné pour rien."),
  sudo: tx("sudo : voir le programme derrière chaque port, les services à relancer, les adresses bannies par fail2ban et les machines virtuelles. Sans ces outils : rien n'est lu, sans risque."),
  smart: tx("Santé des disques (SMART) : usure et secteurs abîmés. Machine physique avec smartmontools. Sur une machine virtuelle : rien n'est lu, sans risque."),
  docker: tx("Docker : la liste des conteneurs et le trafic web de Nginx Proxy Manager. Attention, ce droit vaut root. Sans Docker : la case est ignorée."),
  backups: tx("Dossiers de sauvegarde : noms, tailles et dates, jamais le contenu (/home/backup, /backup, /backups et ceux ajoutés). Sans eux : rien n'est trouvé, mais l'agent garde un droit root pour rien."),
  borgmatic: tx("borgmatic : la dernière archive de chaque dépôt, lue toutes les 6 h. Sans borgmatic : l'installation s'arrête et ne change rien."),
  winSmart: tx("Santé des disques : usure, erreurs et température, lues par Windows. Sur une machine virtuelle : rien n'est trouvé, sans risque."),
  winBackups: tx("Dossiers de sauvegarde : noms, tailles et dates des fichiers, jamais le contenu, toutes les 6 h. Seuls les dossiers écrits ici sont lus. Un dossier absent ne donne rien, sans risque."),
});

/** Every box of an agent's install, ticked or not, to tell at a glance whether a new command is needed; `help` says what it reads */
export function agentBoxes(o: AgentOptions = {}, kind: "windows" | "linux" = "linux"): { label: string; on: boolean; detail?: string; help: string }[] {
  const h = boxHelp();
  if (kind === "windows") return [
    { label: tx("disques"), on: !!o.smart, help: h.winSmart },
    { label: tx("sauvegardes"), on: !!o.backups, detail: o.backupDirs, help: h.winBackups },
  ];
  // borgmatic is out of the install page (the backups of MyServices are not settled): its badge stays only where an install set it
  return [
    { label: "sudo", on: !!o.sudo, help: h.sudo },
    { label: tx("disques"), on: !!o.smart, help: h.smart },
    { label: "Docker", on: !!o.docker, help: h.docker },
    { label: tx("sauvegardes"), on: !!o.backups, detail: o.backupDirs, help: h.backups },
    ...(o.borgmatic ? [{ label: "borgmatic", on: true, help: h.borgmatic }] : []),
  ];
}

/** The applications an agent may still read: they are set by their connector, so nothing shows where the machine gave no right.
 *  `unused` (agent_needs.unused): no connector asks for it, the right can be taken back */
export function appRights(o: AgentOptions = {}, unused: string[] = []): { label: string; used: boolean; title: string }[] {
  const rights = [{ key: "dns", label: tx("DNS local"), on: !!o.dns }, { key: "npm", label: "NPM", on: o.npm !== undefined }].filter((r) => r.on);
  return rights.map(({ key, label }) => (unused.includes(key)
    ? { label: tx("{0} : droit inutile", label), used: false, title: tx("Aucun connecteur ne s'en sert : la prochaine commande de cet agent (flèches rondes) retire ce droit.") }
    : { label, used: true, title: tx("Droit gardé pour un connecteur : l'agent ne lit cette application que si un connecteur le demande.") }));
}

/** The tooltip of a box badge: installed or not, its detail, then what it reads */
export function boxTitle(b: { on: boolean; detail?: string; help: string }): string {
  const state = b.on ? tx("installé") : tx("non installé");
  return [b.detail ? `${state} (${b.detail})` : state, b.help].join(". ");
}

/** The value of MSV_UPDATES, or null when nothing is said */
function updatesFlag({ updates }: AgentOptions): "0" | "1" | null {
  if (updates === undefined) return null;
  return updates ? "1" : "0";
}

/** MSV_SMART of a Windows command: "1" ticked, "0" unticked on purpose (a new command for an agent that had it), null when nothing is said */
function smartFlag({ smart }: AgentOptions): "0" | "1" | null {
  if (smart === undefined) return null;
  return smart ? "1" : "0";
}

/** The backups line of a Windows command: its folders when ticked, a stop when unticked on purpose, nothing otherwise (the installer keeps them) */
function windowsBackups(o: AgentOptions): string {
  const dirs = o.backups ? winBackupDirs(o.backupDirs ?? "") : [];
  if (dirs.length) return `$env:MSV_BACKUP_DIRS = '${dirs.join(",")}'\n`;
  return o.backups === false ? "$env:MSV_BACKUPS = '0'\n" : "";
}

/** What a new command starts from: what the install reads now, without the applications no connector asks the agent for (agent_needs.unused) */
export function stillUsed(options: AgentOptions = {}, unused: string[] = []): AgentOptions {
  const out = { ...options };
  if (unused.includes("dns")) delete out.dns;
  if (unused.includes("npm")) { delete out.npm; delete out.npmAuto; }
  if (unused.includes("pve")) out.noPve = true;
  return out;
}

function linuxEnv(o: AgentOptions): string {
  const dirs = o.backups || o.auto ? backupDirs(o.backupDirs ?? "") : [], path = o.npm?.trim(), address = (o.npmUrl ?? "").trim(), updates = updatesFlag(o);
  const own = !o.auto;   // MSV_AUTO: the installer ticks sudo, disks and backups by what the machine has; extra backup folders still go in
  const env = [updates && `MSV_UPDATES=${updates}`, o.auto && "MSV_AUTO=1", own && o.sudo && "MSV_SUDO=1", own && o.smart && "MSV_SMART=1", o.docker && "MSV_DOCKER=1", o.dns && "MSV_DNS=1", o.noPve && "MSV_NO_PVE=1",
    own && o.backups && "MSV_BACKUPS=1", dirs.length > 0 && `MSV_BACKUP_DIRS=${dirs.join(",")}`, o.borgmatic && "MSV_BORGMATIC=1"];
  if (o.npm !== undefined && !npmProblem(o)) env.push(`MSV_NPM=${path || "install"}`, !path && address !== "" && `MSV_NPM_URL=${address}`, !path && o.npmAuto === false && "MSV_NPM_AUTO=0");
  return env.filter(Boolean).map((v) => `${v} `).join("");
}

/** Texte à coller dans un PowerShell administrateur (Windows) ou un terminal (Linux, sudo) ; null si l'adresse n'est pas valable */
export function installCommand(url: string, code: string, kind: "windows" | "linux" = "windows", options: AgentOptions = {}, tls: AgentTls | null = null): string | null {
  const base = cleanAgentUrl(url);
  if (!base) return null;
  const pinned = onTlsPort(base, tls) ? tls : null;
  if (kind === "linux") {
    const pin = pinned ? `export MSV_PIN='${pinned.pin}'\n` : "", get = pinned ? `curl -fsSk --pinnedpubkey "$MSV_PIN"` : "curl -fsSL", keep = pinned ? `MSV_PIN="$MSV_PIN" ` : "";
    return `export MSV_URL='${base}'\nexport MSV_CODE='${code}'\n${pin}${get} "$MSV_URL/agent/install.sh" | sudo env ${linuxEnv(options)}${keep}MSV_URL="$MSV_URL" MSV_CODE="$MSV_CODE" bash`;
  }
  const updates = updatesFlag(options), smart = smartFlag(options);
  const extra = (updates ? `$env:MSV_UPDATES = '${updates}'\n` : "") + (smart ? `$env:MSV_SMART = '${smart}'\n` : "") + windowsBackups(options);
  const head = `Set-ExecutionPolicy Bypass -Scope Process -Force\n${extra}$env:MSV_URL = '${base}'\n$env:MSV_CODE = '${code}'\n`;
  if (!pinned) return `${head}iex (iwr "$env:MSV_URL/agent/install.ps1" -UseBasicParsing).Content`;
  return `${head}$env:MSV_CERT = '${pinned.sha256}'\nif (-not ('MsvPin' -as [type])) { Add-Type '${pinned.check}' }\n`
    + "[Net.ServicePointManager]::ServerCertificateValidationCallback = [Delegate]::CreateDelegate([Net.Security.RemoteCertificateValidationCallback], [MsvPin].GetMethod('Ok'))\n"
    + 'iex (New-Object Net.WebClient).DownloadString("$env:MSV_URL/agent/install.ps1")';
}
