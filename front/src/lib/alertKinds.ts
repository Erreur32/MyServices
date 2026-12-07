// The kinds of alert whose source is not linked: no rule can fire on them yet (msv/alerts/alerts.py KINDS, msv/collect/watcher.py).
// The rule forms grey them and list them last; they stay selectable, for a rule set up before its source.
import { f2bSources } from "./fail2ban";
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

/** The kinds of one group, the ones with a source first */
export const linkedFirst = <T extends { id: string }>(kinds: T[], off: ReadonlySet<string>): T[] =>
  kinds.toSorted((a, b) => Number(off.has(a.id)) - Number(off.has(b.id)));
