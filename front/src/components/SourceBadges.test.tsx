import { describe, expect, it } from "vitest";
import { sourcesOf } from "./SourceBadges";
import type { Machine } from "../types";

const base = { ip: "10.0.0.20", name: "web", ping: true, ssh: { alias: "web", port: 22, user: "root", identity: "id" }, info: { os: "Debian" } } as unknown as Machine;

describe("reading sources of a machine", () => {
  it("lists the agent first, then SSH, then the connectors", () => {
    const m = { ...base, agent: true, api: [{ type: "proxmox", name: "pve", label: "Proxmox", ok: true }] } as unknown as Machine;
    expect(sourcesOf(m).map((s) => s.key)).toEqual(["agent", "ssh", "proxmox/pve"]);
  });

  it("keeps SSH first when there is no agent", () => {
    expect(sourcesOf(base).map((s) => s.key)).toEqual(["ssh"]);
  });
});
