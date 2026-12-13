import { describe, expect, it } from "vitest";
import type { CloudflareName, Dns, Host, Machine, MachineNet } from "../types";
import { dnsRows, ifaceRows, isPrivateIp, localIp, publicIp, resolverAlert, resolverRows, worstTone } from "./machineNetwork";

const NET: MachineNet = {
  ifaces: [
    { name: "docker0", up: true, mac: "02:42:ac:11:00:01", kind: "sw", virtual: true, v4: ["172.17.0.1/16"], v6: [] },
    { name: "eno1", up: true, mac: "0c:c4:7a:aa:bb:01", kind: "hw", virtual: false, v4: ["192.168.1.20/24"], v6: ["2001:db8::20/64"] },
    { name: "vmbr0", up: true, mac: null, kind: "sw", virtual: false, v4: ["192.168.1.21/24"], v6: [] },
  ],
  gw4: { ip: "192.168.1.1", dev: "vmbr0" }, gw6: null,
  resolvers: [{ ip: "192.168.1.53", link: "eno1", stub: false }, { ip: "1.1.1.1", link: "eno1", stub: false }],
  resolver_source: "resolved",
};
const machine = (over: Partial<Machine> = {}, net: MachineNet | null = NET): Machine =>
  ({ ip: "192.168.1.20", name: "srv", ping: true, off: false, services: 0, npm: 0, down: 0, info: { net, nics: [{ name: "eno1", up: true, speed: 1000 }] }, ...over } as Machine);
const DNS = { servers: { "192.168.1.53": { name: "adguard1", readable: true, rewrites: 3, silent: 0 } }, rewrites_diff: [], user_rules_diff: [], orphans: [] } as unknown as Dns;

describe("addresses", () => {
  it("tells private addresses", () => {
    expect(["10.0.0.1", "192.168.1.2", "172.20.0.1", "100.64.0.1", "fd00::1", "fe80::1"].every(isPrivateIp)).toBe(true);
    expect(["8.8.8.8", "172.32.0.1", "2001:4860::1"].some(isPrivateIp)).toBe(false);
  });

  it("local IP: the followed address on its interface, else the default route's", () => {
    expect(localIp(machine())).toEqual({ ip: "192.168.1.20", dev: "eno1" });
    expect(localIp(machine({ ip: "192.168.1.99" }))).toEqual({ ip: "192.168.1.21", dev: "vmbr0" });
    expect(localIp(machine({}, null))).toEqual({ ip: "192.168.1.20", dev: null });   // old agent: the followed address
    expect(localIp(machine({ ip: "8.8.8.8" }, null))).toBeNull();
  });

  it("public IP: the machine's own, else UniFi's, never asked to the Internet", () => {
    expect(publicIp(machine({ ip: "8.8.8.8" }), { ip: "9.9.9.9", source: "unifi" })).toEqual({ ip: "8.8.8.8", source: "machine" });
    expect(publicIp(machine(), { ip: "9.9.9.9", source: "unifi" })).toEqual({ ip: "9.9.9.9", source: "unifi" });
    expect(publicIp(machine(), { ip: "9.9.9.8", source: "freebox" })).toEqual({ ip: "9.9.9.8", source: "freebox" });
    expect(publicIp(machine(), null)).toBeNull();
  });

  it("interfaces get the speed of their card; an old agent gives its cards only", () => {
    expect(ifaceRows(machine()).find((r) => r.name === "eno1")?.speed).toBe(1000);
    expect(ifaceRows(machine({}, null))).toEqual([{ name: "eno1", up: true, mac: null, kind: "hw", virtual: false, v4: [], v6: [], speed: 1000 }]);
  });
});

