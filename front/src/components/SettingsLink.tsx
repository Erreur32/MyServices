// « Open the settings of this » everywhere: the same small sliders icon (as in the Machines table), the name in its tooltip. Editing in place
// keeps the pencil; a page's way back is BackButton. With onClick, it opens the thing's window (lib/editors) instead of a page.
import { SlidersHorizontal } from "lucide-react";
import { tx } from "../lib/i18n";

const LOOK = "inline-grid h-6 w-6 place-items-center rounded-md text-dim no-underline hover:bg-bg2 hover:text-txt";

export function SettingsLink({ href, of, onClick }: Readonly<{ href?: string; of?: string; onClick?: () => void }>) {
  const label = of ? tx("Réglages de {0}", of) : tx("Réglages");
  if (onClick) return <button type="button" aria-label={label} title={label} className={LOOK} onClick={onClick}><SlidersHorizontal size={14} aria-hidden /></button>;
  return (
    <a href={href} aria-label={label} title={label} className={LOOK}>
      <SlidersHorizontal size={14} aria-hidden />
    </a>
  );
}
