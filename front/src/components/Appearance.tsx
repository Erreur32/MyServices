// Apparence (thème et sa couleur principale, logo de l'en-tête, langue, menu replié), retenue par le navigateur : dans le profil de chaque compte,
// lecture seule comprise (c'est un choix personnel, pas un réglage de l'application).
import { Check, Image, Pipette, Info, Languages, Moon, MousePointer2, MousePointerClick, Palette, PanelLeft, Sun } from "lucide-react";
import { setFlyout, setHeaderLogo, setPrimary, useFlyout, useHeaderLogo, usePrimaries, type FlyoutMode, type HeaderLogo, type Theme } from "../theme";
import { byCount, LANG, setLang, tx, type Lang } from "../lib/i18n";
import { Flag } from "./Flag";
import { Panel, PanelNotes } from "./Panel";
import { IconChoice, type IconOption } from "./IconChoice";
import { showAllHints, useHints } from "../lib/hints";
import { quiet } from "../lib/forms";
import { primaryVars } from "../lib/primaryColor";
import type { CSSProperties } from "react";

/** Réglages d'apparence tenus par App (appliqués à toute la page). */
export interface Look {
  theme: Theme;
  setTheme: (t: Theme) => void;
}

const LOGO_OPTIONS: IconOption<HeaderLogo>[] = [
  { value: "grid", label: tx("Grille sans fond"), hint: tx("La même grille, sans le carré sombre : lisible sur clair comme sur sombre"), icon: <img src={`${import.meta.env.BASE_URL}logo-grid.svg`} alt="" className="h-9 w-9" /> },
  { value: "favicon", label: tx("Favicon (grille sur fond)"), hint: tx("Le favicon tel quel : grille de services sur un carré sombre"), icon: <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-9 w-9" /> },
];

const FLYOUT_OPTIONS: IconOption<FlyoutMode>[] = [
  { value: "hover", label: tx("Au survol"), hint: tx("Les sous-pages s'ouvrent dès que la souris passe sur l'icône"), icon: <MousePointer2 size={26} aria-hidden /> },
  { value: "click", label: tx("Au clic"), hint: tx("Les sous-pages s'ouvrent seulement en cliquant sur l'icône"), icon: <MousePointerClick size={26} aria-hidden /> },
];

/** The themes, dark ones first; each preview is drawn in the theme's own colours (its « theme-<id> » class, index.css) */
const THEME_CHOICES: { id: Theme; label: string; light?: boolean }[] = [
  { id: "dark", label: tx("Sombre (MyServices)") }, { id: "github-dark", label: "GitHub Dark" }, { id: "night-owl", label: "Night Owl" },
  { id: "ayu-mirage", label: "Ayu Mirage" }, { id: "one-dark", label: "One Dark" }, { id: "nord", label: "Nord" }, { id: "dracula", label: "Dracula" },
  { id: "light", label: tx("Clair"), light: true },
];

/** The main colours offered; none is the green, yellow or red of the states */
const PRIMARIES: [string, string][] = [
  ["#3b82f6", tx("Bleu")], ["#06b6d4", tx("Cyan")], ["#14b8a6", tx("Turquoise")], ["#6366f1", tx("Indigo")],
  ["#8b5cf6", tx("Violet")], ["#ec4899", tx("Rose")], ["#f97316", tx("Orange")], ["#94a3b8", tx("Gris")],
];
/** The colours of a theme drawn apart from the page (its preview, a swatch), with the main colour chosen for it */
const painted = (hex: string | undefined, id: Theme): CSSProperties | undefined => (hex ? primaryVars(hex, id === "light") as CSSProperties : undefined);

/** The main colour of the theme in use: its own, one of a few, or any other; kept for this theme only */
function PrimaryChoice({ theme, name }: Readonly<{ theme: Theme; name: string }>) {
  const chosen = usePrimaries()[theme], other = !!chosen && !PRIMARIES.some(([hex]) => hex === chosen);
  const look = (on: boolean) => `inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border px-2.5 text-sm font-semibold transition-colors ${on ? "border-link bg-link/15 text-txt" : "border-line bg-bg2 text-muted hover:border-link hover:text-txt"}`;
  const swatch = (hex?: string) => <span className={`theme-${theme} inline-flex`} style={painted(hex, theme)} aria-hidden><span className="h-4 w-4 rounded-full bg-link" /></span>;
  return (
    <fieldset className="m-0 mt-4 border-0 border-t border-line p-0 pt-3">
      <legend className="sr-only">{tx("Couleur principale")}</legend>
      <p className="mb-2 text-sm"><b>{tx("Couleur principale")}</b> <span className="text-muted">{tx("pour le thème {0} : menu, liens et boutons", name)}</span></p>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={!chosen} onClick={() => setPrimary(theme, null)} className={look(!chosen)}>{swatch()}{tx("Celle du thème")}</button>
        {PRIMARIES.map(([hex, label]) => <button key={hex} type="button" aria-pressed={chosen === hex} onClick={() => setPrimary(theme, hex)} className={look(chosen === hex)}>{swatch(hex)}{label}</button>)}
        <label className={`relative ${look(other)}`} title={tx("Choisir n'importe quelle couleur ; elle est éclaircie ou foncée si besoin pour rester lisible")}>
          {other ? swatch(chosen) : <Pipette size={15} aria-hidden />}{tx("Autre couleur")}
          <input type="color" value={chosen ?? PRIMARIES[0][0]} onChange={(e) => setPrimary(theme, e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </label>
      </div>
    </fieldset>
  );
}

/** A small page in the theme's colours: a card with two lines of text, a link and the four state colours */
function ThemeCard({ id, label, light, primary, on, pick }: Readonly<{ primary?: string; id: Theme; label: string; light?: boolean; on: boolean; pick: () => void }>) {
  return (
    <button type="button" onClick={pick} aria-pressed={on}
      className={`group flex flex-col gap-2 rounded-xl border p-2 text-left transition-colors ${on ? "border-link bg-link/10" : "border-line hover:border-link"}`}>
      <span className={`theme-${id} block rounded-lg border border-line bg-bg p-2`} style={painted(primary, id)} aria-hidden>
        <span className="block rounded-md border border-line bg-card p-2">
          <span className="block h-1.5 w-3/4 rounded-full bg-txt" />
          <span className="mt-1.5 block h-1.5 w-1/2 rounded-full bg-muted" />
          <span className="mt-2 flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-ok" /><span className="h-2.5 w-2.5 rounded-full bg-warn" />
            <span className="h-2.5 w-2.5 rounded-full bg-bad" /><span className="h-2.5 w-2.5 rounded-full bg-link" />
            <span className="ml-auto h-1.5 w-6 rounded-full bg-link/70" />
          </span>
        </span>
      </span>
      <span className={`flex items-center gap-1.5 px-0.5 text-sm font-semibold ${on ? "text-txt" : "text-muted group-hover:text-txt"}`}>
        {light ? <Sun size={14} aria-hidden /> : <Moon size={14} aria-hidden />}{label}
        {on && <Check size={14} className="ml-auto text-link" aria-label={tx("choisi")} />}
      </span>
    </button>
  );
}

/** The information frames hidden with their cross: how many, and the way to show them again */
function HintsCard() {
  const { count } = useHints("");
  return (
    <Panel icon={Info} title={tx("Cadres d'information")} foot={<button type="button" className={quiet} disabled={!count} onClick={showAllHints}>{tx("Réafficher les cadres masqués")}</button>}>
      <PanelNotes><p className="text-muted">{count ? byCount(count, tx("{0} cadre masqué avec sa croix. Les avertissements en orange ne se masquent pas.", count), tx("{0} cadres masqués avec leur croix. Les avertissements en orange ne se masquent pas.", count)) : tx("Aucun cadre masqué. Chaque cadre d'information a une croix pour le masquer ; les avertissements en orange restent affichés.")}</p></PanelNotes>
    </Panel>
  );
}

export function Appearance({ look }: Readonly<{ look: Look }>) {
  const primaries = usePrimaries();
  return (
    <div className="flex flex-col gap-4">
      <Panel icon={Palette} title={tx("Thème")}>
        <PanelNotes>
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 2xl:grid-cols-8">
            {THEME_CHOICES.map((t) => <ThemeCard key={t.id} {...t} primary={primaries[t.id]} on={look.theme === t.id} pick={() => look.setTheme(t.id)} />)}
          </div>
          <PrimaryChoice theme={look.theme} name={THEME_CHOICES.find((t) => t.id === look.theme)!.label} />
        </PanelNotes>
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel icon={Image} title={tx("Logo de l'en-tête")}>
          <PanelNotes>
            <IconChoice label={tx("Logo de l'en-tête")} value={useHeaderLogo()} onPick={setHeaderLogo} options={LOGO_OPTIONS} />
          </PanelNotes>
        </Panel>
        <Panel icon={PanelLeft} title={tx("Menu replié")}>
          <PanelNotes>
            <IconChoice label={tx("Menu replié")} value={useFlyout()} onPick={setFlyout} options={FLYOUT_OPTIONS} />
          </PanelNotes>
        </Panel>
        <Panel icon={Languages} title={tx("Langue")}>
          <PanelNotes>
            <div className="flex flex-wrap gap-2">
              {([["fr", "Français"], ["en", "English"]] as [Lang, string][]).map(([l, label]) => (
                <button key={l} type="button" onClick={() => l !== LANG && setLang(l)} aria-pressed={LANG === l}
                  className={`flex w-44 items-center gap-3 rounded-xl border p-3 text-left text-sm font-semibold ${LANG === l ? "border-link bg-link/10 text-txt" : "border-line text-muted hover:border-link hover:text-txt"}`}>
                  <Flag lang={l} className="h-6 w-9" />{label}
                </button>
              ))}
            </div>
          </PanelNotes>
        </Panel>
        <HintsCard />
      </div>
    </div>
  );
}
