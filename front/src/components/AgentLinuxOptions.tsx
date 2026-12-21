// What a Linux agent may read beyond the basics, chosen before copying its command: each box adds an option of agent/install.sh to the command.
import type { ReactNode } from "react";
import { backupDirs, npmProblem, winBackupDirs, type AgentOptions } from "../lib/agentCommand";
import { input } from "../lib/forms";
import { InfoNote } from "./InfoNote";
import { tx } from "../lib/i18n";

export function Box({ on, onChange, children }: Readonly<{ on: boolean; onChange: (on: boolean) => void; children: ReactNode }>) {
  return (
    <label className="mb-2 flex items-start gap-2 text-sm text-muted">
      <input type="checkbox" className="mt-1" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function AgentLinuxOptions({ value, onChange }: Readonly<{ value: AgentOptions; onChange: (v: AgentOptions) => void }>) {
  const set = (more: Partial<AgentOptions>) => onChange({ ...value, ...more });
  const dirs = value.backupDirs ?? "", wrongDirs = dirs.trim() !== "" && backupDirs(dirs).length !== dirs.split(/[\s,]+/).filter(Boolean).length;
  return (
    <div className="mb-2">
      <InfoNote className="mb-2">
        <p>{tx("Dans le doute, cochez seulement sudo et, sur une machine physique, la santé des disques : relancer plus tard la commande avec d'autres cases remplace l'installation, sans rien casser.")}</p>
        <p>{tx("DNS local et sauvegardes : seulement là où ils existent. Ailleurs rien n'est trouvé, mais un droit root inutile est donné.")}</p>
        <p>{tx("borgmatic et Nginx Proxy Manager : seulement sur la machine qui les fait tourner, sinon l'installation s'arrête.")}</p>
        <p>{tx("La mise à jour automatique ne change que le script de l'agent, jamais ces cases ni leurs droits : pour en ajouter ou en retirer, faites une nouvelle commande et relancez-la sur la machine.")}</p>
      </InfoNote>
      <Box on={!!value.sudo} onChange={(sudo) => set({ sudo })}>{tx("Autoriser des lectures avec sudo : le programme derrière chaque port, les services à relancer, les adresses bloquées par fail2ban, les machines virtuelles (Proxmox, KVM, Incus, LXD). Chacune est une règle exacte, en lecture seule.")}</Box>
      <Box on={!!value.smart} onChange={(smart) => set({ smart })}>{tx("Santé des disques : état SMART, usure et secteurs abîmés de chaque disque, par une règle sudo exacte et en lecture seule. Machine physique seulement, avec le paquet smartmontools.")}</Box>
      <Box on={!!value.docker} onChange={(docker) => set({ docker })}>{tx("Lire Docker : les conteneurs par l'agent et le trafic web de Nginx Proxy Manager. Le compte de l'agent entre dans le groupe docker, qui donne les droits de root : seulement là où Docker tourne et si vous l'acceptez.")}</Box>
      <Box on={!!value.dns} onChange={(dns) => set({ dns })}>{tx("Lire le DNS local : AdGuard Home, Pi-hole, dnsmasq, Unbound et BIND sont trouvés sur la machine. Seuls leurs enregistrements et règles sont envoyés, jamais un compte.")}</Box>
      <Box on={!!value.backups} onChange={(backups) => set({ backups })}>{tx("Lire les dossiers de sauvegarde : noms, tailles et dates, jamais le contenu. Seuls /home/backup, /var/backups, /backup, /backups et les dossiers ajoutés ici sont acceptés.")}</Box>
      {value.backups && <div className="mb-2 ml-6">
        <input className={input} aria-label={tx("Autres dossiers de sauvegarde")} placeholder={tx("Autres dossiers, séparés par des virgules (facultatif)")} value={dirs} onChange={(e) => set({ backupDirs: e.target.value })} />
        {wrongDirs && <p className="mt-1 text-sm text-warn">{tx("Chemins complets seulement, sans espace ni caractère spécial : les autres sont ignorés.")}</p>}
      </div>}
      <Box on={!!value.borgmatic} onChange={(borgmatic) => set({ borgmatic })}>{tx("Lire borgmatic : un minuteur root le lance toutes les 6 h sur la machine et l'agent envoie la dernière archive de chaque dépôt. La phrase de passe reste sur la machine.")}</Box>
      <Box on={value.npm !== undefined} onChange={(on) => set({ npm: on ? "" : undefined })}>{tx("Lire Nginx Proxy Manager sur cette machine, sans SSH ni compte NPM dans MyServices.")}</Box>
      {value.npm !== undefined && <div className="mb-2 ml-6 flex flex-col gap-1">
        <input className={input} aria-label={tx("Chemin de npm-api.sh")} placeholder={tx("Chemin de npm-api.sh, vide pour l'installer")} value={value.npm} onChange={(e) => set({ npm: e.target.value })} />
        {value.npm.trim() === "" && <>
          <input className={input} aria-label={tx("Adresse de l'admin de NPM vue de la machine")} placeholder="http://127.0.0.1:81" value={value.npmUrl ?? ""} onChange={(e) => set({ npmUrl: e.target.value })} />
          <p className="text-sm text-muted">{tx("Le script sera installé pour l'agent (jq requis). Le terminal demandera le compte et le mot de passe NPM : ils restent sur la machine.")}</p>
          <Box on={value.npmAuto !== false} onChange={(npmAuto) => set({ npmAuto })}>{tx("Mettre à jour npm-api.sh automatiquement : l'agent prend la version de MyServices dès qu'elle est plus récente, garde l'ancienne à côté et la remet si NPM ne répond plus. Son npm-api.conf n'est jamais touché.")}</Box>
        </>}
        {npmProblem(value) && <p className="text-sm text-warn">{tx("Chemin complet ou adresse http://hôte:port attendus : NPM reste hors de la commande tant que ce n'est pas corrigé.")}</p>}
      </div>}
    </div>
  );
}

/** What a Windows agent may read beyond the basics: the health of its physical disks (MSV_SMART) and its backup folders (MSV_BACKUP_DIRS of agent/install.ps1) */
export function AgentWindowsOptions({ value, onChange }: Readonly<{ value: AgentOptions; onChange: (v: AgentOptions) => void }>) {
  const set = (more: Partial<AgentOptions>) => onChange({ ...value, ...more });
  const dirs = value.backupDirs ?? "", typed = dirs.split(",").filter((d) => d.trim()).length, kept = winBackupDirs(dirs).length;
  return (
    <div className="mb-2">
      <Box on={!!value.smart} onChange={(smart) => set({ smart })}>{tx("Santé des disques : usure, erreurs de lecture, température et heures de marche de chaque disque physique, lues par Windows (compteurs de fiabilité). Sur une machine virtuelle, rien n'est trouvé.")}</Box>
      <Box on={!!value.backups} onChange={(backups) => set({ backups })}>{tx("Lire des dossiers de sauvegarde : noms, tailles et dates des fichiers, jamais leur contenu, toutes les 6 h. Seuls les dossiers écrits ici sont lus : MyServices ne peut pas en demander d'autres.")}</Box>
      {value.backups && <div className="mb-2 ml-6">
        <input className={input} aria-label={tx("Dossiers de sauvegarde du PC")} placeholder={tx("Dossiers complets, séparés par des virgules (ex. D:\\Backups, E:\\Save)")} value={dirs} onChange={(e) => set({ backupDirs: e.target.value })} />
        {kept < typed && <p className="mt-1 text-sm text-warn">{tx("Dossiers complets seulement (D:\\Backups), sans apostrophe, virgule ni « .. » : les autres sont ignorés.")}</p>}
        {typed === 0 && <p className="mt-1 text-sm text-muted">{tx("Aucun dossier : l'installation garde ceux déjà donnés à ce PC.")}</p>}
      </div>}
    </div>
  );
}
