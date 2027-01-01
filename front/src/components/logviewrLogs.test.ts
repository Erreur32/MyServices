import { describe, expect, it } from "vitest";
import type { Host, Machine, SecurityConnector } from "../types";
import { f2bSources, counted } from "../lib/fail2ban";
import { silentItems } from "../lib/logWatch";
import { logviewrOn, urlMachine } from "./LogviewrLogs";

const lv = (url: string, more: Partial<SecurityConnector> = {}) => ({ connector: "logviewr", name: "lv", label: "LogviewR", ok: true, stale: false, message: "", url, log_sources: 3, big_logs: [], ...more }) as SecurityConnector;
const bv = { connector: "banviewr", name: "bv", label: "BanviewR", ok: true, stale: false, message: "", jails: ["sshd"] } as SecurityConnector;

describe("LogviewR reads only logs", () => {
  it("is no Fail2ban source, unless an older one still reads jails", () => {
    expect(f2bSources([lv("http://10.0.0.5:3000"), bv])).toEqual([bv]);
    expect(counted([lv("http://10.0.0.5:3000", { jails: ["sshd"] })])).toHaveLength(1);
  });

  it("tells the silent agents, not the machines no longer followed", () => {
    const agent = (name: string, mute: boolean) => ({ id: name, name, status: "active", last_seen: 1_798_000_000, agent: "0.26.0", services: [], mute });
    const c = lv("http://10.0.0.5:3000", { log_watch: { machines: [agent("web1", true), agent("Old", true), agent("nas", false)] } });
    const machines = [{ name: "old", disabled: true }, { name: "web1" }] as unknown as Machine[];
    const [item, ...rest] = silentItems([c], machines);
    expect(rest).toEqual([]);
    expect(item.detail).toHaveLength(1);
    expect(item.detail?.[0]).toContain("web1");
    expect(silentItems([{ ...c, stale: true }], machines)).toEqual([]);
    expect(silentItems([lv("http://10.0.0.5:3000")], machines)).toEqual([]);   // an older LogviewR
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
