import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { bareDomain, collectedSites, distinctSites, hasVisitors, requestsBySite, sumBefore, sumOf, totalCurve, trend, untracked, type VisitorSite } from "./visitors";
import type { WebMachine } from "./webTraffic";

const site = (id: string, o: Partial<VisitorSite> = {}): VisitorSite => ({ id, name: id, domain: `${id}.test`, visitors: 10, sessions: 12, pageviews: 30, bounce: 40, duration: 60, before: 5, connector: "rybbit", instance: "stats", ...o });
const machine = (...sites: [string, number][]) => ({ sites: sites.map(([s, total]) => ({ site: s, total })) }) as unknown as WebMachine;

describe("visitors of the sites", () => {
  it("reads a domain the same way from the tool and from the NPM", () => {
    for (const d of ["https://www.Blog.test/", "blog.test:443", "BLOG.test"]) expect(bareDomain(d)).toBe("blog.test");
  });
  it("adds the requests of every NPM to the site they serve", () => {
    const of = requestsBySite([machine(["blog.test", 100], ["other.test", 9]), machine(["www.blog.test", 50])]);
    expect([of(site("blog")), of(site("nowhere"))]).toEqual([150, null]);
  });
  it("counts a site followed by both tools once", () => {
    const both = [site("blog"), site("7", { domain: "www.blog.test", connector: "umami", visitors: 14 }), site("shop"), site("a", { domain: null })];
    const got = distinctSites(both);
    expect(got.map((s) => s.id)).toEqual(["7", "shop", "a"]);
    expect([sumOf(got, "visitors"), sumBefore(got), sumBefore([site("x", { before: null })])]).toEqual([34, 15, null]);
  });
  it("compares with the period before, only when there was one", () => {
    expect([trend(15, 10), trend(5, 10), trend(5, 0), trend(5, null)]).toEqual([50, -50, null, null]);
  });
  it("adds the curves point by point, in the order of time", () => {
    expect(totalCurve([site("a", { curve: [{ t: 2, n: 1 }] }), site("b", { curve: [{ t: 1, n: 3 }, { t: 2, n: 4 }] }), site("c")])).toEqual([{ t: 1, n: 3 }, { t: 2, n: 5 }]);
  });
  it("names the sites that receive requests but no visitor, not the quiet ones", () => {
    const sites = [site("busy"), site("empty", { pageviews: 0 }), site("quiet", { pageviews: 0 })];
    expect(untracked(sites, requestsBySite([machine(["busy.test", 900], ["empty.test", 900], ["quiet.test", 12])])).map((s) => s.id)).toEqual(["empty"]);
  });
  it("comes from the collection, by tool and instance", () => {
    const snap = { data: { services_status: [{ connector: "umami", name: "Umami", instance: "u", visits: [{ id: "1" }] }, { connector: "plex", name: "p" }] } } as unknown as Snapshot;
    expect(collectedSites(snap)).toEqual([{ id: "1", connector: "umami", instance: "u" }]);
    expect([hasVisitors(snap), hasVisitors({ data: {} } as unknown as Snapshot)]).toEqual([true, false]);
  });
});
