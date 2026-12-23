// A silent secondary port (marked by msv/collect/side_ports.py) turns its service orange, never red
import { describe, expect, it } from "vitest";
import type { Host } from "../types";
import { groupServices, silentPorts } from "./serviceGroups";
import { status } from "./status";

const row = (extra: Partial<Host>): Host => ({ id: 1, type: "local", enabled: true, domains: [], machine: "srv", ip: "10.0.0.1", port: 8069, service: { kind: "docker", name: "mail" }, backend: { up: false, err: "ConnectionRefusedError" }, ...extra } as Host);
const main = (up: boolean) => row({ id: 2, type: "proxy", domains: ["mail.lan"], port: 8068, ssl: true, ssl_forced: true, lan_only: true, backend: { up }, public: { code: up ? 200 : 502 } } as Partial<Host>);

describe("secondary port", () => {
  it("is a warning that names the port when silent, fine when it answers", () => {
    expect(status(row({ secondary: true }))[0]).toBe("warn");
    expect(status(row({ secondary: true }))[2]).toContain("8069");
    expect(status(row({ secondary: true, backend: { up: true, ms: 1 } }))[0]).toBe("ok");
    expect(status(row({}))[0]).toBe("bad");
  });
  it("leaves its service to watch while the main port answers, down otherwise", () => {
    const [g] = groupServices([main(true), row({ secondary: true })], []);
    expect(g.tone).toBe("warn");
    expect(silentPorts(g).map((r) => r.port)).toEqual([8069]);
    expect(groupServices([main(false), row({ secondary: true })], [])[0].tone).toBe("bad");
  });
});
