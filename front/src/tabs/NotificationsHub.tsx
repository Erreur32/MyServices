// Notifications, in the side menu, three pages: the channels (where it goes), the messages (what is sent and when), the sendings.
import { useEffect, useMemo } from "react";
import type { Snapshot } from "../api";
import { OffKinds } from "../components/OffKinds";
import { unlinkedKinds } from "../lib/alertKinds";
import { useRoute } from "../lib/route";
import { showInUrl } from "../lib/settingsNav";
import { Alerts } from "./Alerts";
import { Messages } from "./Messages";

type Part = "channels" | "messages" | "sent";
/** The pages that became « Messages »: their addresses still open it */
const MOVED = new Set(["rules", "notifications", "examples"]);

/** #settings/alerts/<part>; a bare address opens the channels */
export function partOf(v?: string): Part {
  if (v === "sent") return v;
  return v === "messages" || MOVED.has(v ?? "") ? "messages" : "channels";
}

export function NotificationsHub({ snap }: Readonly<{ snap: Snapshot }>) {
  const part = partOf(useRoute().split("/")[2]);
  const off = useMemo(() => unlinkedKinds(snap), [snap]);
  useEffect(() => showInUrl(`settings/alerts/${part}`, true), [part]);
  return <OffKinds.Provider value={off}>{part === "messages" ? <Messages /> : <Alerts key={part} part={part} />}</OffKinds.Provider>;
}
