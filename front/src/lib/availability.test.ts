import { describe, expect, it } from "vitest";
import { eventsHref, eventsPin, outageText, periodHolding, rootDomain, rowKind } from "./availability";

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

  it("leads a row to its events, at the moment of its last outage, else of its last restart", () => {
    expect(eventsHref({ key: "svc:proxy:248", last_down: 1000.5, last_restart: 2000 })).toBe("#history/events/proxy%3A248/1000");
    expect(eventsHref({ key: "machine:10.0.0.2", last_restart: 2000 })).toBe("#history/events/machine%3A10.0.0.2/2000");
    expect(eventsHref({ key: "machine:10.0.0.2" })).toBe("#history/events/machine%3A10.0.0.2");
    expect(eventsHref({ key: "kuma:kuma:Web", last_down: 5 })).toBeNull();   // a probe has no events
  });

  it("says how many outages and how long in all, or only how long", () => {
    expect(outageText(2, 1320)).toBe("2 · 22 min");
    expect(outageText(1, 30)).toBe("1 · moins d'1 min");
    expect(outageText(null, 7200)).toBe("2 h");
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
