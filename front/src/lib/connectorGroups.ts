// The frames of a connector form: an app with two accesses (Wazuh: its API, its indexer) keeps the fields of each together.
import type { ConnectorField } from "../types";

export interface FieldFrame { title: string; fields: ConnectorField[] }

/** The titled frames in the order of the fields; a field without a group is in none of them */
export function fieldFrames(fields: ConnectorField[]): FieldFrame[] {
  const frames = new Map<string, ConnectorField[]>();
  for (const f of fields) {
    if (f.group) frames.set(f.group, [...(frames.get(f.group) ?? []), f]);
  }
  return [...frames].map(([title, list]) => ({ title, fields: list }));
}
