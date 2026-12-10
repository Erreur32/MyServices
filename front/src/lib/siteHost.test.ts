import { describe, expect, it } from "vitest";
import type { Host } from "../types";
import { hostOfSite, isDomain, siteIndex } from "./siteHost";

const h = (domains: string[], favicon?: string) => ({ domains, favicon }) as unknown as Host;

describe("siteHost", () => {
  const a = h(["App.example.test", "alias.example.test"], "a.png"), b = h(["example.test"]), c = h(["app.example.test"]);
  const index = siteIndex([c, a, b]);

  it("un alias, un sous-domaine, puis le domaine parent", () => {
    expect(hostOfSite(index, "alias.example.test")).toBe(a);
    expect(hostOfSite(index, "APP.example.test")).toBe(a);   // the one with an icon first
    expect(hostOfSite(index, "x.y.example.test")).toBe(b);
    expect(hostOfSite(index, "other.test")).toBeUndefined();   // never a bare top-level domain
  });

  it("reconnaît un nom de domaine", () => {
    expect(isDomain("app.example.test")).toBe(true);
    expect(["192.168.1.1", "3 sites", "", null, "localhost"].map(isDomain)).toEqual([false, false, false, false, false]);
  });
});
