// An NPM host in red because the service behind it is down: counted apart from the NPM failures on the home page
import { describe, expect, it } from "vitest";
import type { Host } from "../types";
import { backendDown, status } from "./status";

const row = (extra: Partial<Host>): Host => ({ id: 1, type: "proxy", enabled: true, domains: ["app.lan"], ip: "10.0.0.2", port: 8081, backend: { up: true }, public: { code: 200 }, ...extra });

describe("service down behind NPM", () => {
  it("unreachable backend or 502 / 503 / 504: the service is down, NPM works", () => {
    expect(backendDown(row({ backend: { up: false, err: "ConnectionRefusedError" } }))).toBe(true);
    expect(backendDown(row({ public: { code: 502 } }))).toBe(true);
    expect(backendDown(row({ public: { code: 504 } }))).toBe(true);
  });
  it("the row stays red in the services list", () => {
    expect(status(row({ backend: { up: false } }))[0]).toBe("bad");
  });
  it("a failure of NPM itself, a service up, a local service or one off are not counted", () => {
    expect(backendDown(row({ public: { code: 500 } }))).toBe(false);
    expect(backendDown(row({}))).toBe(false);
    expect(backendDown(row({ type: "local", backend: { up: false } }))).toBe(false);
    expect(backendDown(row({ enabled: false, backend: { up: false } }))).toBe(false);
  });
});
