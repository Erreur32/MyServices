// The flag of a country (ISO 3166 two-letter code), as an SVG file: flag emojis do not show on Windows. Each flag is its own small file
// (country-flag-icons, MIT), fetched only when it is shown.
import { countryName } from "../lib/cloudflare";

const DIR = "../../node_modules/country-flag-icons/3x2/";
const FLAGS = import.meta.glob<string>("../../node_modules/country-flag-icons/3x2/*.svg", { query: "?no-inline", import: "default", eager: true });

/** The URL of a country's flag, undefined for an unknown code */
export const flagUrl = (code?: string | null): string | undefined => (code && /^[a-z]{2}$/i.test(code) ? FLAGS[`${DIR}${code.toUpperCase()}.svg`] : undefined);

export function CountryFlag({ code, className = "h-3 w-[18px]" }: Readonly<{ code?: string | null; className?: string }>) {
  const src = flagUrl(code);
  return src ? <img src={src} alt="" title={countryName(code!)} loading="lazy" className={`${className} shrink-0 rounded-[2px] object-cover ring-1 ring-black/20`} /> : null;
}
