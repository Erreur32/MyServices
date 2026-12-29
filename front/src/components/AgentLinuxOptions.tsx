// What a Linux agent may read beyond the basics, chosen before copying its command: each box adds an option of agent/install.sh to the command.
import type { ReactNode } from "react";
import { backupDirs, boxHelp, winBackupDirs, type AgentOptions } from "../lib/agentCommand";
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
      <p className="mb-1 text-sm font-bold">{tx("À cocher seulement si la machine l'a :")}</p>
      <Box on={!!value.docker} onChange={(docker) => set({ docker })}>{h.docker}</Box>
      <InfoNote className="mt-2">{tx("Nginx Proxy Manager se règle dans son connecteur (Réglages › Connecteurs, « Agent Machine ») : il donne la commande à coller. Le DNS local n'est lu que si un connecteur AdGuard Home ou « DNS local » le demande.")}</InfoNote>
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
