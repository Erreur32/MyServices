// The time an address takes to answer a ping: how it is written, and its colour, the same on every page.
import type { Tone } from "./level";

export const SLOW_MS = 100, VERY_SLOW_MS = 300;   // on a home network an answer takes a few ms; a device asleep on Wi-Fi goes over 100

export const pingText = (ms: number | null | undefined): string => {
  if (ms == null) return "-";
  return `${ms >= 10 ? Math.round(ms) : ms.toFixed(1)} ms`;
};

/** Green when it answers fast, yellow from 100 ms, red from 300 ms, grey without a reading */
export function pingTone(ms: number | null | undefined): Tone {
  if (ms == null) return "off";
  if (ms >= VERY_SLOW_MS) return "bad";
  return ms >= SLOW_MS ? "warn" : "ok";
}
