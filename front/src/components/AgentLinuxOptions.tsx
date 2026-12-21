// What a Linux agent may read beyond the basics, chosen before copying its command: each box adds an option of agent/install.sh to the command.
import type { ReactNode } from "react";
import { backupDirs, boxHelp, npmProblem, winBackupDirs, type AgentOptions } from "../lib/agentCommand";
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
  const h = boxHelp(), auto = !!value.auto, showDirs = auto || !!value.backups;
  const dirs = value.backupDirs ?? "", wrongDirs = dirs.trim() !== "" && backupDirs(dirs).length !== dirs.split(/[\s,]+/).filter(Boolean).length;
  return (
    <div className="mb-2">
      <InfoNote className="mb-2">
        <p>{tx("Chaque case donne un droit de lecture à l'agent. Laissez « Détecter » coché : l'installation ne donne que les droits utiles à cette machine.")}</p>
        <p>{tx("Pour changer plus tard : nouvelle commande, relancée sur la machine. Elle remplace l'installation sans rien casser.")}</p>
      </InfoNote>
      <Box on={auto} onChange={(on) => set({ auto: on })}>{h.auto}</Box>
      {!auto && <div className="ml-6">
        <Box on={!!value.sudo} onChange={(sudo) => set({ sudo })}>{h.sudo}</Box>
        <Box on={!!value.smart} onChange={(smart) => set({ smart })}>{h.smart}</Box>
        <Box on={!!value.dns} onChange={(dns) => set({ dns })}>{h.dns}</Box>
        <Box on={!!value.backups} onChange={(backups) => set({ backups })}>{h.backups}</Box>
      </div>}
      {showDirs && <div className="mb-2 ml-6">
        <input className={input} aria-label={tx("Autres dossiers de sauvegarde")} placeholder={tx("Autres dossiers, séparés par des virgules (facultatif)")} value={dirs} onChange={(e) => set({ backupDirs: e.target.value })} />
        {wrongDirs && <p className="mt-1 text-sm text-warn">{tx("Chemins complets seulement, sans espace ni caractère spécial : les autres sont ignorés.")}</p>}
      </div>}
      <p className="mb-1 text-sm font-bold">{tx("À cocher seulement si la machine les a :")}</p>
      <Box on={!!value.docker} onChange={(docker) => set({ docker })}>{h.docker}</Box>
      <Box on={value.npm !== undefined} onChange={(on) => set({ npm: on ? "" : undefined })}>{auto ? tx("Nginx Proxy Manager : avec « Détecter », il est proposé dans le terminal s'il tourne dans Docker sur la machine. Cochez seulement pour donner vous-même le chemin de npm-api.sh ou une autre adresse.") : h.npm}</Box>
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
  const h = boxHelp(), dirs = value.backupDirs ?? "", typed = dirs.split(",").filter((d) => d.trim()).length, kept = winBackupDirs(dirs).length;
  return (
    <div className="mb-2">
      <Box on={!!value.smart} onChange={(smart) => set({ smart })}>{h.winSmart}</Box>
      <Box on={!!value.backups} onChange={(backups) => set({ backups })}>{h.winBackups}</Box>
      {value.backups && <div className="mb-2 ml-6">
        <input className={input} aria-label={tx("Dossiers de sauvegarde du PC")} placeholder={tx("Dossiers complets, séparés par des virgules") + String.raw` (D:\Backups, E:\Save)`} value={dirs} onChange={(e) => set({ backupDirs: e.target.value })} />
        {kept < typed && <p className="mt-1 text-sm text-warn">{tx("Dossiers complets seulement, sans apostrophe, virgule ni « .. » : les autres sont ignorés.")}</p>}
        {typed === 0 && <p className="mt-1 text-sm text-muted">{tx("Aucun dossier : l'installation garde ceux déjà donnés à ce PC.")}</p>}
      </div>}
    </div>
  );
}
