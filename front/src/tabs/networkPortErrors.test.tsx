import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PortErrors } from "./NetworkDiagnostic";

const port = (n: number, rx_errors: number, tx_dropped: number) => ({ device: "SW", mac: "bb", port: n, rx_errors, tx_errors: 0, rx_dropped: 0, tx_dropped });

describe("Port errors", () => {
  it("a port in error comes first, one that only dropped packets is greyed", () => {
    const html = renderToStaticMarkup(<PortErrors doc={{ known: true, ports: [port(1, 0, 900), port(2, 12, 0)] }} />);
    const rows = html.split("<tr").slice(2);
    expect(rows[0]).toContain("text-warn");
    expect(rows[0]).not.toMatch(/^[^>]*text-dim/);
    expect(rows[1]).toMatch(/^[^>]*text-dim/);
  });

  it("dropped packets stay readable on a greyed row, and the last error is dated", () => {
    const html = renderToStaticMarkup(<PortErrors doc={{ known: true, ports: [{ ...port(1, 0, 900), watched: 1_700_000_000 }, { ...port(2, 12, 0), last_at: 1_700_000_600, last_gain: 7 }] }} />);
    expect(html).toMatch(/text-txt">900</);
    expect(html).toContain("+7");
    expect(html).toContain("aucune vue");
  });

  it("the filters are offered only when there are ports to filter", () => {
    expect(renderToStaticMarkup(<PortErrors doc={{ known: true, ports: [port(1, 0, 900), port(2, 12, 0)] }} />)).toContain("Filtres");
    expect(renderToStaticMarkup(<PortErrors doc={{ known: true, ports: [] }} />)).not.toContain("Filtres");
  });
});
