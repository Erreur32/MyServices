// Alertes, in the side menu: five sub-pages over the same channels. The alerts warn of a problem (rules on the events); the
// notifications are messages one composes (reports of machines at a set time, filtered live events). What was sent: both, one page.
import { useEffect, useMemo, type ReactNode } from "react";
import type { Snapshot } from "../api";
import { OffKinds } from "../components/OffKinds";
import { unlinkedKinds } from "../lib/alertKinds";
import { showInUrl } from "../lib/settingsNav";
import { Alerts } from "./Alerts";
import { Notifications } from "./Notifications";

const PARTS = ["channels", "rules", "notifications", "examples", "sent"] as const;
type Part = (typeof PARTS)[number];

/** #settings/alerts/<part>; the old « alerts » sub-tab opens the channels, a bare address too */
function partOf(v?: string): Part {
  return PARTS.find((p) => p === v) ?? "channels";
}

export function NotificationsHub({ snap }: Readonly<{ snap: Snapshot }>) {
  const part = partOf(location.hash.split("/")[2]);
  const off = useMemo(() => unlinkedKinds(snap), [snap]);
  useEffect(() => showInUrl(`settings/alerts/${part}`, true), [part]);
  let page: ReactNode;
  if (part === "notifications" || part === "examples") page = <Notifications part={part} />;
  else if (part === "sent") page = <div className="flex flex-col gap-4"><Alerts part="sent" /><Notifications part="sent" /></div>;
  else page = <Alerts part={part} />;
  return <OffKinds.Provider value={off}>{page}</OffKinds.Provider>;
}
