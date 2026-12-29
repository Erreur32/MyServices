// How wide a field of a connector form is: what it holds decides, never the width of the page.
import type { ConnectorField } from "../types";

export type FieldSize = "tiny" | "short" | "medium" | "wide" | "full";

/** Always « w-full » below its width, so a narrow screen never overflows */
export const SIZE: Record<FieldSize, string> = { tiny: "w-28", short: "w-44", medium: "w-full max-w-[13rem]", wide: "w-full max-w-[18rem]", full: "w-full max-w-[32rem]" };

const ADDRESSES = new Set(["ip", "agent", "host"]);
const PATHS = new Set(["api", "target", "targets", "config", "secrets", "share", "ssh"]);

export function fieldSize(f: Pick<ConnectorField, "name" | "kind" | "secret">): FieldSize {
  if (f.kind === "url" || f.kind === "accounts" || f.name === "webhook" || f.name === "mcp_url") return "full";
  if (f.name === "every") return "short";   // its unit is written beside it
  if (f.kind === "number") return "tiny";
  if (f.secret || f.kind === "password" || PATHS.has(f.name)) return "wide";
  if (ADDRESSES.has(f.name)) return "short";
  return "medium";
}

/** A field alone on its line: a long one, a box to tick, or a narrow one whose help needs the room */
export function ownLine(f: Pick<ConnectorField, "name" | "kind" | "secret" | "help">): boolean {
  const size = fieldSize(f);
  return size === "full" || f.kind === "bool" || (!!f.help && size !== "wide");
}
