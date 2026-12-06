// A page's « what is it for, how to use it » window, opened by an info icon next to its title.
import { Info } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Overlay } from "./Overlay";

export function PageHelp({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="inline-flex text-dim hover:text-link" onClick={() => setOpen(true)} title={title} aria-label={title}><Info size={16} aria-hidden /></button>
      {open && (
        <Overlay title={<><Info size={18} aria-hidden />{title}</>} onClose={() => setOpen(false)} medium>
          <div className="mt-3 flex flex-col gap-3 text-sm leading-relaxed [&_b]:text-txt">{children}</div>
        </Overlay>
      )}
    </>
  );
}
