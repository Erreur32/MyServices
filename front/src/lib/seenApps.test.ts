import { describe, expect, it } from "vitest";
import type { Host } from "../types";
import { seenApps } from "./seenApps";

describe("seenApps", () => {
  it("une appli reconnue sur un service, une proposition de connecteur, un hôte Proxmox", () => {
    const hosts = [{ app: { key: "veeam", label: "Veeam", confidence: "sure", connector: null }, machine: "srv-backup", ip: "10.0.0.9" }] as unknown as Host[];
    const got = seenApps({ hosts, detected_apps: [{ connector: "proxmox-backup", label: "PBS", confidence: "sure", ip: "10.0.0.7", port: 8007, url: "" }],
      virtualization: [{ connector: "proxmox", name: "pve", label: "Proxmox", ok: true, stale: false, message: "" }] });
    expect(got).toEqual({ veeam: "srv-backup", pbs: "10.0.0.7", proxmox: "Proxmox" });
  });
  it("rien de vu", () => {
    expect(seenApps({ hosts: [] })).toEqual({});
  });
});
