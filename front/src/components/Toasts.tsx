import { useEffect, useState } from "react";
import { tx } from "../lib/i18n";
import { dismiss, subscribe, type Toast } from "../lib/toast";

/** The green pills of lib/toast: fixed at the top centre, above the windows, one line each; a click closes one.
 *  Under the header (top-20): its middle holds the orb of a pass or of an update notice, which a pill higher up would hide */
export function Toasts() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => subscribe(setList), []);
  return (
    <output aria-live="polite" className="pointer-events-none fixed inset-x-0 top-20 z-[60] flex flex-col items-center gap-2 px-4">
      {list.map((t) => (
        <button key={t.id} type="button" onClick={() => dismiss(t.id)} title={`${t.text} (${tx("clic : fermer")})`}
          className="pointer-events-auto max-w-[min(40rem,90vw)] truncate whitespace-nowrap rounded-full border border-ok/40 bg-card px-4 py-2 text-sm font-semibold text-ok shadow-lg">
          ✓ {t.text}
        </button>
      ))}
    </output>
  );
}
