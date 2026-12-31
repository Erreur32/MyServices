import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { counted } from "../lib/fail2ban";
import type { Fail2banStats as Stats, SecurityConnector } from "../types";
import { Fail2banFirewall } from "./Fail2banFirewall";
import { Fail2banFigures, Fail2banStats } from "./Fail2banStats";

const STATS: Stats = { hours: Array(24).fill(1), days: Array(7).fill(10), by_jail: [], top_ips: [], unique_1d: 5, unique_7d: 30, repeat: 0, failures_1d: 9 };
const WIDE = { days: 30, bans: 812, ips: 403, first_ban: 1760000000, countries: [{ country: "CN", bans: 300, ips: 120 }], orgs: [{ org: "Chinanet", bans: 200, ips: 80 }],
  places: [{ city: "Shanghai", country: "CN", bans: 90, ips: 40 }], jails: [{ jail: "web1/sshd", bans: 700, failures: 3500 }] };
const src = (connector: string, more: Partial<SecurityConnector> = {}) => ({ connector, name: connector, label: connector, ok: true, ...more }) as unknown as SecurityConnector;
const logviewr = src("logviewr", { f2b_shadow: "BanviewR", stats: { ...STATS, by_domain: [{ domain: "app.example.test", hits: 4, ips: 2 }] } });
const banviewr = src("banviewr", { stats: { ...STATS, wide: WIDE }, firewall: [
  { host: "web1", readable: { iptables: true, ipset: true, nftables: false }, jails: [], issues: [{ severity: "warning", kind: "orphan-set", jail: null, target: "old-list", ip: null, fix: "ipset destroy old-list" }],
    sets: [{ name: "old-list", source: "ipset", table: null, family: "ipv4", entries: 1200, hooked: false, allows: false, owner: "other", owner_label: null }] },
  { host: "nas", error: "instance injoignable" }] });

describe("BanviewR beside LogviewR", () => {
  it("counts a fail2ban read by both once", () => {
    expect(counted([logviewr, banviewr]).map((c) => c.connector)).toEqual(["banviewr"]);
  });

  it("keeps LogviewR's domains and shows BanviewR's 30 days", () => {
    const week = renderToStaticMarkup(<Fail2banFigures sources={counted([logviewr, banviewr])} />);
    expect(week).toContain("70");   // the week of BanviewR alone, not doubled
    expect(week).not.toContain("140");
    const html = renderToStaticMarkup(<Fail2banStats sources={counted([logviewr, banviewr])} all={[logviewr, banviewr]} />);
    expect(html).toContain("Domaines visés");   // LogviewR knows them from its web logs, even when BanviewR counts the bans
    expect(html).toContain("Sur 30 jours (BanviewR)");
  });

  it("shows the firewall of each instance, its problems and its sets", () => {
    const html = renderToStaticMarkup(<Fail2banFirewall sources={[banviewr]} />);
    for (const t of ["Pare-feu et ipset (BanviewR)", "web1", "nas", "illisible", "ipset destroy old-list", "Ensemble ipset utilisé par aucune règle"]) expect(html).toContain(t);
    expect(renderToStaticMarkup(<Fail2banFirewall sources={[logviewr]} />)).toBe("");
  });

  it("never folds the firewall, and gives its problems and its sets a search", () => {
    const html = renderToStaticMarkup(<Fail2banFirewall sources={[banviewr]} />);
    expect(html).not.toContain("Replier");
    expect(html.match(/aria-label="Rechercher"/g)).toHaveLength(2);
  });
});
