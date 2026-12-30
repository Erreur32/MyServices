// « Internet box » page: a box reading in words. A field the connector left null gives no line, and a line that is down shows no current rate.
import { rateText } from "./bandwidth";
import { dur } from "./format";
import { tx } from "./i18n";
import type { BoxReading } from "../types";

export interface BoxFigure { label: string; value: string; tone?: "warn" }

const LINES = (): Record<NonNullable<BoxReading["line"]>, string> => ({ fibre: tx("fibre"), dsl: "DSL", cable: tx("câble"), mobile: "4G/5G", satellite: tx("satellite") });

export const lineName = (line: BoxReading["line"]): string | undefined => (line ? LINES()[line] : undefined);

/** A rate of the box (bit/s) as text; undefined when it did not tell */
export const boxRate = (bits: number | null): string | undefined => (bits == null ? undefined : rateText(bits / 1000));

/** The state of the connection, with the type of line; null when the box does not tell */
export function boxState(b: BoxReading): { tone: "ok" | "bad"; label: string } | null {
  if (b.connected == null) return null;
  const name = lineName(b.line), state = b.connected ? tx("en ligne") : tx("coupée");
  return { tone: b.connected ? "ok" : "bad", label: name ? `${state} · ${name}` : state };
}

/** Current rates (down, up), hidden while the line is down: the counters of a line that is off say nothing */
export function currentRates(b: BoxReading): [string | undefined, string | undefined] {
  return b.connected === false ? [undefined, undefined] : [boxRate(b.down_bps), boxRate(b.up_bps)];
}

/** Share of the line in use, 0 to 100; null without both figures */
export function lineShare(rate: number | null, max: number | null): number | null {
  return rate == null || !max ? null : Math.min(100, (100 * rate) / max);
}

/** The strip of facts under the top of the sheet. `uptime`: how long the box itself has been on, when it does not tell how long the line has been up */
export function boxFacts(b: BoxReading, publicIp: string | null = b.public_ip, uptime?: number): BoxFigure[] {
  const all: BoxFigure[] = [];
  const add = (label: string, value: string | null | undefined, tone?: "warn") => { if (value) all.push({ label, value, ...(tone ? { tone } : {}) }); };
  add(tx("IP publique"), publicIp);
  if (b.uptime_s != null) add(tx("Connectée depuis"), dur(b.uptime_s));
  else if (uptime != null) add(tx("Allumée depuis"), dur(uptime));
  add(tx("Appareils actifs"), b.devices == null ? undefined : String(b.devices));
  add(tx("Wi-Fi"), wifiWord(b));
  add(tx("Température"), temperatureWord(b));
  add("Firmware", b.firmware);
  if (b.update_available != null) add(tx("Mise à jour"), updateWord(b) ?? tx("à jour"), b.update_available ? "warn" : undefined);
  return all;
}

/** The brand of the box: from its model first (the generic UPnP connector reads any box), then from its connector */
const BRANDS: [RegExp, string][] = [
  [/freebox/i, "Free"], [/livebox/i, "Orange"], [/bbox/i, "Bouygues Telecom"], [/sfr/i, "SFR"], [/fritz/i, "FRITZ!"], [/swisscom/i, "Swisscom"], [/connect.?box/i, "Compal"],
];
export function boxBrand(connector: string, model: string | null): string | null {
  const of = (text: string) => BRANDS.find(([rx]) => rx.test(text))?.[1];
  return of(model ?? "") ?? of(connector) ?? null;
}

export const temperatureWord = (b: BoxReading): string | undefined => (b.temperature == null ? undefined : `${Math.round(b.temperature)} °C`);

export function wifiWord(b: BoxReading): string | undefined {
  if (b.wifi == null) return undefined;
  return b.wifi ? tx("actif") : tx("coupé");
}

/** The firmware on offer: its version when the box names it */
export function updateWord(b: BoxReading): string | undefined {
  if (!b.update_available) return undefined;
  return b.latest_firmware ? `→ ${b.latest_firmware}` : tx("disponible");
}
