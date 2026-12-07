/** Known kernel messages (marked harmless by the user): the same pattern as the server (msv/collect/kernel_known.py), to show what
 *  will be stored before saving it, and the calls that read and change the lists. */
import { read, send } from "../api";

export interface KernelKnownLists { all: string[]; machines: Record<string, string[]> }

const PREFIX = /^.*?\bkernel:\s*/, VARIABLE = /(?:0x)?[0-9a-f]*\d[0-9a-f]*/gi, SPACES = /\s+/g;
export const KERNEL_PATTERN_MIN = 8;

/** The stable part of a journal line: no time, host or « kernel: », every number as « # » (as the server stores it) */
export function kernelPattern(line: string): string {
  return line.trim().replace(PREFIX, "").replace(VARIABLE, "#").replace(SPACES, " ").trim().slice(0, 200);
}

export const readKernelKnown = (): Promise<KernelKnownLists> => read<KernelKnownLists>("machines/kernel-known");

/** Marks a message as known (or no longer) for the machine `ip` or for every machine; the server reads that machine again */
export const setKernelKnown = (ip: string, line: string, all: boolean, known = true) =>
  send<KernelKnownLists & { ok: boolean; pattern: string; started: boolean }>("POST", "machines/kernel-known", { ip, line, all, known });
