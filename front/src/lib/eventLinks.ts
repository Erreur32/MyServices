// History › Events: the page each event leads to, the one that shows what it talks about (the machine and its tab, the service, the
// connectors, the VMs, Fail2ban). None when the thing is gone or has no page of its own.
import { splitHostName } from "./format";
import { serviceKey } from "./servicesHidden";
import type { Health, Host, StoredEvent } from "../types";

const MACHINE_TAB: Record<string, string> = { ssh_down: "/acces", ssh_ok: "/acces", maj_machine: "/systeme", maj_logiciel: "/systeme" };
const GONE = new Set(["disparu"]);

/** The address (an IP) of a machine named by its health id (« tower ») */
function healthIp(id: string, health: Health | null): string {
  return splitHostName(health?.hosts.find((h) => h.id === id)?.name ?? "")[1];
}

/** The page of a machine named in a key, on the tab that explains the event */
function machinePage(e: StoredEvent, ip: string): string | null {
  return ip ? `#machines/${ip}${MACHINE_TAB[e.kind] ?? ""}` : null;
}

/** The address an event leads to; null when it has no page */
export function eventHref(e: StoredEvent, hosts: Host[], health: Health | null): string | null {
  if (GONE.has(e.kind)) return null;
  const [head, ...rest] = e.key.split(":"), tail = rest.join(":");
  switch (head) {
    case "machine": return machinePage(e, tail);
    case "agent_silencieux": return tail ? `#machines/${tail}/agent` : null;
    case "health": case "maj_machine": return machinePage(e, healthIp(tail, health));
    case "maj_logiciel": return machinePage(e, healthIp(rest[0] ?? "", health));
    case "connecteur": return "#settings/connectors";
    case "vm": return "#virtualization";
    case "jail_hausse": case "menace": return "#security/fail2ban";
    default: {
      const r = hosts.find((h) => `${h.type}:${h.id}` === e.key);   // a service: proxy:12, local:10.0.0.5:8080, proxy:npm_x/8
      return r ? `#services/all/${encodeURIComponent(serviceKey(r))}` : null;
    }
  }
}
