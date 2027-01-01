// The dots of each « Diagnostic » of the side menu: the troubles its page lists under « À regarder », red and yellow, worked out by the same functions,
// so that the dot and the page agree. Nothing to look at: no dot.
import { useEffect, useMemo, useState } from "react";
import { read, type Snapshot } from "../api";
import { accessFindings } from "../lib/accessFindings";
import { aiAlerts, aiCards, aiGpus } from "../lib/ai";
import { advice, cloudflareZones, hasCloudflare } from "../lib/cloudflare";
import { dnsRows } from "../lib/dnsCompare";
import { hasNetwork } from "../lib/network";
import { kept, securityFindings, trafficFindings, type Finding } from "../lib/securityFindings";
import { backupsToLook } from "../tabs/Backups";
import { dnsIssues } from "../tabs/Dns";
import { homeToLook } from "../tabs/DomotiqueDiagnostic";
import { textOf, type Doc } from "../tabs/NetworkDiagnostic";
import { trafficIssues } from "../tabs/Traffic";
import { familyIssues } from "./FamilyCards";
import type { Issue } from "./PageFrame";
import { useAccessData } from "./SecurityAccess";
import type { Dots } from "./Sidebar";

type Trouble = Pick<Issue, "sev" | "title" | "detail">;
type NetworkFindings = Pick<Doc, "findings">;

const DETAIL_MAX = 90;   // a line can name tens of things: the page tells them all
const shorten = (text: string) => (text.length > DETAIL_MAX ? `${text.slice(0, DETAIL_MAX - 1).trimEnd()}…` : text);
const line = (t: Trouble) => (t.detail ? `**${t.title}** : ${shorten(t.detail)}` : `**${t.title}**`);

function dotsOf(list: Trouble[]): Dots {
  const of = (sev: Trouble["sev"]) => list.filter((t) => t.sev === sev).map(line);
  return { crit: of("bad"), warn: of("warn") };
}

/** What the network page reports, without the accepted findings nor the ones only good to know */
const networkTroubles = (doc: NetworkFindings | null): Trouble[] => (doc?.findings ?? []).flatMap((f): Trouble[] => (
  f.accepted || f.severity === "info" ? [] : [{ sev: f.severity, title: [f.device, f.port].filter((x) => x != null).join(" · "), detail: textOf(f) }]));

const cloudflareTroubles = (s: Snapshot): Trouble[] => (hasCloudflare(s) ? advice(cloudflareZones(s)) : [])
  .filter((a) => a.tone === "warn").map((a) => ({ sev: "warn", title: a.title, detail: a.who.join(", ") }));

/** By menu entry id; `network` and `access` are read apart from the snapshot */
export function diagnosticDots(s: Snapshot, network: NetworkFindings | null, access: Finding[]): Record<string, Dots> {
  return {
    "network-diagnostic": dotsOf(networkTroubles(network)),
    "dns-servers": dotsOf(s.data.dns ? dnsIssues(dnsRows(s, s.data.dns)) : []),
    "traffic-overview": dotsOf(trafficIssues(kept(s, trafficFindings(s)))),
    "cloudflare-overview": dotsOf(cloudflareTroubles(s)),
    "domotique-overview": dotsOf(homeToLook(s)),
    "ai-overview": dotsOf(familyIssues(aiAlerts(aiCards(s), aiGpus(s)))),
    "security-overview": dotsOf(securityFindings(s, access)),
    "backups-overview": dotsOf(s.backups ? backupsToLook(s.backups, () => undefined) : []),
  };
}

/** The same, kept up to date: the network findings and the accounts are read again after each collection */
export function useDiagnosticDots(snap: Snapshot): Record<string, Dots> {
  const at = snap.data.generated, networked = hasNetwork(snap);
  const [network, setNetwork] = useState<NetworkFindings | null>(null);
  const access = useAccessData(snap.me.role === "admin", at);
  useEffect(() => {
    if (networked) read<Doc>("network/diagnostics").then(setNetwork).catch(() => undefined);   // a failed reading keeps the last one
  }, [networked, at]);
  return useMemo(() => diagnosticDots(snap, network, access ? accessFindings(access, Math.floor(Date.now() / 1000)) : []), [snap, network, access]);
}
