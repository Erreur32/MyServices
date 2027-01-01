import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { DomotiqueDiagnostic } from "./DomotiqueDiagnostic";

const PLUG = { connector: "tapo", ok: true, name: "t", label: "Tapo", message: "", devices: [{ name: "Prise bureau", kind: "plug", online: true, on: true, power_w: 42 }] };
const NVR = { connector: "frigate", ok: true, name: "f", label: "Frigate", message: "", stream: { role: "nvr", engine: "Frigate", events: 7, cameras: [{ name: "jardin", up: true, detect: true, record: true }, { name: "cour", up: false }] } };
const page = (services_status: object[]) => renderToStaticMarkup(<DomotiqueDiagnostic snap={{ me: { role: "admin" }, data: { generated: "2027-01-01T10:00:00", hosts: [], machine_list: [], services_status } } as unknown as Snapshot} />);

describe("one Diagnostic for the house and the cameras", () => {
  it("both: the figures, the devices, then the video services", () => {
    const html = page([PLUG, NVR]);
    const at = ["Domotique et caméras</h1>", "Consommation maintenant", "Caméras qui filment", "Prise bureau", "Services vidéo"].map((t) => html.indexOf(t));
    expect(at.every((i) => i >= 0), at.join()).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(html).toContain("1/2");
  });
  it("only one of them: nothing is said of the other", () => {
    expect(page([PLUG])).not.toContain("Services vidéo");
    expect(page([NVR])).not.toContain(">Appareils<");
    expect(page([NVR])).not.toContain("Aucun appareil lu");
  });
  it("none: says what to connect", () => expect(page([])).toContain("Aucun appareil lu"));
});
