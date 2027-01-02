import { describe, expect, it } from "vitest";
import type { MachineF2b } from "../lib/machineFail2ban";
import type { Fail2banStats as Stats, SecurityConnector } from "../types";
import { f2bDots, f2bViewOf, f2bViews } from "./Fail2banPage";

const STATS: Stats = { hours: Array(24).fill(0), days: Array(7).fill(0), by_jail: [{ jail: "sshd", d1: 1, d7: 2 }], top_ips: [], unique_1d: 0, unique_7d: 0, repeat: 0, failures_1d: 0 };
const banviewr = (more: Partial<SecurityConnector> = {}) => ({ connector: "banviewr", name: "bv", ok: true, stats: STATS, ...more }) as unknown as SecurityConnector;
const machine = (state: MachineF2b["state"]) => ({ id: "m", name: "web1", ip: "192.0.2.10", via: "agent", state, total: 0, jails: [] }) as unknown as MachineF2b;
const read = (sources: SecurityConnector[], machines: MachineF2b[] = []) => ({ sources, used: sources, machines });

describe("Security › Fail2ban tabs", () => {
  it("hides the empty tabs", () => {
    expect(f2bViews(read([banviewr()]))).toEqual(["apercu", "bannissements", "statistiques"]);
    expect(f2bViews(read([], [machine("calm")]))).toEqual(["machines"]);
    expect(f2bViews(read([banviewr({ stats: null, firewall: [{ host: "web1" }] as SecurityConnector["firewall"] })]))).toEqual(["apercu", "bannissements", "pare-feu"]);
  });

  it("opens the tab of the address, else the first one shown", () => {
    const shown = f2bViews(read([banviewr()], [machine("calm")]));
    expect(f2bViewOf("#security/fail2ban/machines", shown)).toBe("machines");
    expect(f2bViewOf("#security/fail2ban", shown)).toBe("apercu");
    expect(f2bViewOf("#security/fail2ban/pare-feu", shown)).toBe("apercu");   // hidden: back to the first
    expect(f2bViewOf("#security/fail2ban", [])).toBeUndefined();
  });

  it("shows the Machines tab for the machines BanviewR follows, red when one does not answer", () => {
    const summary = { verdict: "calm", hosts: [{ name: "nas", answers: false }] } as unknown as SecurityConnector["summary"];
    expect(f2bViews(read([banviewr({ summary })]))).toContain("machines");
    expect(f2bDots(read([banviewr({ summary })], [machine("rising")]))).toEqual({ machines: "crit" });
  });

  it("lights a dot on the tab with a trouble", () => {
    const threat = { key: "t", kind: "ip_escalation", ips: ["203.0.113.5"], ip_count: 1, jails: ["sshd"] };
    const firewall = [{ host: "web1", issues: [{ severity: "warning", kind: "orphan-set" }] }] as SecurityConnector["firewall"];
    expect(f2bDots(read([banviewr({ threats: [threat] as SecurityConnector["threats"], firewall })], [machine("rising")]))).toEqual({ apercu: "crit", "pare-feu": "warn", machines: "warn" });
    expect(f2bDots(read([banviewr()], [machine("calm")]))).toEqual({});
  });
});
