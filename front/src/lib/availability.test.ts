import { describe, expect, it } from "vitest";
import { eventsPin, outagesHref, periodHolding, rootDomain, rowKind } from "./availability";

const row = (kind: "service" | "machine" | "kuma", label: string | null, target: string | null = null) => ({ kind, label, target });

describe("availability rows", () => {
  it("calls a service reached by its domain a domain", () => {
    expect(rowKind(row("service", "photos.exemple.fr", "10.0.0.5:80"))).toBe("domain");
    expect(rowKind(row("service", "Paperless", "10.0.0.5:8000"))).toBe("service");
    expect(rowKind(row("service", "10.0.0.5"))).toBe("service");
    expect(rowKind(row("machine", "serveur.lan"))).toBe("machine");
  });

  it("finds the domain of a row, in its name or its target", () => {
    expect(rootDomain(row("service", "a.b.Exemple.fr"))).toBe("exemple.fr");
    expect(rootDomain(row("kuma", "Ma sonde", "photos.exemple.fr"))).toBe("exemple.fr");
    expect(rootDomain(row("machine", "routeur", "10.0.0.1"))).toBe("");
  });

  it("leads a row's outages to its events, at the moment of the last one", () => {
    expect(outagesHref({ key: "svc:proxy:248", down: 1, last_down: 1000.5 })).toBe("#history/events/proxy%3A248/1000");
    expect(outagesHref({ key: "machine:10.0.0.2", down: 2 })).toBe("#history/events/machine%3A10.0.0.2");
    expect(outagesHref({ key: "kuma:kuma:Web", down: 1, last_down: 5 })).toBeNull();   // a probe has no events
    expect(outagesHref({ key: "svc:proxy:1", down: 0 })).toBeNull();
  });

  it("reads the pinned events page back, and picks the period that holds the moment", () => {
    expect(eventsPin("#history/events/proxy%3A248/1000")).toEqual({ key: "proxy:248", at: 1000 });
    expect(eventsPin("#history/events/machine%3A10.0.0.2")).toEqual({ key: "machine:10.0.0.2", at: null });
    expect(eventsPin("#history/events")).toBeNull();
    expect(eventsPin("#history/availability/x")).toBeNull();
    const now = 100 * 86400;
    expect(periodHolding(now - 3600, now, [1, 7, 30])).toBe(1);
    expect(periodHolding(now - 3 * 86400, now, [1, 7, 30])).toBe(7);
    expect(periodHolding(now - 60 * 86400, now, [1, 7, 30])).toBe(30);
  });
});
