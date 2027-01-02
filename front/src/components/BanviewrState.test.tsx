import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BanviewrSummary, Fail2banStats as Stats, SecurityConnector } from "../types";
import { BanviewrAttempts, BanviewrMachines, BanviewrReserved, BanviewrVerdict, trendText } from "./BanviewrState";
import { Fail2banFigures } from "./Fail2banStats";

const SUMMARY: BanviewrSummary = {
  verdict: "rising", day: { bans: 12, ips: 9, previous: 6, change: 100 }, week: { bans: 70, ips: 40, previous: null, change: null },
  levels: { info: 7, low: 2, medium: 0, high: 0, critical: 0 },
  hosts: [{ name: "web1", answers: true, banned_now: 4, jails: { running: 2, total: 3 }, bans_24h: 12, bans_7d: 70, last_ban: 1_800_000_000, agent: null },
    { name: "nas", answers: false, banned_now: null, jails: null, bans_24h: 0, bans_7d: 0, last_ban: null, agent: { online: false, version: null } }],
};
const src = (more: Partial<SecurityConnector>) => [{ connector: "banviewr", name: "bv", label: "BanviewR", ok: true, ...more } as unknown as SecurityConnector];
const html = renderToStaticMarkup;

describe("what BanviewR says of itself", () => {
  it("gives the day in one word, with its trend", () => {
    const tile = html(<BanviewrVerdict sources={src({ summary: SUMMARY })} />);
    for (const t of ["En hausse", "+100 % par rapport à la veille"]) expect(tile, t).toContain(t);
    expect(trendText({ bans: 3, ips: 1, previous: 6, change: -50 }, "la veille")).toBe("-50 % par rapport à la veille");
    expect(trendText(SUMMARY.week, "la veille")).toBe("70 bannissements");   // nothing to compare with: no percentage
  });

  it("shows the state of each machine, the silent one first", () => {
    const table = html(<BanviewrMachines sources={src({ summary: SUMMARY })} />);
    for (const t of ["2/3", "1 jail arrêtée", "sans agent", "hors ligne", "ne répond pas"]) expect(table, t).toContain(t);
    expect(table.indexOf("nas")).toBeLessThan(table.indexOf("web1"));
  });

  it("lists the addresses about to be banned, the closest first", () => {
    const row = { jail: "web1/sshd", max: 5, findtime: 600, last: 1_800_000_000, country: "NL", asn: "AS14061", org: "DigitalOcean LLC" };
    const table = html(<BanviewrAttempts sources={src({ attempts: [{ ...row, ip: "198.51.100.4", count: 2 }, { ...row, ip: "203.0.113.7", count: 4 }], attempts_unread: ["vps"] })} />);
    for (const t of ["4 sur 5 essais", "DigitalOcean LLC", "Essais illisibles sur : vps"]) expect(table, t).toContain(t);
    expect(table.indexOf("203.0.113.7")).toBeLessThan(table.indexOf("198.51.100.4"));
  });

  it("shows nothing with an older BanviewR", () => {
    const old = src({});
    expect(html(<><BanviewrVerdict sources={old} /><BanviewrAttempts sources={old} /><BanviewrReserved sources={old} /></>)).toBe("");
  });

  it("says 100+ when BanviewR names no more addresses", () => {
    const stats: Stats = { hours: [], days: [], by_jail: [], top_ips: [], unique_1d: 0, unique_7d: 0, repeat: 100, repeat_min: true, failures_1d: 0 };
    expect(html(<Fail2banFigures sources={src({ stats })} />)).toContain("100+");
  });
});
