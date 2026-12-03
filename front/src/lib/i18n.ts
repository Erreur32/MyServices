// Langue de la page (FR par défaut, EN) : le texte français sert de clé, `tx("…")` rend la traduction.
// Paramètres positionnels : tx("il y a {0} min", n). Langue choisie une fois au chargement (navigateur, sinon
// choix gardé) : un changement recharge la page, donc tx() peut servir aussi dans les constantes de module.
import { EN } from "./en";

export type Lang = "fr" | "en";
const KEY = "myservices-lang";

function detect(): Lang {
  if (typeof localStorage === "undefined") return "fr"; // hors navigateur (tests, build) : français, la langue des clés
  const saved = localStorage.getItem(KEY);
  if (saved === "fr" || saved === "en") return saved;
  const nav = navigator.language || "fr";
  return nav.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export const LANG: Lang = detect();
export const LOCALE = LANG === "fr" ? "fr-FR" : "en-GB";

export function tx(fr: string, ...args: unknown[]): string {
  const s = LANG === "fr" ? fr : EN[fr] ?? fr;
  return args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)]) : m)) : s;
}

/** Plural by the rule of the page's language: French 0 and 1 are singular, English only 1 (« 0 files ») */
const isPlural = (n: number, lang: Lang = LANG): boolean => (lang === "fr" ? n > 1 : n !== 1);

/** « 3 services » / « 1 service », translated (both French forms are keys of lib/en.ts) */
export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n} ${tx(isPlural(n) ? many : word)}`;
}

/** The singular or the plural text, by count: byCount(n, tx("…", n), tx("…", n)) */
export function byCount<T>(n: number, one: T, many: T, lang: Lang = LANG): T {
  return isPlural(n, lang) ? many : one;
}

export function setLang(lang: Lang): void {
  localStorage.setItem(KEY, lang);
  location.reload();
}
