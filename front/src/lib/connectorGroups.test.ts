import { describe, expect, it } from "vitest";
import type { ConnectorField } from "../types";
import { fieldFrames } from "./connectorGroups";

const field = (name: string, group?: string) => ({ name, group }) as ConnectorField;

describe("frames of a connector form", () => {
  it("keeps the fields of each access together, in order", () => {
    const frames = fieldFrames([field("url", "API"), field("indexer_url", "Indexer"), field("username", "API"), field("every", "")]);
    expect(frames.map((g) => [g.title, g.fields.map((f) => f.name)])).toEqual([["API", ["url", "username"]], ["Indexer", ["indexer_url"]]]);
  });
  it("gives no frame when no field has a group", () => {
    expect(fieldFrames([field("url"), field("password", "")])).toEqual([]);
  });
});
