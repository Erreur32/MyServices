import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { linkedFirst, unlinkedKinds } from "./alertKinds";

const snap = (data: Record<string, unknown> = {}, health: unknown = null) =>
  ({ health, data: { machine_list: [], hosts: [], services_status: [], network: [], virtualization: [], security: [], dns: null, ...data } }) as unknown as Snapshot;

describe("alert kinds without a source", () => {
  it("greys only the kinds whose tool is not linked", () => {
    expect([...unlinkedKinds(snap())].sort()).toEqual(["appareil", "aspiration", "dns", "menace", "nextcloud", "sauvegarde", "stockage", "vm_arret", "web_pic"]);
    const linked = snap({ security: [{ connector: "banviewr" }], services_status: [{ connector: "nextcloud" }], dns: { servers: {} },
      network: [{ connector: "mynetwork", devices: [{ ip: "10.0.0.2" }] }], virtualization: [{ connector: "proxmox" }] });
    expect([...unlinkedKinds(linked)].sort()).toEqual(["aspiration", "sauvegarde", "web_pic"]);
  });
  it("lists the kinds with a source first, in their order", () => {
    const kinds = [{ id: "menace" }, { id: "securite" }, { id: "dns" }, { id: "ui_hors" }];
    expect(linkedFirst(kinds, new Set(["menace", "dns"])).map((k) => k.id)).toEqual(["securite", "ui_hors", "menace", "dns"]);
  });
});
