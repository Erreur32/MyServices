import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import type { ServiceStatus } from "../types";
import { buildRows, isWeak } from "./networkRows";

const AP = "AA:00:00:00:00:01", SW = "AA:00:00:00:00:02";
const snap = { data: {
  machine_list: [{ ip: "10.0.0.5", name: "nas" }, { ip: "10.0.0.9", name: "printer" }],
  network: [{ name: "net", label: "MynetworK", connector: "mynetwork",
    unifi: { devices: [{ name: "AP", model: "U6", type: "uap", mac: AP, ip: "10.0.0.2", state: "offline" }], clients: [{ name: "old name", mac: "bb:01", ip: "10.0.0.5", wired: true }] },
    devices: [{ ip: "10.0.0.9", hostname: "print", mac: "cc:01", status: "online", vendor: "Maker", ping_ms: 2.4 }, { ip: "10.0.0.10", status: "offline" }] }],
} } as unknown as Snapshot;
const cards = [{ connector: "unifi", name: "unifi", label: "UniFi", unifi: {
  devices: [{ name: "AP", mac: AP.toLowerCase(), online: true, upgradable: true }, { name: "Switch", mac: SW, ip: "10.0.0.3" }],
  clients: [{ name: "nas", mac: "BB:01", ip: "10.0.0.5", wired: true, switch_mac: SW, switch_port: 4 }, { name: "phone", mac: "bb:02", ip: "10.0.0.6", wired: false, essid: "home", signal_dbm: -80, ap_mac: AP },
    { mac: "bb:03", wired: true }, { ip: "10.0.0.8", name: "guest" }] } }] as unknown as ServiceStatus[];

describe("the rows of the Network page", () => {
  const rows = buildRows(snap, cards), row = (key: string) => rows.find((r) => r.key === key);

  it("merges the equipment of the two sources by MAC, the direct connector last", () => {
    expect(rows.map((r) => r.key)).toEqual(["g/aa:00:00:00:00:01", "g/aa:00:00:00:00:02", "c/bb:01", "c/bb:02", "c/bb:03", "c/10.0.0.8/guest", "d/net/10.0.0.9", "d/net/10.0.0.10"]);
    expect(row("g/aa:00:00:00:00:01")).toMatchObject({ kind: "gear", name: "AP", ip: "10.0.0.2", up: true, vendor: "U6 · uap", source: "UniFi", machine: null, gear: { updatable: true } });
    expect(row("g/aa:00:00:00:00:02")?.up).toBe(true);
  });
  it("tells where each client is plugged, wired or not", () => {
    expect(row("c/bb:01")).toEqual({ key: "c/bb:01", kind: "wired", name: "nas", ip: "10.0.0.5", mac: "BB:01", up: true, source: "UniFi", vendor: "", via: "Switch", machine: "nas", signal: null, ssid: undefined, port: 4, detail: "port 4" });
    expect(row("c/bb:02")).toEqual({ key: "c/bb:02", kind: "wifi", name: "phone", ip: "10.0.0.6", mac: "bb:02", up: true, source: "UniFi", vendor: "", via: "AP", machine: null, signal: -80, ssid: "home", port: undefined, detail: "home · -80 dBm" });
    expect(row("c/bb:03")).toMatchObject({ kind: "wired", name: "bb:03", via: "switch inconnu", detail: "", port: undefined });
    expect(row("c/10.0.0.8/guest")).toMatchObject({ kind: "wifi", via: "borne inconnue", detail: "" });
    expect(rows.filter(isWeak).map((r) => r.name)).toEqual(["phone"]);
  });
  it("lists the devices a scanner found", () => {
    expect(row("d/net/10.0.0.9")).toEqual({ key: "d/net/10.0.0.9", kind: "device", name: "print", ip: "10.0.0.9", mac: "cc:01", up: true, source: "MynetworK", vendor: "Maker", via: "", detail: "", ping: 2.4, machine: "printer" });
    expect(row("d/net/10.0.0.10")).toMatchObject({ name: "", up: false, detail: "", ping: null, machine: null });
  });
});
