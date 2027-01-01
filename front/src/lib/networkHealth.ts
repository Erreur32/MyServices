// « Network health » of the home page: three checks worked out from what is already read, no request of its own. A check without a source
// (no Internet box, no UniFi, no local DNS) is left out, and so is a box that does not answer: the connectors' figure already says it.
import type { Snapshot } from "../api";
import { serverUp } from "./dnsState";
import { plural, tx } from "./i18n";
import { networkCounts } from "./statsExtra";

/** fault: what is wrong, null when all is well; cut: nothing gets through any more */
export interface NetworkCheck { label: string; fault: string | null; cut: boolean }

export function networkHealth(snap: Snapshot): NetworkCheck[] {
  const out: NetworkCheck[] = [];
  const lines = (snap.data.services_status ?? []).filter((c) => c.ok && !c.stale && typeof c.box?.connected === "boolean");
  if (lines.length > 0) {
    const off = lines.filter((c) => !c.box?.connected).length, cut = off === lines.length;
    out.push({ label: tx("Internet"), fault: off ? plural(off, "ligne Internet coupée", "lignes Internet coupées") : null, cut });
  }
  const gear = networkCounts(snap), lost = gear.devices - gear.online;
  if (gear.devices > 0) out.push({ label: tx("équipements"), fault: lost ? plural(lost, "équipement hors ligne", "équipements hors ligne") : null, cut: false });
  const servers = Object.values(snap.data.dns?.servers ?? {}), silent = servers.filter((s) => !serverUp(s)).length;
  if (servers.length > 0) out.push({ label: tx("DNS"), fault: silent ? plural(silent, "DNS en défaut", "DNS en défaut") : null, cut: silent === servers.length });
  return out;
}

/** The figure, the line under it and the colour; null without any source */
export function networkFigure(checks: NetworkCheck[]): { n: string; sub: string; tone: "ok" | "warn" | "bad" } | null {
  if (!checks.length) return null;
  const faults = checks.filter((c) => c.fault), worst = faults.some((c) => c.cut) ? "bad" : "warn";
  return { n: `${checks.length - faults.length}/${checks.length}`, sub: (faults.length ? faults.map((c) => c.fault) : checks.map((c) => c.label)).join(", "), tone: faults.length ? worst : "ok" };
}
