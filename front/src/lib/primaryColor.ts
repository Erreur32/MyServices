// The main colour of a theme chosen by the reader: from any colour, one that reads as a link on the cards and one that carries white text (buttons).
export type Rgb = [number, number, number];

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);
/** The colour written again from its number: what is kept in the browser is never the text that was received */
export const cleanHex = (hex: string): string => `#${Number.parseInt(hex.slice(1), 16).toString(16).padStart(6, "0")}`;
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;

const channel = (v: number): number => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgb): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
export function contrast(a: Rgb, b: Rgb): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const WHITE: Rgb = [255, 255, 255], BLACK: Rgb = [0, 0, 0];
const DARK_CARD: Rgb = [59, 66, 82];   // the lightest card of the dark themes (Nord): what reads on it reads on the others
const READABLE = 4.5;

/** The colour moved towards white or black, by small steps, until it reads against `ground` */
function readable(color: Rgb, ground: Rgb, towards: Rgb): Rgb {
  for (let t = 0; t < 1; t += 0.02) {
    const c = color.map((v, i) => Math.round(v + (towards[i] - v) * t)) as Rgb;
    if (contrast(c, ground) >= READABLE) return c;
  }
  return towards;
}

/** The variables of index.css a chosen colour writes over (channels, as Tailwind reads them) */
export function primaryVars(hex: string, light: boolean): Record<"--link" | "--accent" | "--zone", string> {
  const link = (light ? readable(rgb(hex), WHITE, BLACK) : readable(rgb(hex), DARK_CARD, WHITE)).join(" ");
  return { "--link": link, "--accent": readable(rgb(hex), WHITE, BLACK).join(" "), "--zone": link };
}
