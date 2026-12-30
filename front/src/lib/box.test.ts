import { describe, expect, it } from "vitest";
import { boxBrand, boxFacts, boxRate, boxState, currentRates, lineName, lineShare, updateWord, wifiWord } from "./box";
import type { BoxReading } from "../types";

const EMPTY: BoxReading = { model: null, line: null, connected: null, down_bps: null, up_bps: null, line_down_bps: null, line_up_bps: null, public_ip: null, uptime_s: null,
  firmware: null, update_available: null, latest_firmware: null, devices: null, wifi: null, temperature: null };
const box = (o: Partial<BoxReading>): BoxReading => ({ ...EMPTY, ...o });

describe("box", () => {
  it("an empty reading shows nothing", () => {
    expect(boxFacts(EMPTY)).toEqual([]);
    expect(boxState(EMPTY)).toBeNull();
    expect(lineName(null)).toBeUndefined();
  });

  it("the state says the line when it is known", () => {
    expect(boxState(box({ connected: true, line: "dsl" }))).toEqual({ tone: "ok", label: "en ligne · DSL" });
    expect(boxState(box({ connected: false }))).toEqual({ tone: "bad", label: "coupée" });
  });

  it("every fact of a full box, in order; an update on offer stands out", () => {
    const facts = boxFacts(box({ connected: true, public_ip: "1.1.1.42", uptime_s: 90_000, devices: 0, wifi: false, temperature: 51.4, firmware: "1.2", update_available: true, latest_firmware: "1.3" }));
    expect(facts.map((f) => f.value)).toEqual(["1.1.1.42", "1 j 1 h", "0", "coupé", "51 °C", "1.2", "→ 1.3"]);
    expect(facts.at(-1)?.tone).toBe("warn");
  });

  it("the uptime of the box stands in for the one of the line, never beside it", () => {
    expect(boxFacts(EMPTY, null, 90_000)).toEqual([{ label: "Allumée depuis", value: "1 j 1 h" }]);
    expect(boxFacts(box({ uptime_s: 3600 }), null, 90_000).map((f) => f.label)).toEqual(["Connectée depuis"]);
  });

  it("the brand: the model first, then the connector, none for an unknown box", () => {
    expect(boxBrand("upnp-box", "Freebox Server")).toBe("Free");
    expect(boxBrand("sfrbox", null)).toBe("SFR");
    expect(boxBrand("upnp-box", "Acme Box 7")).toBeNull();
  });

  it("a line that is down shows no current rate", () => {
    const down = box({ connected: false, down_bps: 1000, up_bps: 1000 });
    expect(currentRates(down)).toEqual([undefined, undefined]);
  });

  it("rates and the share of the line", () => {
    expect(boxRate(null)).toBeUndefined();
    expect(boxRate(1_200_000)).toBe("1,2 Mb/s");
    expect(lineShare(20, 40)).toBe(50);
    expect(lineShare(80, 40)).toBe(100);
    expect(lineShare(null, 40)).toBeNull();
    expect(lineShare(20, null)).toBeNull();
    expect(lineShare(20, 0)).toBeNull();
  });

  it("system words", () => {
    expect(wifiWord(box({ wifi: true }))).toBe("actif");
    expect(wifiWord(EMPTY)).toBeUndefined();
    expect(updateWord(box({ update_available: true, latest_firmware: "1.3" }))).toBe("→ 1.3");
    expect(updateWord(box({ update_available: true }))).toBe("disponible");
    expect(updateWord(box({ update_available: false, latest_firmware: "1.3" }))).toBeUndefined();
  });
});
