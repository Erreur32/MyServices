import { describe, expect, it } from "vitest";
import type { Host, SecurityConnector } from "../types";
import { f2bSources, counted } from "../lib/fail2ban";
import { logviewrOn, urlMachine } from "./LogviewrLogs";

const lv = (url: string, more: Partial<SecurityConnector> = {}) => ({ connector: "logviewr", name: "lv", label: "LogviewR", ok: true, stale: false, message: "", url, log_sources: 3, big_logs: [], ...more }) as SecurityConnector;
const bv = { connector: "banviewr", name: "bv", label: "BanviewR", ok: true, stale: false, message: "", jails: ["sshd"] } as SecurityConnector;

describe("LogviewR reads only logs", () => {
  it("is no Fail2ban source, unless an older one still reads jails", () => {
    expect(f2bSources([lv("http://10.0.0.5:3000"), bv])).toEqual([bv]);
    expect(counted([lv("http://10.0.0.5:3000", { jails: ["sshd"] })])).toHaveLength(1);
  });

  it("goes to the Logs tab of the machine its URL leads to, by its IP or its NPM domain", () => {
    const hosts = [{ domains: ["logs.lan"], ip: "10.0.0.7" }] as unknown as Host[];
    expect(urlMachine("http://10.0.0.5:3000", hosts)).toBe("10.0.0.5");
    expect(urlMachine("https://logs.lan", hosts)).toBe("10.0.0.7");
    expect(urlMachine("pas une url", hosts)).toBeUndefined();
    expect(logviewrOn("10.0.0.7", [lv("https://logs.lan"), bv], hosts).map((c) => c.name)).toEqual(["lv"]);
    expect(logviewrOn("10.0.0.5", [lv("https://logs.lan")], hosts)).toEqual([]);
  });
});