describe("resolvers", () => {
  it("names the DNS servers MyServices reads", () => {
    const rows = resolverRows(NET, DNS, [{ ip: "192.168.1.53", name: "pi" }]);
    expect(rows.map((r) => [r.name, r.tool])).toEqual([["adguard1", true], [null, false]]);
    expect(resolverAlert(machine(), rows, DNS)).toBe(false);
  });

  it("warns when a LAN machine skips every DNS server read, not outside the LAN nor behind the local stub only", () => {
    const other = resolverRows({ ...NET, resolvers: [{ ip: "1.1.1.1", link: null, stub: false }] }, DNS, []);
    expect(resolverAlert(machine(), other, DNS)).toBe(true);
    expect(resolverAlert(machine({ ip: "8.8.8.8" }), other, DNS)).toBe(false);
    const stub = resolverRows({ ...NET, resolvers: [{ ip: "127.0.0.53", link: null, stub: true }] }, DNS, []);
    expect(resolverAlert(machine(), stub, DNS)).toBe(false);
    expect(resolverAlert(machine(), other, { ...DNS, servers: {} })).toBe(false);   // no DNS tool wired: nothing to compare with
  });
});

describe("DNS names", () => {
  const host = (over: Partial<Host>) => ({ type: "proxy", id: 1, enabled: true, domains: [], npm: "npm1", dns: { answers: {}, issues: [] }, ...over } as unknown as Host);
  const dns = { ...DNS, npm_ips: { npm1: "192.168.1.20", npm2: "192.168.1.30" }, rewrites_to: { "192.168.1.20": [{ domain: "*.lan", on: ["adguard1"] }] },
    machines: [{ ip: "192.168.1.20", name: "srv", state: "ailleurs", answer: ["192.168.1.9"] }] } as unknown as Dns;

  it("gathers NPM, rewrites, vhosts, the machine's name and PTR, problems first", () => {
    const hosts = [
      host({ domains: ["ok.example.org"], dns: { answers: { "ok.example.org": { s: ["192.168.1.20"] } }, issues: [] } as Host["dns"] }),
      host({ id: 2, domains: ["gone.example.org"], dns: { answers: { "gone.example.org": { s: [] } }, issues: [["absent", "gone.example.org"]] } as Host["dns"] }),
      host({ id: 3, npm: "npm2", domains: ["elsewhere.example.org"], dns: { answers: { "elsewhere.example.org": { s: ["192.168.1.30"] } }, issues: [] } as Host["dns"] }),
      host({ id: 4, enabled: false, domains: ["off.example.org"] }),
    ];
    const m = machine({ ptr: { "192.168.1.20": "srv.lan", "2001:db8::20": null } });
    m.info!.nginx_vhosts = [{ names: ["site.lan", "_", "ok.example.org"], port: 80 }];   // a name NPM already shows is not repeated
    const rows = dnsRows(m, hosts, dns);
    expect(rows.map((r) => [r.source, r.name, r.tone])).toEqual([
      ["npm", "gone.example.org", "bad"],
      ["machine", "srv", "warn"],
      ["adguard", "*.lan", "ok"],
      ["npm", "ok.example.org", "ok"],
      ["ptr", "srv.lan", "ok"],
      ["ptr", "aucun nom", "info"],
      ["vhost", "site.lan", "info"],
    ].sort((a, b) => ["bad", "warn", "ok", "info"].indexOf(a[2]) - ["bad", "warn", "ok", "info"].indexOf(b[2]) || a[1].localeCompare(b[1])));
    expect(worstTone(rows)).toBe("bad");
  });

  it("the machine's name unknown to every DNS server is a warning", () => {
    const g = { ...DNS, machines: [{ ip: "192.168.1.20", name: "srv", state: "absent", answer: [] }] } as unknown as Dns;
    expect(dnsRows(machine(), [], g).map((r) => [r.name, r.tone])).toEqual([["srv", "warn"]]);
  });

  it("a name another NPM holds but that resolves to the machine is kept", () => {
    const hosts = [host({ npm: "npm2", domains: ["here.example.org"], dns: { answers: { "here.example.org": { s: ["192.168.1.20"] } }, issues: [] } as Host["dns"] })];
    expect(dnsRows(machine(), hosts, DNS).map((r) => r.name)).toEqual(["here.example.org"]);
  });
  describe("Cloudflare", () => {
    const one = { ...DNS, npm_ips: { npm1: "192.168.1.20" } } as unknown as Dns;
    const cf = (over: Partial<CloudflareName>): CloudflareName => ({ name: "example.org", type: "A", proxied: true, to: "wan", ...over });
    const site = host({ domains: ["example.org"], dns: { answers: { "example.org": { s: ["104.16.0.1"] } }, issues: [] } as Host["dns"] });

    it("a name NPM already shows gets the Cloudflare note, no second line", () => {
      const rows = dnsRows(machine(), [site], one, [cf({})]);
      expect(rows.map((r) => [r.source, r.name, r.note])).toEqual([["npm", "example.org", "Cloudflare : proxied, adresse cachée"]]);
    });

    it("a name no NPM host answers goes to the only NPM machine, as a warning", () => {
      const rows = dnsRows(machine(), [site], one, [cf({ name: "gist.example.org", type: "CNAME", via: "example.org" })]);
      const gist = rows.find((r) => r.name === "gist.example.org");
      expect(gist).toMatchObject({ source: "cloudflare", answer: "CNAME example.org", tone: "warn" });
      expect(gist?.note).toContain("aucun host NPM actif pour ce nom");
    });

    it("a name Cloudflare redirects itself is no warning", () => {
      const rows = dnsRows(machine(), [site], one, [cf({ name: "www.example.org", type: "CNAME", via: "example.org", redirect: "https://example.org/" })]);
      const www = rows.find((r) => r.name === "www.example.org");
      expect(www).toMatchObject({ source: "cloudflare", tone: "ok" });
      expect(www?.note).toBe("redirigé par Cloudflare vers https://example.org/ · Cloudflare : proxied, adresse cachée");
    });

    it("a wildcard is answered by the NPM hosts under it", () => {
      const lan = host({ domains: ["app.lan.example.org"], dns: undefined });   // no DNS check: not in the NPM lines, the wildcard gets its own
      const rows = dnsRows(machine(), [lan], one, [cf({ name: "*.lan.example.org", proxied: false, to: "192.168.1.20" })]);
      expect(rows.map((r) => [r.source, r.name, r.answer, r.tone, r.note])).toEqual([["cloudflare", "*.lan.example.org", "192.168.1.20", "ok", "Cloudflare : DNS seul, adresse locale"]]);
    });

    it("a name of another machine, or the box's with several NPM behind it, stays away", () => {
      const two = { ...DNS, npm_ips: { npm1: "192.168.1.20", npm2: "192.168.1.30" } } as unknown as Dns;
      expect(dnsRows(machine(), [], one, [cf({ to: "192.168.1.30" })])).toEqual([]);
      expect(dnsRows(machine(), [], two, [cf({ name: "stray.example.org" })])).toEqual([]);
    });

    it("an NPM on a server outside the LAN is never behind the box", () => {
      const far = { ...DNS, npm_ips: { npm1: "192.168.1.20", npm2: "203.0.113.7" } } as unknown as Dns;
      const there = host({ npm: "npm2", domains: ["far.example.org"], dns: undefined });
      const rows = dnsRows(machine(), [there], far, [cf({ name: "far.example.org" })]);
      expect(rows.map((r) => [r.name, r.tone])).toEqual([["far.example.org", "warn"]]);   // the box sends it to the local NPM, which has no host for it
      expect(dnsRows(machine({ ip: "203.0.113.7" }, null), [there], far, [cf({ name: "far.example.org" })])).toEqual([]);
    });

    it("a server with its own public address: the record shows the address is visible", () => {
      const far = machine({ ip: "203.0.113.7" }, null);
      expect(dnsRows(far, [], undefined, [cf({ proxied: false, to: "203.0.113.7" })]).map((r) => [r.answer, r.note])).toEqual([["203.0.113.7", "Cloudflare : DNS seul, adresse visible"]]);
    });
  });
});
