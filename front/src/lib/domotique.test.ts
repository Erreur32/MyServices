// The house page sorts the devices by what they are and tells only what was read.
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import type { NetatmoModule } from "../types";
import { deviceRows, homeIssues, notCameras, hasDomotique, house, houseIssues, houseSource, linePath, measures, moduleState, scaleOf, shutterState } from "./domotique";

const mod = (o: Partial<NetatmoModule>): NetatmoModule => ({ name: "x", reachable: true, battery: null, low: false, values: {}, ...o });
const snap = (modules: NetatmoModule[], problems: string[] = []) => ({ data: { services_status: [{ connector: "netatmo", modules, problems }] } }) as unknown as Snapshot;

describe("house page", () => {
  it("appears only with devices read", () => {
    expect(hasDomotique(snap([]))).toBe(false);
    expect(hasDomotique(snap([mod({ type: "NAMain" })]))).toBe(true);
  });

  it("names its real source, and has no card nor room tile with Tapo alone", () => {
    expect(houseSource(snap([mod({ type: "NAMain" })]))?.name).toBe("Netatmo");
    const ha = { data: { services_status: [{ connector: "home-assistant", home: { modules: [mod({ type: "NBR" })] } }] } } as unknown as Snapshot;
    expect(houseSource(ha)?.name).toBe("Home Assistant");
    const tapoAlone = { data: { services_status: [{ connector: "tapo", devices: [{ name: "prise" }] }] } } as unknown as Snapshot;
    expect(houseSource(tapoAlone)).toBeNull();
    expect(house(tapoAlone).tiles.map((t) => t.label)).not.toContain("Intérieur");
  });

  it("sorts the devices and counts indoors apart from outdoors", () => {
    const h = house(snap([
      mod({ type: "NAMain", name: "Salon", values: { temperature: 22, co2: 1200 } }), mod({ type: "NAModule1", name: "Ext", values: { temperature: 9 } }),
      mod({ type: "NBR" }), mod({ type: "NOC" }), mod({ type: "NBG" }),
    ], ["Vent ne répond plus"]));
    expect([h.sensors.length, h.shutters.length, h.cameras.length, h.others.length]).toEqual([2, 1, 1, 1]);
    expect(h.tiles.find((t) => t.label === "Intérieur")?.value).toBe("22°");
    expect(h.tiles.find((t) => t.label === "CO2 le plus haut")?.tone).toBe("warn");
    expect(houseIssues(h).map((x) => x.title)).toEqual(["Pièce à aérer : Salon", ...h.problems]);
  });

  it("reads what Home Assistant knows, unless the direct connector is there", () => {
    const viaHa = { connector: "home-assistant", instance: "ha", netatmo: { modules: [mod({ type: "NBR", name: "Volet" })], rooms: [], problems: ["Vent ne répond plus"] }, problems: ["HA seul"] };
    const ha = { data: { services_status: [viaHa] } } as unknown as Snapshot;
    expect(hasDomotique(ha)).toBe(true);
    expect(house(ha).shutters[0].source).toEqual({ connector: "home-assistant", name: "ha" });
    expect(house(ha).problems).toEqual(["Vent ne répond plus"]);
    expect(house(ha).pictures).toBe(false);
    const withPictures = { data: { services_status: [{ ...viaHa, stream: { role: "nvr", engine: "Netatmo", snapshot: true } }] } } as unknown as Snapshot;
    expect(house(withPictures).pictures).toBe(true);
    const both = { data: { services_status: [viaHa, { connector: "netatmo", instance: "n", modules: [mod({ type: "NAMain" })] }] } } as unknown as Snapshot;
    expect(house(both).shutters).toEqual([]);
    expect(house(both).pictures).toBe(true);
  });

  it("adds the rest of the house to the direct connector", () => {
    const s = { data: { services_status: [
      { connector: "netatmo", instance: "n", modules: [mod({ type: "NAMain", name: "Salon" })] },
      { connector: "home-assistant", instance: "ha", netatmo: { modules: [mod({ type: "NAMain", name: "Salon" })], rooms: [], problems: [] },
        home: { modules: [mod({ type: "NHC", name: "Xiaomi" })], rooms: [{ name: "Clim", temperature: 21, setpoint: 22 }], problems: [] } },
    ] } } as unknown as Snapshot;
    expect(house(s).sensors.map((m) => m.name)).toEqual(["Salon", "Xiaomi"]);
    expect(house(s).rooms.map((r) => r.name)).toEqual(["Clim"]);
  });

  it("shows only the measures of a sensor, an unreachable one first says so", () => {
    expect(measures(mod({ values: { rain: 0 } })).map((v) => v.label)).toEqual(["Pluie"]);
    expect(moduleState(mod({ reachable: false, battery: 10 })).tone).toBe("bad");
    expect(moduleState(mod({ battery: 15 })).tone).toBe("warn");
  });

  it("words a shutter's position", () => {
    expect(shutterState(mod({ values: { current_position: 100 } }))).toBe("ouvert");
    expect(shutterState(mod({ values: { current_position: 0 } }))).toBe("fermé");
    expect(shutterState(mod({ values: { current_position: 40 } }))).toBe("ouvert à 40 %");
    expect(shutterState(mod({}))).toBe("position inconnue");
  });

  it("draws the series on one scale, widened to round values", () => {
    const a: [number, number][] = [[0, 18.3], [100, 21.2]], b: [number, number][] = [[0, 10], [100, 12]];
    const sc = scaleOf([a, b], 2);
    expect(sc).toEqual({ t0: 0, t1: 100, lo: 10, hi: 22 });
    expect(linePath(b, sc!, 100, 12)).toBe("M0.0 12.0 L100.0 10.0");
    expect(scaleOf([[[0, 1]]])).toBeNull();
    expect(scaleOf([[[0, 5], [1, 5]]])?.hi).toBe(6);
  });

  it("keeps the outdoor blinds apart from the roller shutters", () => {
    const h = house(snap([mod({ type: "NBR", name: "Volet salon" }), mod({ type: "NBO", name: "Stores EXT Combinés" }), mod({ type: "NBR", name: "Store banne" })]));
    expect([h.shutters.map((m) => m.name), h.blinds.map((m) => m.name), h.others.length]).toEqual([["Volet salon"], ["Stores EXT Combinés", "Store banne"], 0]);
  });

  it("lists every device of the house with its brand, kind and state", () => {
    const s2 = { data: { services_status: [
      { connector: "netatmo", modules: [mod({ type: "NAMain", name: "Salon", room: "Salon", battery: 15 }), mod({ type: "NOC", name: "Cam", reachable: false })] },
      { connector: "tapo", devices: [{ id: "1", name: "Prise", model: "P110", kind: "plug", online: true }] },
    ] } } as unknown as Snapshot;
    expect(deviceRows(s2).map((r) => [r.brand, r.name, r.kind, r.tone])).toEqual([["Netatmo", "Salon", "Capteur", "warn"], ["Tapo", "Prise", "Prise", "ok"]]);   // no camera
  });

  it("leaves the cameras to the Video page", () => {
    const cams = { data: { services_status: [{ connector: "netatmo", modules: [mod({ type: "NOC", name: "Cam" })], problems: ["Cam ne répond plus", "Salon : pile faible"] }] } } as unknown as Snapshot;
    expect(hasDomotique(cams)).toBe(false);
    expect(house(cams).problems).toEqual(["Salon : pile faible"]);
    expect(notCameras(["Cam : pile faible", "Camping ne répond plus"], ["Cam"])).toEqual(["Camping ne répond plus"]);
  });
});

describe("troubles of the house and of the cameras on one page", () => {
  const line = (title: string, sev: "bad" | "warn" = "warn", key = title) => ({ key, sev, title, detail: "" });
  it("what the house says is not said again by its video service, and the red ones come first", () => {
    const got = homeIssues([line("sonde : pile faible")], [line("Netatmo : sonde : pile faible"), line("Frigate : hors ligne", "bad")]);
    expect(got.map((i) => i.title)).toEqual(["Frigate : hors ligne", "sonde : pile faible"]);
  });
  it("a Tapo account that fails is told once", () => {
    expect(homeIssues([line("Compte Tapo", "bad", "tapo")], [line("Tapo : en erreur", "bad")]).map((i) => i.key)).toEqual(["tapo"]);
  });
});
