import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { hasNetwork } from "../lib/network";
import { Network } from "./Network";

// Network tab rendered without a browser, from MynetworK and UniFi rows in the shape of data.json
const snap = {
  me: { role: "admin" },
  data: {
    machine_list: [{ ip: "10.0.0.6", name: "Monitor" }],
    network: [{ connector: "mynetwork", name: "lan", label: "MynetworK", ok: true, stale: false, message: "OK",
      devices: [{ ip: "10.0.0.6", hostname: "monitor", vendor: "Proxmox", status: "online", ports: [] }, { ip: "10.0.0.9", hostname: "tv", vendor: "LG", status: "offline", ports: [] }],
      unifi: { devices: [{ name: "UCG", model: "UDMA6A8", mac: "AA:00", ip: "10.0.0.1", state: "connected", version: "5.1", clients: 2, uptime: 3600 },
                         { name: "Borne salon", mac: "aa:01", state: "offline" }],
               clients: [{ name: "Monitor", ip: "10.0.0.6", mac: "bb:01", wired: true, switch_mac: "aa:00", switch_port: 5 },
                         { name: "Phone", ip: "10.0.0.20", mac: "bb:02", wired: false, essid: "Maison", signal_dbm: -60, ap_mac: "aa:01" }] } }],
    services_status: [{ connector: "freebox", name: "lan", label: "Freebox (via MynetworK)", ok: true, stale: false, message: "OK", facts: [{ label: "Appareils actifs", value: "3/10" }], problems: [] },
                      { connector: "unifi", name: "ucg", label: "UniFi Network", ok: true, stale: false, message: "OK", facts: [], problems: [],
                        unifi: { devices: [{ name: "UCG", mac: "aa:00", online: true, updatable: true }], clients: [] } }],
    hosts: [],
  },
} as unknown as Snapshot;

const show = (route: string, of: Snapshot = snap, initial?: Record<string, string[]>) => renderToStaticMarkup(<Network snap={of} onMachine={() => undefined} route={route} initial={initial} />);
const lan = (over: object, cards: object[] = []) => ({ ...snap, data: { ...snap.data, network: [{ ...snap.data.network![0], ...over }], services_status: cards } }) as unknown as Snapshot;

