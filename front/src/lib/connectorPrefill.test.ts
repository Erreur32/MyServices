import { beforeEach, describe, expect, it, vi } from "vitest";
import { pointConnectors, pointedHits, pointedTo, prefilled, takePointed } from "./connectorPrefill";

describe("the connector button of a page", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  });
  const instances = [{ type: "cloudflare", name: "cf" }, { type: "adguard", name: "a" }, { type: "adguard", name: "b" }, { type: "ollama", name: "o" }];
  const types = [{ type: "cloudflare", category: "Réseau / DNS" }, { type: "adguard", category: "Réseau / DNS" }, { type: "ollama", category: "IA" }];

  it("is read once", () => {
    pointConnectors(["cloudflare"]);
    expect(takePointed()).toEqual({ types: ["cloudflare"], category: "" });
    expect(takePointed()).toEqual({ types: [], category: "" });
  });
  it("finds the connector of the page", () => expect(pointedHits(instances, types, { types: ["cloudflare"], category: "" }).map((i) => i.name)).toEqual(["cf"]));
  it("finds a whole category", () => expect(pointedHits(instances, types, { types: [], category: "IA" }).map((i) => i.name)).toEqual(["o"]));
  it("finds several instances of a type", () => expect(pointedHits(instances, types, { types: ["adguard"], category: "" })).toHaveLength(2));
  it("opens the only match, lists the types when a machine reads some of them, keeps everything without a match", () => {
    const dns = { types: ["adguard", "technitium"], category: "" }, one = [{ type: "technitium", name: "t" }, { type: "unifi", name: "u" }];
    expect(pointedTo(one, types, [], dns)).toEqual({ one: one[0], only: [] });
    expect(pointedTo(one, types, [{ type: "adguard" }], dns)).toEqual({ only: dns.types });
    expect(pointedTo([one[1]], types, [{ type: "adguard" }], dns)).toEqual({ only: dns.types });
    expect(pointedTo([one[1]], types, [{ type: "proxmox" }], dns)).toEqual({ only: [] });
  });
  it("points at nothing by default", () => expect(pointedHits(instances, types, { types: [], category: "" })).toEqual([]));
});

describe("a proposal opened as a new connector", () => {
  const p = { type: "x", name: "x", url: "http://10.0.0.5:53" };
  it("gives its address, or its machine when the connector has no address", () => {
    expect(prefilled({ fields: [{ name: "url" }, { name: "ip" }] }, "url", p)).toBe(p.url);
    expect(prefilled({ fields: [{ name: "url" }, { name: "ip" }] }, "ip", p)).toBeUndefined();
    expect(prefilled({ fields: [{ name: "ip" }] }, "ip", p)).toBe("10.0.0.5");
    expect(prefilled({ fields: [{ name: "ip" }] }, "ip", null)).toBeUndefined();
  });
});
