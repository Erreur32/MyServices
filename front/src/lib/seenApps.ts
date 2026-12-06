import type { Data } from "../types";

/** Connector type -> the app key MyServices gives the same product (msv/machines/known_apps.py) */
const CONNECTOR_APP: Record<string, string> = { "home-assistant": "homeassistant", "proxmox-backup": "pbs" };

/** The apps seen on the network, each with where it was seen first (machine name, else address): recognised on a service (port, page title,
 *  process), proposed as a connector, or read as a virtualization host. Used to show the sources a user really has. */
export function seenApps(d: Pick<Data, "hosts" | "detected_apps" | "virtualization">): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (key: string | null | undefined, where: string | null | undefined) => { if (key && !(key in out)) out[key] = where ?? ""; };
  for (const r of d.hosts ?? []) add(r.app?.key, r.machine || r.ip);
  for (const p of d.detected_apps ?? []) add(CONNECTOR_APP[p.connector] ?? p.connector, p.machine || p.ip);
  for (const v of d.virtualization ?? []) if (v.connector === "proxmox") add("proxmox", v.label || v.name);
  return out;
}
