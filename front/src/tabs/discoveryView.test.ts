import { describe, expect, it } from "vitest";
import { discoveryMoved, discoveryView } from "./NetworkSettings";

describe("Data sources › Discovery", () => {
  it("opens on the devices found; a deeper address is the other tab", () => {
    expect(discoveryView("#settings/discovery")).toBe("devices");
    expect(discoveryView("#settings/discovery/suggestions")).toBe("suggestions");
    expect(discoveryView("#settings/discovery/cron")).toBe("suggestions");   // a reminder's own link
  });
  it("the old addresses of the Network menu", () => {
    expect(discoveryMoved("#settings/network/hosts")).toBe("settings/discovery");
    expect(discoveryMoved("#settings/network/services")).toBe("settings/connectors/detected");
  });
});
