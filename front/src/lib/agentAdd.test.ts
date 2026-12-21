import { describe, expect, it } from "vitest";
import { addCommand, addGroups, canAddSmart, hasSmart, nextReport, sshLoop } from "./agentAdd";
import type { AgentInfo } from "../types";

const agent = (o: Partial<AgentInfo> = {}) => ({ ip: "192.168.1.20", name: "nas", kind: "linux", state: "actif", options: { sudo: true }, ...o }) as AgentInfo;
const TLS = { port: 8091, pin: `sha256//${"A".repeat(43)}=`, sha256: "00", check: "" };

describe("new option on agents already installed", () => {
  it("is offered to physical Linux machines that answer and do not have it", () => {
    expect(canAddSmart(agent())).toBe(true);
    expect(canAddSmart(agent({ options: { smart: true } }))).toBe(false);
    expect(canAddSmart(agent({ options: { smart: true }, redo: true }))).toBe(true);   // the old right gives the verdict only
    for (const no of [{ kind: "windows" }, { state: "silencieux" }, { state: "en attente" }, { vm: true }, { host_pending: "x" }] as Partial<AgentInfo>[]) expect(canAddSmart(agent(no)), JSON.stringify(no)).toBe(false);
    expect(canAddSmart(agent(), { detected: ["vm"] })).toBe(false);
  });

  it("is done only when the report shows it, not when the machine goes silent", () => {
    expect(hasSmart(agent({ state: "silencieux" }))).toBe(false);
    expect(hasSmart(agent({ options: { smart: true } }))).toBe(true);
  });

  it("knows when the next report is due", () => {
    const a = agent({ last_seen: 1000, interval: 300 });
    expect(nextReport(a, 1_200_000)).toEqual({ last: 1_000_000, next: 1_300_000, late: false });
    expect(nextReport(a, 1_350_000)?.late).toBe(false);   // a little delay is normal
    expect(nextReport(a, 1_361_000)?.late).toBe(true);
    expect(nextReport(agent({ last_seen: null }), 0)).toBeNull();
  });

  it("gives one command, with no token nor code", () => {
    expect(addCommand("http://192.168.1.10:8090/")).toBe("curl -fsSL http://192.168.1.10:8090/agent/install.sh | sudo env MSV_URL=http://192.168.1.10:8090 MSV_ADD=smart bash");
    expect(addCommand("http://x; rm -rf /")).toBeNull();
  });

  it("proves the server on the HTTPS port of the agents", () => {
    expect(addCommand("https://192.168.1.10:8091", TLS)).toBe(`curl -fsSk --pinnedpubkey ${TLS.pin} https://192.168.1.10:8091/agent/install.sh | sudo env MSV_URL=https://192.168.1.10:8091 MSV_PIN=${TLS.pin} MSV_ADD=smart bash`);
  });

  it("makes one group per address", () => {
    const list = [agent({ url: "http://192.168.1.10:8090" }), agent({ ip: "192.168.1.21" }), agent({ ip: "203.0.113.7", url: "https://ms.example.org" })];
    const groups = addGroups(list, "http://192.168.1.10:8090");
    expect(groups.map((g) => g.agents.length)).toEqual([2, 1]);
    expect(sshLoop(groups[0])).toContain("for m in 192.168.1.20 192.168.1.21; do\n  ssh root@$m 'curl ");
  });
});
