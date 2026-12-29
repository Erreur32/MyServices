import { describe, expect, it } from "vitest";
import type { ConnectorField } from "../types";
import { fieldSize, ownLine } from "./connectorFieldSize";

const f = (name: string, kind: ConnectorField["kind"] = "text", o: Partial<ConnectorField> = {}): ConnectorField =>
  ({ name, label: name, kind, required: false, secret: false, default: null, help: "", choices: [], ...o });

describe("width of a connector field", () => {
  it("follows what the field holds", () => {
    expect([f("url", "url"), f("port", "number"), f("every", "number"), f("ip"), f("username"), f("token", "password", { secret: true }), f("webhook", "password", { secret: true })].map(fieldSize))
      .toEqual(["full", "tiny", "short", "short", "medium", "wide", "full"]);
  });
  it("login and password share a line, an address or a narrow field with a help does not", () => {
    expect([f("username"), f("password", "password", { secret: true, help: "x" }), f("url", "url"), f("port", "number"), f("port", "number", { help: "x" }), f("verify_tls", "bool")].map(ownLine))
      .toEqual([false, false, true, false, true, true]);
  });
});
