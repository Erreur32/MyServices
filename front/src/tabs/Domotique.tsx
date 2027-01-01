// « Domotique et caméras »: the Diagnostic of the whole entry, then one sub-page per brand (Netatmo, Tapo), each shown only when its connector reads
// something. The camera pages of the same entry keep their own address (#stream/…, Video.tsx).
import { Plug } from "lucide-react";
import type { Snapshot } from "../api";
import { Empty } from "../components/ui";
import { hasDomotique } from "../lib/domotique";
import { tx } from "../lib/i18n";
import { usePageView } from "../lib/route";
import { hasTapo } from "../lib/tapo";
import { DomotiqueDiagnostic } from "./DomotiqueDiagnostic";
import { Netatmo } from "./Netatmo";
import { Tapo } from "./Tapo";
import { linkBtn } from "../lib/forms";

const VIEWS = ["overview", "netatmo", "tapo"] as const;

const Nothing = ({ children, admin }: Readonly<{ children: React.ReactNode; admin: boolean }>) => (
  <div className="py-4"><Empty>{children}</Empty>
    {admin && <a href="#settings/connectors" className={`${linkBtn} mt-3`}><Plug size={14} aria-hidden />{tx("Connecteurs")}</a>}
  </div>
);

export function Domotique({ snap, route }: Readonly<{ snap: Snapshot; route: string }>) {
  const view = usePageView(route, "domotique", VIEWS, "overview"), part = route.split("/")[2], admin = snap.me.role === "admin";
  if (view === "overview") return <DomotiqueDiagnostic snap={snap} />;
  if (view === "tapo") return hasTapo(snap) ? <Tapo snap={snap} part={part} /> : <Nothing admin={admin}>{tx("Aucun appareil Tapo lu : relie le connecteur Tapo dans Connecteurs.")}</Nothing>;
  return hasDomotique(snap) ? <Netatmo snap={snap} part={part} /> : <Nothing admin={admin}>{tx("Aucun appareil lu : relie le connecteur Netatmo ou Home Assistant dans Connecteurs.")}</Nothing>;
}
