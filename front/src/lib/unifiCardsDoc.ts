// The reading behind the UniFi page: GET unifi/cards, the devices with their port tables.
import { useCallback, useState } from "react";
import { read } from "../api";
import { usePoll } from "./polling";

export interface CardsDoc { source: string | null; devices: Record<string, unknown>[]; at: number; error: string }

const LIVE_REFRESH_MS = 30_000;   // each reading asks the controller behind the source: calm on purpose

/** The UniFi devices, read again while the tab is open (the « Equipment » and « Cards » tabs) */
export function useCardsDoc(): { doc: CardsDoc | null; failed: boolean } {
  const [doc, setDoc] = useState<CardsDoc | null>(null), [failed, setFailed] = useState(false);
  const load = useCallback(() => { read<CardsDoc>("unifi/cards").then((d) => { setDoc(d); setFailed(false); }).catch(() => setFailed(true)); }, []);
  usePoll(load, LIVE_REFRESH_MS);
  return { doc, failed };
}
