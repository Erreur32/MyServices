// The kinds of alert whose source is not linked: no rule can fire on them yet (msv/alerts/alerts.py KINDS, msv/collect/watcher.py).
// The rule forms grey them and list them last; they stay selectable, for a rule set up before its source.
import { f2bSources } from "./fail2ban";
import { tx } from "./i18n";
import type { Snapshot } from "../api";
import { portsShown } from "./tabs";
import { webMachines } from "./webTraffic";

export function unlinkedKinds(snap: Snapshot): Set<string> {
  const d = snap.data, off = new Set<string>();
  const add = (on: boolean, ...kinds: string[]) => { if (!on) kinds.forEach((k) => off.add(k)); };
  add(f2bSources(d.security).length > 0, "menace");   // BanviewR
  add((d.services_status ?? []).some((c) => c.connector === "nextcloud"), "nextcloud");
  add(webMachines(snap.health).length > 0, "web_pic", "aspiration");   // NPM logs read by an agent or SSH
  add(!!d.dns, "dns");
  add(portsShown(snap), "appareil");   // a network tool that lists devices
  add((d.virtualization ?? []).length > 0, "vm_arret", "stockage");
  add(!!snap.backups, "sauvegarde");   // a followed set
  return off;
}

interface Kinds { kinds: { id: string; label: string; group: string }[]; groups: Record<string, string> }

/** What a rule warns about, in few words: « All events », a whole group by its name, else each kind; none chosen = all */
export function kindTags(chosen: string[], { kinds, groups }: Kinds): string[] {
  const on = new Set(chosen);
  if (!on.size || kinds.every((k) => on.has(k.id))) return [tx("Tous les événements")];
  return Object.entries(groups).flatMap(([g, name]) => {
    const all = kinds.filter((k) => k.group === g), picked = all.filter((k) => on.has(k.id));
    return all.length > 1 && picked.length === all.length ? [tx("{0} : tout", name)] : picked.map((k) => k.label);
  });
}

/** The kinds of one group, the ones with a source first */
export const linkedFirst = <T extends { id: string }>(kinds: T[], off: ReadonlySet<string>): T[] =>
  kinds.toSorted((a, b) => Number(off.has(a.id)) - Number(off.has(b.id)));