describe("onglet Réseau", () => {
  it("the list: clients under their access point or switch, no Internet card nor equipment table", () => {
    expect(hasNetwork(snap)).toBe(true);
    const html = show("#network/list");
    for (const t of ["Phone", "10.0.0.20", "Maison", "-60 dBm", ">5</td>", "Borne salon", "Signal", "Port"]) expect(html, t).toContain(t);
    for (const t of ["Freebox (via MynetworK)", "UDMA6A8", ">LG<"]) expect(html, t).not.toContain(t);   // the box, the UniFi page, the other tab
    expect(html).toMatch(/aria-selected="true"[^>]*>.*?Clients/);
  });
  it("a frame of clients grows with its rows, and only a very long one scrolls", () => {
    const of = (n: number) => show("#network/list", lan({ unifi: { devices: [], clients: Array.from({ length: n }, (_, i) => ({ name: `c${i}`, ip: `10.0.1.${i}`, mac: `cc:${i}`, wired: true, switch_port: n - i })) } }));
    expect(of(30)).not.toContain("overflow-y-auto");
    expect(of(31)).toContain("overflow-y-auto");
    expect(of(3).indexOf(">c2<")).toBeLessThan(of(3).indexOf(">c0<"));   // the ports in order
  });
  it("the devices have their own address, with the figures that filter them", () => {
    const html = show("#network/list/devices");
    for (const t of ["LG", "Proxmox", "pas suivie", "1/2", "Pas suivis"]) expect(html, t).toContain(t);
    expect(html).not.toContain("-60 dBm");
  });
  it("what needs a look stands on top, with the page that shows it", () => {
    const html = show("#network/list");
    for (const t of ["1 équipement hors ligne", "Borne salon", "1 équipement à mettre à jour", "UCG", 'href="#network/unifi"']) expect(html, t).toContain(t);
    expect(html.indexOf("hors ligne")).toBeLessThan(html.indexOf("à mettre à jour"));   // red first
    expect(html).toContain("À regarder");
  });
  it("nothing to look at: nothing said", () => {
    expect(show("#network/list", lan({ unifi: null }))).not.toContain("À regarder");
  });
  it("the UniFi page tells the updates above its cards, with the version on offer", () => {
    const html = show("#network/unifi", lan({ unifi: { devices: [{ name: "UCG", mac: "aa:00", state: "connected", version: "5.1", upgradable: true, upgrade_to_firmware: "5.2" }], clients: [] } }));
    expect(html).toContain("UCG (5.1 → 5.2)");
  });
  it("the menu's dot, or the old « To watch » address: the clients with a weak signal are filtered, when there are some", () => {
    const weak = lan({ unifi: { devices: [], clients: [{ name: "Doorbell", ip: "10.0.0.40", mac: "bb:03", wired: false, signal_dbm: -80 }, { name: "Phone", ip: "10.0.0.20", mac: "bb:02", wired: false, signal_dbm: -60 }] } });
    for (const html of [show("#network", weak, { alert: ["on"] }), show("#network/watch", weak)]) {
      expect(html).toContain("1 client en Wi-Fi faible");
      expect(html).not.toContain(">Phone<");
    }
    expect(show("#network", snap, { alert: ["on"] })).toContain(">Phone<");   // no weak one: nothing hidden
  });
  it("a connector that fails is told, the Freebox not twice", () => {
    const html = show("#network/list", lan({ ok: false, message: "timeout" }, [{ connector: "freebox", name: "lan", label: "Freebox (via MynetworK)", ok: false }, { connector: "opnsense", name: "fw", label: "OPNsense", ok: false, message: "refused" }]));
    expect(html).toContain("timeout");
    expect(html).toContain("refused");
    expect(html).not.toContain("Freebox (via MynetworK)");
  });
  it("neither client nor device: the card of the source stands alone", () => {
    const html = show("#network/list", lan({ devices: [], unifi: null }, [{ connector: "tailscale", name: "t", label: "Tailscale", ok: true, stale: false, message: "OK", facts: [{ label: "Machines", value: "5/7" }], problems: [] }]));
    expect(html).toContain("5/7");
    expect(html).not.toContain('role="tablist"');
  });
  it("hidden without any network source", () => {
    expect(hasNetwork({ data: { network: [], services_status: [] } } as unknown as Snapshot)).toBe(false);
  });
  it("plus de sous-menu dans la page : une vue par adresse, choisie dans le menu de gauche", () => {
    const html = renderToStaticMarkup(<Network snap={snap} onMachine={() => undefined} route="#network/unifi" />);
    expect(html).not.toContain("Sous-menu du réseau");
    expect(html).not.toContain("Clients par borne ou switch");   // that list is its own view
  });
  it("the UniFi page has three tabs, named by the address: the equipment, the cards, then the SFP modules", () => {
    const tab = (route: string) => /aria-selected="true"[^>]*>.*?<\/svg>([^<]+)</.exec(show(route, lan({})))?.[1];
    expect(tab("#network/unifi")).toBe("Équipements");
    expect(tab("#network/unifi/cards")).toBe("Cartes");
    expect(tab("#network/unifi/sfp")).toBe("Modules SFP");
  });
  it("sans UniFi, Freebox ni MynetworK : une adresse vers UniFi ouvre la liste", () => {
    const bare = { ...snap, data: { ...snap.data, services_status: [], network: [{ connector: "netalertx", name: "n", label: "NetAlertX", ok: true, stale: false, message: "OK",
      devices: [{ ip: "10.0.0.9", hostname: "tv", vendor: "LG", status: "online", ports: [] }] }] } } as unknown as Snapshot;
    const html = renderToStaticMarkup(<Network snap={bare} onMachine={() => undefined} route="#network/unifi" />);   // a link to UniFi, the source is gone since
    expect(html).toContain("LG");
    expect(html).not.toContain('role="tablist"');   // one tab only: no bar
  });
});
