import { describe, expect, it } from "vitest";
import type { Host } from "../types";
import { groupHubs, hubAgents, hubCounts, hubPage } from "./hubAgents";
import type { ToolRow } from "./installedTools";
import type { ServiceGroup } from "./serviceGroups";

const tool = (o: Partial<ToolRow>): ToolRow => ({
  key: "patchmon-agent", label: "PatchMon agent", path: "/usr/local/bin/patchmon-agent", src: "c", kind: "continu", repo: "PatchMon/PatchMon", update: "",
  note: "", unit: "patchmon-agent", unit_state: "active", version: "2.0.2", raw: "", read: "1", latest: "2.1.8", state: "maj",
  hub: "patchmon", hub_label: "PatchMon", hub_connector: null, follows_hub: true, latest_from: "github",
  id: "j|/usr/local/bin/patchmon-agent", machine: "Jarvis", ip: "10.0.0.1", hostId: "j", readAt: "", shown: "maj", ignored: false, muted: false, hidden: false,
  down: false, ...o,
});
const host = (o: Partial<Host>): Host => ({ id: 1, type: "local", ...o }) as Host;
const group = (hosts: Host[], connectors: string[] = []): ServiceGroup => ({
  key: "g", name: "g", theme: "", hosts, cards: connectors.map((c) => ({ connector: c })) as ServiceGroup["cards"], domains: [], machines: [],
  tech: false, cloud: false, problems: [], tone: "ok",
});

const PULSE = tool({ key: "pulse-agent", label: "Pulse agent", hub: "pulse", hub_label: "Pulse", hub_connector: "pulse", id: "t|pulse", machine: "Tower",
  ip: "10.0.0.2", shown: "ok", state: "ok", latest_from: "hub", latest: "6.4.1", version: "6.4.1" });
const TOOLS = [tool({}), tool({ id: "m|x", machine: "Monitor", ip: "10.0.0.3", shown: "ok" }), tool({ id: "h|x", machine: "Hidden", ip: "10.0.0.9", hidden: true }), PULSE,
  tool({ key: "croc", hub: null, hub_label: null, id: "j|croc" })];

describe("agents of a server", () => {
  it("the servers of a group: its apps (agents left out) and the connectors that read it", () => {
    const g = group([host({ app: { key: "patchmon", label: "PatchMon", confidence: "sure", connector: null } }),
      host({ id: 2, app: { key: "hawser", label: "Hawser", confidence: "sure", connector: null, agent_of: "Dockhand", hub: "dockhand" } })], ["pulse"]);
    expect([...groupHubs(g, TOOLS)].sort()).toEqual(["patchmon", "pulse"]);
    expect(groupHubs(group([]), TOOLS).size).toBe(0);
  });

  it("one row per machine, updates first, hidden rows left out, a found service only where no program was read", () => {
    const hosts = [host({ id: 7, ip: "10.0.0.1", machine: "Jarvis", app: { key: "patchmon-agent", label: "PatchMon (agent)", confidence: "probable", connector: null, hub: "patchmon" } }),
      host({ id: 8, ip: "10.0.0.5", machine: "Proxmox", app: { key: "patchmon-agent", label: "PatchMon (agent)", confidence: "probable", connector: null, hub: "patchmon" } })];
    const agents = hubAgents(new Set(["patchmon"]), TOOLS, hosts);
    expect(agents.map((a) => [a.machine, a.hand, a.state])).toEqual([["Jarvis", true, "maj"], ["Monitor", true, "ok"], ["Proxmox", false, null]]);
    expect(hubCounts(agents)).toEqual({ agents: 3, updates: 1 });
    expect(hubAgents(new Set(), TOOLS, hosts)).toEqual([]);
  });

  it("an agent that follows its server says so", () => {
    expect(hubAgents(new Set(["pulse"]), TOOLS, [])[0]).toMatchObject({ machine: "Tower", server: true, latest: "6.4.1" });
  });

  it("the page of the server, when it is followed", () => {
    const hosts = [host({ id: 3, type: "local", app: { key: "pulse", label: "Pulse", confidence: "possible", connector: "pulse" } })];
    expect(hubPage("pulse", "pulse", hosts)).toBe("#services/all/local3");
    expect(hubPage("patchmon", null, hosts)).toBeNull();
    expect(hubPage(null, null, hosts)).toBeNull();
  });
});
