import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEMO_UNIFI_DEVICES } from "../lib/unifiCardsDemo";
import { gearTree } from "../lib/unifiGear";
import type { UnifiDevice } from "../types";
import { createMynetworkHass } from "../vendor/unifi-device-card/mynetwork-adapter";
import { GearTable } from "./UnifiGear";

const tree = (raw: Record<string, unknown>[], known: UnifiDevice[] = []) => gearTree(raw, createMynetworkHass(raw).devices, known);
const [gateway, sw, ap] = DEMO_UNIFI_DEVICES;

describe("UniFi equipment", () => {
  it("follows the cabling, whatever order the devices come in", () => {
    const rows = tree([ap, sw, gateway]);
    expect(rows.map((r) => [r.name, r.depth])).toEqual([["Passerelle", 0], ["Switch salon", 1], ["Borne couloir", 2]]);
    expect(rows[1].uplink).toEqual({ to: "Passerelle", port: 4, speed: 2500, radio: false });
    expect(rows[0].uplink?.to).toBeNull();   // the Internet side
  });

  it("counts the ports in use and the PoE given, nothing for an access point", () => {
    const [, s, a] = tree(DEMO_UNIFI_DEVICES);
    expect(s.ports).toEqual({ up: 7, total: 9 });
    expect(s.poe).toBeCloseTo(23.5);
    expect([a.ports, a.poe]).toEqual([null, null]);
  });

  it("a device offline keeps its place and loses its old figures; one whose parent is unknown, or a loop, is still listed", () => {
    expect(tree([gateway, { ...sw, state: 0 }])[1]).toMatchObject({ up: false, depth: 1, cpu: null, clients: null, uptime: null });
    expect(tree([ap])).toHaveLength(1);
    expect(tree([{ ...gateway, uplink: { uplink_mac: sw.mac } }, sw])).toHaveLength(2);
  });

  it("the firmware on offer comes from the collection when the cards do not tell it", () => {
    expect(tree([gateway], [{ mac: String(gateway.mac).toUpperCase(), upgradable: true, upgrade_to_firmware: "5.0" }])[0].update).toBe("5.0");
    expect(tree([gateway])[0].update).toBeNull();
  });

  it("the table leaves out a column nobody fills", () => {
    const html = renderToStaticMarkup(<GearTable rows={tree(DEMO_UNIFI_DEVICES)} />);
    expect(html).toContain("PoE");
    expect(html).toContain("Temp.");
    expect(renderToStaticMarkup(<GearTable rows={tree([ap])} />)).not.toMatch(/PoE|Temp\./);
  });
});
