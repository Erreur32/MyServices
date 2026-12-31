import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Row } from "../lib/networkRows";
import { DeviceTable } from "./NetworkList";

const device = (ip: string, ping: number | null, up = true): Row => ({ key: ip, kind: "device", name: "", ip, mac: "", up, source: "scan", vendor: "", via: "", detail: "", machine: null, ping });

describe("Network › Devices", () => {
  it("the latency has its own column to sort, coloured by how fast the address answers", () => {
    const html = renderToStaticMarkup(<DeviceTable rows={[device("10.0.0.2", 2), device("10.0.0.3", 150), device("10.0.0.4", 400), device("10.0.0.5", null, false)]} onMachine={() => undefined} />);
    expect(html).toMatch(/title="Trier"[^>]*>Latence</);
    expect(html).toMatch(/text-ok[^>]*>2\.0 ms</);
    expect(html).toMatch(/text-warn[^>]*>150 ms</);
    expect(html).toMatch(/text-bad[^>]*>400 ms</);
  });
});
