import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { tapoUnseen } from "../lib/tapo";
import { Tapo } from "./Tapo";

// The Tapo page rendered without a browser, from a connector row in the shape of data.json
const snap = {
  me: { role: "admin" },
  data: { services_status: [{ connector: "tapo", name: "t", label: "Tapo", ok: true, stale: false, message: "OK", problems: ["C310 ne répond plus"], devices: [
    { id: "p1", name: "Prise bureau", model: "P110M", kind: "plug", online: true, on: true, ip: "192.0.2.21", rssi: -58, fw: "1.3.2", power_w: 86, today_wh: 1840, month_wh: 41200, peak_w: 142, series: [[0, 40], [3600, 142]] },
    { id: "c1", name: "C310", model: "C310", kind: "camera", online: false }, { id: "s1", name: "Chambre", model: "T315", kind: "sensor", online: true, temperature: 19.4, humidity: 52, parent: "Hub" },
  ] }] },
} as unknown as Snapshot;

describe("Tapo page", () => {
  it("one tab per kind of device: the plugs first, the others on their own address", () => {
    const plugs = renderToStaticMarkup(<Tapo snap={snap} />), others = renderToStaticMarkup(<Tapo snap={snap} part="others" />);
    expect(plugs).toContain("Allumée");
    expect(plugs).not.toContain("19,4°");
    for (const text of ["Chambre", "19,4° · 52 %", "En ligne"]) expect(others).toContain(text);
  });

  it("names the cameras without a camera account", () => { expect(tapoUnseen(snap)).toEqual(["C310"]); });

  it("shows the plug figures and the table, the cameras only as a link to the Video page", () => {
    const html = renderToStaticMarkup(<Tapo snap={snap} />);
    for (const text of ["Prise bureau", "86", "1,84 kWh", "142 W", "192.0.2.21", "2 appareils", "1 caméra : voir Vidéo et caméras", "#stream/cameras"]) expect(html).toContain(text);
    expect(html).not.toContain("C310");
  });

  it("shows no camera picture: the cameras are on the Video page", () => {
    const filmed = { ...snap, data: { services_status: [
      { connector: "tapo", name: "t", ok: true, stale: false, message: "OK", problems: [], devices: [{ id: "c2", name: "Cour", model: "C310", kind: "camera", online: true, ip: "192.0.2.61" }] },
      { connector: "frigate", name: "Frigate", instance: "tower", stream: { role: "nvr", engine: "Frigate", snapshot: true, cameras: [{ name: "cam32", ip: "192.0.2.61", up: true }] } },
    ] } } as unknown as Snapshot;
    const html = renderToStaticMarkup(<Tapo snap={filmed} />);
    expect(html).not.toContain("api/v1/stream/snapshot");
    expect(html).toContain("1 caméra : voir Vidéo et caméras");
  });

  it("says why when the account is refused", () => {
    const refused = { data: { services_status: [{ connector: "tapo", ok: false, stale: false, message: "Tapo refuse ce compte", devices: [] }] }, me: { role: "user" } } as unknown as Snapshot;
    expect(renderToStaticMarkup(<Tapo snap={refused} />)).toContain("Tapo refuse ce compte");
  });
});
