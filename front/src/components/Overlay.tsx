import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { quiet } from "../lib/forms";
import { tx } from "../lib/i18n";

/** Max width of the window: very large (wide), large (medium) or the default one */
function widthClass(wide?: boolean, medium?: boolean): string {
  if (wide) return "max-w-[110rem]";
  return medium ? "max-w-6xl" : "max-w-2xl";
}

/** Fenêtre par-dessus la page : se ferme avec Échap, le bouton ou un clic à côté. Fond presque opaque et flou : la page derrière ne distrait pas de la fenêtre.
 *  `form` : une fenêtre qui porte un formulaire à enregistrer ne se ferme que par ses propres boutons (Enregistrer, Annuler) : ni Échap, ni clic à
 *  côté, ni bouton « Fermer », pour qu'aucune saisie ne se perde par accident. */
export function Overlay({ title, onClose, children, wide, medium, actions, form }: Readonly<{ title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean; medium?: boolean; actions?: ReactNode; form?: boolean }>) {
  useEffect(() => {
    if (form) return undefined;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [onClose, form]);
  return (
    <div className="fixed inset-0 z-50 grid items-start justify-items-center overflow-y-auto p-4 sm:pt-[6vh]">
      {/* the dark backdrop is a real button: a click beside the window closes it (Escape and « Close » do too) */}
      {form ? <div className="fixed inset-0 bg-black/90 backdrop-blur-md" aria-hidden /> : <button type="button" tabIndex={-1} aria-label={tx("Fermer")} className="fixed inset-0 cursor-default bg-black/90 backdrop-blur-md" onClick={onClose} />}
      <dialog open aria-modal="true" className={`relative m-0 w-full ${widthClass(wide, medium)} rounded-2xl border border-link/40 bg-card p-4 text-txt shadow-2xl ring-1 ring-black/40`}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-bold">{title}</h2>
          <span className="flex shrink-0 items-center gap-2">{actions}{!form && <button type="button" className={quiet} onClick={onClose} aria-label={tx("Fermer")}><X size={14} />{tx("Fermer")}</button>}</span>
        </div>
        {children}
      </dialog>
    </div>
  );
}
