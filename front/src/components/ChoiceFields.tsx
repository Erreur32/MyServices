// Backups › add: the name and alert threshold of a chosen job, group or run, the same on every source page (Proxmox, PBS, Synology, Veeam, folders).
import { input } from "../lib/forms";
import { tx } from "../lib/i18n";

export function ChoiceFields<C extends { label: string; age: string }>({ c, set }: Readonly<{ c: C; set: (c: C) => void }>) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input className={`${input} !w-56 py-1 text-xs`} value={c.label} maxLength={80} aria-label={tx("Nom")} onChange={(e) => set({ ...c, label: e.target.value })} />
      <label className="flex items-center gap-1 text-xs text-dim">{tx("alerte après")}
        <input className={`${input} !w-16 py-1 text-xs`} type="number" min={0.1} max={365} step="any" value={c.age} aria-label={tx("Âge maximum en jours")}
          onChange={(e) => set({ ...c, age: e.target.value })} />{tx("j")}
      </label>
    </div>
  );
}
