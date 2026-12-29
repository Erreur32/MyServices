import { useEffect, useState } from "react";
import { read } from "../api";
import type { Snapshot } from "../api";
import { savedFor } from "../lib/savedFor";
import type { ConnectorsState, Proposal } from "../types";

export interface Tools { linked: number; found: Proposal[] }

/** The connectors in service, and the applications recognised (running) that have none yet; null until read */
export function useTools(snap: Snapshot, rev: number): Tools | null {
  const [state, setState] = useState<ConnectorsState | null>(null);
  useEffect(() => { read<ConnectorsState>("connectors/settings").then(setState).catch(() => undefined); }, [snap.data.generated, rev]);
  if (!state) return null;
  return {
    linked: state.instances.filter((i) => i.enabled).length,
    found: (snap.data.proposals ?? []).filter((x) => x.running !== false && !savedFor(x, state.instances)),
  };
}
