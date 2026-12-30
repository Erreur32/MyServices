import { describe, expect, it } from "vitest";
import type { Dns } from "../types";
import { dnsSources } from "./dnsSources";

const server = (o: object) => ({ name: "dns", readable: true, rewrites: 3, user_rules: 0, silent: 0, ms: 2, ...o });
const G = { servers: { "10.0.0.2": server({ name: "a", user_rules: 1 }), "10.0.0.3": server({ name: "b", readable: false }) }, npm_ips: { home: "10.0.0.1", far: "203.0.113.5" } } as unknown as Dns;
const host = (domains: string[], o: object = {}) => ({ type: "proxy", npm: "home", enabled: true, dns: { answers: {}, issues: [] }, domains, ...o });
const DATA = { machine_list: [{ ip: "10.0.0.1", name: "srv" }], connectors: [{ type: "npm", name: "home", ok: false }], hosts: [host(["x.lan", "y.lan"]), host(["y.lan"]), host(["off.lan"], { enabled: false })] } as never;

describe("sources of the DNS check", () => {
  it("the servers with what is read of them, each NPM with its machine and its names, Cloudflare only when it is read", () => {
    const got = dnsSources(G, DATA, []);
    expect(got.map((r) => [r.role, r.name, r.ip, r.up, r.reads])).toEqual([
      ["dns", "a", "10.0.0.2", true, "3 enregistrements, 1 règle perso"], ["dns", "b", "10.0.0.3", false, "configuration illisible"],
      ["npm", "srv", "10.0.0.1", false, "2 domaines à vérifier"], ["npm", "far", "203.0.113.5", null, "0 domaine à vérifier"],
    ]);
    expect(dnsSources(G, DATA, [{}, {}] as never).at(-1)).toMatchObject({ role: "cloud", reads: "2 zones" });
  });
});
