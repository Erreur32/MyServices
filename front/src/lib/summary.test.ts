import { describe, expect, it } from "vitest";
import type { Backups, Connector, Data, HealthHost, Host } from "../types";
import { checks, exposure, status } from "./status";
import { attention, names } from "./summary";

const NOW = new Date("2026-10-10T12:00:00+02:00").getTime();

function host(h: Partial<Host>): Host {
  return { id: 1, type: "proxy", enabled: true, domains: ["a.lan"], acl: "LAN", ssl: true, ssl_forced: true,
    service: { kind: "docker" }, public: { code: 200 }, backend: { up: true }, machine: "srv", ...h };
}

function data(hosts: Host[], extra: Partial<Data> = {}): Data {
  return {
    generated: "2026-10-10T09:55:00+00:00",
    page: { health_url: "", backups_url: "", stale_min: 75, map: false, links: [] },
    npm_instances: { NPM: "10.0.0.2" }, hosts,
    machine_list: [{ ip: "10.0.0.2", name: "srv", ping: true, off: false, services: 3, npm: 3, down: 0, ssh: { alias: "srv", port: 22, identity: "/k" }, info: {} },
                   { ip: "10.0.0.9", name: "PC", ping: false, off: true, services: 0, npm: 0, down: 0 }],
    ...extra,
  };
}

describe("names", () => {
  it("3 noms au plus, puis le reste", () => {
    expect(names(["a", "b"])).toBe("**a**, **b**");
    expect(names(["a", "b", "c", "d", "e"])).toBe("**a**, **b**, **c** … et 2 autres");
    expect(names(["a", "b", "c", "d"])).toBe("**a**, **b**, **c** … et 1 autre");
  });
});

describe("status / checks (même logique que la page actuelle)", () => {
  it("backend mort = en panne, à corriger", () => {
    const r = host({ backend: { up: false, err: "timeout" }, ip: "10.0.0.2", port: 80 });
    expect(status(r)[0]).toBe("bad");
    expect(checks(r)).toContain("down");
  });
  it("désactivé et backend mort = à nettoyer seulement", () => {
    expect(checks(host({ enabled: false, backend: { up: false } }))).toEqual(["obsolete"]);
  });
  it("sans ACL ni déclaration publique = ouvert", () => {
    expect(checks(host({ acl: undefined }))).toContain("open");
  });
  it("sans ACL mais DNS privé seulement = réseau local, pas ouvert", () => {
    const r = host({ acl: undefined, dns_lan: "private" });
    expect(checks(r)).not.toContain("open");
    expect(exposure(r)).toBe("lan");
  });
  it("un point validé quitte la liste, les autres restent", () => {
    const r = host({ acl: undefined, ssl_forced: false, accepted: ["ssl"] });
    expect(checks(r)).toEqual(["open"]);
    expect(exposure(host({ acl: undefined, accepted: ["open"] }))).toBe("lan");
  });
});

describe("accueil", () => {
  it("rien à signaler quand tout va bien", () => {
    const d = data([host({})]);
    expect(attention({ data: d, now: NOW })).toEqual([]);
  });

  it("redémarrage demandé et réécritures orphelines : des lignes d'attention, plus des paragraphes", () => {
    const d = data([host({})]);
    d.dns = { orphans: [{ domain: "vieux.lan" }], servers: {}, rewrites_diff: [], user_rules_diff: [] } as unknown as Data["dns"];
    const items = attention({ data: d, now: NOW, health: { timestamp: "", hosts: [{ id: "srv", name: "srv · prod · 10.0.0.2", reachable: true, level: "ok", reboot_required: true }] } });
    expect(items.map((i) => i.tab).sort()).toEqual(["dns", "machines"]);
    expect(items.find((i) => i.tab === "machines")!.text).toBe("Redémarrage demandé [[m:srv · prod|machines/10.0.0.2/watch/reboot]]");
    expect(items.find((i) => i.tab === "dns")!.text).toContain("1 réécriture AdGuard orpheline");
  });

  it("redémarrage demandé sur deux machines : une ligne chacune, son bouton ouvre la fiche de la machine", () => {
    const hosts = ["10.0.0.2", "10.0.0.3"].map((ip) => ({ id: ip, name: `srv · ${ip}`, reachable: true, level: "ok", reboot_required: true }));
    const items = attention({ data: data([host({})]), now: NOW, health: { timestamp: "", hosts } as never }).filter((i) => i.category === "sante");
    expect(items.map((i) => i.href)).toEqual(["machines/10.0.0.2/watch/reboot", "machines/10.0.0.3/watch/reboot"]);
    expect(items.every((i) => i.action === "Voir la machine")).toBe(true);
  });

  it("pannes, santé et sauvegardes triées par gravité, avec les noms", () => {
    const d = data([host({ domains: ["plex.lan"], ip: "10.0.0.9", port: 32400, backend: { up: false, err: "ConnectionRefusedError" } }), host({ id: 2, domains: ["x.lan"], webcheck: { cert_days: 5 } })]);
    const items = attention({
      data: d, now: NOW,
      health: { timestamp: "", hosts: [{ id: "srv", name: "srv · prod · 10.0.0.77", reachable: true, level: "warn",
        disks: [{ mount: "/", used_pct: 91, warning: true }] }] },
      backups: { generated: "", summary: { ok: 1, warn: 0, crit: 1, sets: 2, hosts: 1, volume: 0, no_offsite: 1 },
        issues: [{ level: "crit", set: "HA", text: "aucune copie hors machine à jour" }] },
    });
    expect(items.map((i) => [i.level, i.tab])).toEqual([
      ["crit", "services"], ["crit", "backups"], ["warn", "services"], ["warn", "machines"]]);
    expect(items[0].text).toBe("**plex.lan** ne répond plus, sur [[m:srv]] : NPM l'envoie vers 10.0.0.9:32400, connexion refusée (rien n'écoute sur ce port)");   // the target and the cause in words: a wrong port reads at once
    expect(items[3].text).toBe("[[m:srv · prod]] disque / rempli à 91 %");  // nom avec « · » gardé entier
    expect(items[3].href).toBe("machines/10.0.0.77/watch/disk");   // the link opens on the frame of the trouble
    expect(items[3]).not.toHaveProperty("fix");   // no « Régler » on Home: the settings are on the page « Voir » opens
  });

  it("la panne d'un service local porte sa source (agent) ; une entrée NPM, la sienne", () => {
    const local = host({ type: "local", domains: [], name: "brave", ip: "10.0.0.50", port: 34846,
      service: { kind: "process" }, by_agent: true, backend: { up: false } });
    const npm = host({ domains: ["plex.lan"], backend: { up: false } });
    const items = attention({ data: data([local, npm]), now: NOW });
    expect(items.find((i) => i.text.includes("brave"))!.via).toEqual(["agent MyServices"]);
    expect(items.find((i) => i.text.includes("plex.lan"))!.via).toEqual(["NPM"]);
  });
});

describe("services tombés : une ligne par service, pas par domaine", () => {
  const ha = (id: number, domain: string) => host({ id, domains: [domain], ip: "10.0.0.20", port: 8123, machine: "homeassistant",
    app: { key: "ha", label: "Home Assistant", confidence: "sure", connector: null }, backend: { up: false, err: "ConnectionRefusedError" } });
  const haMachine = { ip: "10.0.0.20", name: "homeassistant", ping: true, off: false, services: 3, npm: 3, down: 3 };
  const run = (hosts: Host[], ping: boolean) => {
    const d = data(hosts);
    d.machine_list = [...d.machine_list, { ...haMachine, ping } as unknown as Data["machine_list"][number]];
    return attention({ data: d, now: NOW });
  };

  it("trois domaines vers le même port : une seule ligne, le nom du service et le nombre de domaines", () => {
    const items = run([ha(1, "ha.lan"), ha(2, "ha.example.test"), ha(3, "hook.example.test")], true).filter((i) => i.tab === "services");
    expect(items).toHaveLength(1);
    expect(items[0].text).toBe("**Home Assistant** ne répond plus, sur [[m:homeassistant]] : 10.0.0.20:8123, connexion refusée (rien n'écoute sur ce port) (3 domaines)");
  });

  const haConn = (more: Partial<Connector> = {}): Connector => ({ type: "home-assistant", name: "home-assistant", ok: false, message: "machine injoignable", host: "10.0.0.20", ...more });

  it("machine qui ne répond plus au ping : une seule ligne, qui nomme ses services et connecteurs coupés", () => {
    const d = data([ha(1, "ha.lan"), ha(2, "ha.example.test"), host({ id: 4, domains: ["mqtt.lan"], ip: "10.0.0.20", port: 1883, backend: { up: false } })]);
    d.machine_list = [...d.machine_list, haMachine as unknown as Data["machine_list"][number]].map((m) => (m.ip === "10.0.0.20" ? { ...m, ping: false } : m));
    d.connectors = [haConn(), { type: "docker", name: "homeassistant", ok: false, message: "ssh", ip: "10.0.0.20" }, { type: "npm", name: "NPM", ok: false, message: "401" }];
    const items = attention({ data: d, now: NOW,
      health: { timestamp: "", hosts: [{ id: "ha", name: "homeassistant · 10.0.0.20", reachable: false, level: "down" }] },
      backups: { generated: "", summary: { ok: 0, warn: 0, crit: 0, sets: 0, hosts: 1, volume: 0, no_offsite: 0 }, hosts: [{ id: "h", label: "homeassistant", ip: "10.0.0.20", kind: "ssh" }] as unknown as Backups["hosts"],
        issues: [{ level: "down", set: "homeassistant", host_id: "h", text: "machine injoignable (timeout)" }] } });
    expect(items.map((i) => i.text)).toEqual([
      "[[m:homeassistant]] ne répond plus au ping (10.0.0.20) : coupés avec elle, les services **Home Assistant**, **mqtt.lan** et les connecteurs **home-assistant**, **Docker**",
      "Connecteur **NPM** (npm) : 401"]);   // a connector reading elsewhere keeps its line
  });

  it("service arrêté sur une machine qui répond : sa ligne dit que son connecteur ne le lit plus", () => {
    const d = data([ha(1, "ha.lan"), ha(2, "ha.example.test")]);
    d.machine_list = [...d.machine_list, haMachine as unknown as Data["machine_list"][number]];
    d.connectors = [haConn({ host: "ha.lan", message: "connexion refusée" })];   // its URL by a domain: NPM tells where it leads
    const items = attention({ data: d, now: NOW });
    expect(items.map((i) => i.text)).toEqual([
      "**Home Assistant** ne répond plus, sur [[m:homeassistant]] : 10.0.0.20:8123, connexion refusée (rien n'écoute sur ce port) (2 domaines) ; le connecteur **home-assistant** ne le lit plus non plus"]);
  });

  it("machine non suivie ou éteinte voulue : ses connecteurs en panne n'ont plus de ligne", () => {
    for (const quiet of [{ disabled: true, ping: false }, { off: true, ping: false }]) {
      const d = data([]);
      d.machine_list = [...d.machine_list, { ...haMachine, ...quiet } as unknown as Data["machine_list"][number]];
      d.connectors = [haConn({ type: "gpuviewr", name: "GpuViewR" }), haConn({ name: "par-dns", host: "dns-only.lan", host_ip: "10.0.0.20" }), { type: "npm", name: "NPM", ok: false, message: "401" }];
      expect(attention({ data: d, now: NOW }).map((i) => i.text)).toEqual(["Connecteur **NPM** (npm) : 401"]);   // a connector reading elsewhere keeps its line
    }
  });

  it("connecteur seul en panne (service en ligne) : sa ligne reste", () => {
    const d = data([]);
    d.connectors = [haConn({ message: "jeton refusé" })];
    expect(attention({ data: d, now: NOW }).map((i) => i.text)).toEqual(["Connecteur **home-assistant** (home-assistant) : jeton refusé"]);
  });

  it("un seul domaine : la ligne d'avant, avec où NPM l'envoie", () => {
    expect(run([ha(1, "ha.lan")], true).find((i) => i.tab === "services")!.text).toBe(
      "**ha.lan** ne répond plus, sur [[m:homeassistant]] : NPM l'envoie vers 10.0.0.20:8123, connexion refusée (rien n'écoute sur ce port)");
  });
});

describe("santé sur l'accueil", () => {
  const line = (h: Partial<HealthHost>, machines: { ip: string; name: string; ping: boolean }[] = []) => attention({ data: { ...data([]), machine_list: machines as unknown as Data["machine_list"] }, now: NOW,
    health: { timestamp: "", hosts: [{ id: "a", name: "10.0.0.2 · 10.0.0.2", reachable: true, level: "warn", ...h }] } })[0];

  it("donne le nom de la machine et la cause signalée par le serveur, pas ce qui attend", () => {
    const it0 = line({ checks: { load: "warn" }, load: { available: true, load_1: 8, ncpu: 4 } as HealthHost["load"], apt: { upgradable: 3 } as HealthHost["apt"] }, [{ ip: "10.0.0.2", name: "Tower", ping: true }]);
    expect(it0.text).toBe("[[m:Tower]] charge 8 pour 4 CPU");
    expect(it0.href).toBe("machines/10.0.0.2/watch/load");
  });

  it("deux causes au plus, le reste compté", () => {
    const disks = ["/", "/a", "/b"].map((mount) => ({ mount, used_pct: 91, warning: true }));
    expect(line({ disks }).text).toBe("[[m:10.0.0.2]] disque / rempli à 91 %\ndisque /a rempli à 91 % (+1)");
  });

  it("sans cause connue : la phrase générale et la page de la machine", () => {
    const it0 = line({});
    expect(it0.text).toBe("[[m:10.0.0.2]] est à surveiller");
    expect(it0.href).toBe("machines/10.0.0.2");
  });

  it("the whole sentence, and a hint that follows the cause", () => {
    const hung = "nov. 02 11:08:18 host kernel: INFO: task bash:2337998 blocked for more than 120 seconds.";
    const k = line({ checks: { kernel: "warn" }, kernel: { has_errors: true, samples: [hung, hung, hung] } });
    expect(k.text).toBe("[[m:10.0.0.2]] 3 processus bloqués sur le disque à 11:08 (copie, sauvegarde ?)");   // never cut
    expect(k.help).toContain("copie tournait");
    expect(line({ disks: [{ mount: "/", used_pct: 91, warning: true }] } as Partial<HealthHost>).help).toContain("monte le seuil");
    expect(line({ checks: { load: "warn" }, load: { available: true, load_1: 8, ncpu: 4 } as HealthHost["load"] }).help).toBe("");   // no limit to change: no hint
  });
});

describe("avertissements de l'accueil", () => {
  const base = () => data([host({})]);
  it("machines en ligne sans SSH : plus une alerte, la ligne est dans « Il manque » (lib/missing.ts)", () => {
    const d = base();
    d.machine_list.push({ ip: "10.0.0.5", name: "nas", ping: true, off: false, services: 0, npm: 0, down: 0 });
    expect(attention({ data: d, now: NOW }).filter((x) => x.tab === "machines")).toEqual([]);
  });
  it("Docker illisible : phrase claire, pas de doublon avec le connecteur", () => {
    const d = base();
    d.connectors = [{ type: "docker", name: "srv", ok: false, message: "ssh: connect timed out" } as never];
    const a = attention({ data: d, now: NOW });
    expect(a.filter((x) => x.text.includes("Docker illisible"))).toHaveLength(1);
    expect(a.some((x) => x.text.startsWith("Connecteur"))).toBe(false);
  });
  const dnsLost = (id: number) => host({ id, domains: [`h${id}.lan`], public: { err: "gaierror" } });
  it("peu d'entrées NPM avec avertissement : la raison exacte et le lien vers leur cadre", () => {
    const a = attention({ data: data([dnsLost(1), dnsLost(2), host({ id: 3 })]), now: NOW }).filter((x) => x.category === "services");
    expect(a.map((x) => x.text)).toEqual(["**h1.lan** : DNS absent", "**h2.lan** : DNS absent"]);
    expect(a[0].level).toBe("warn");
    expect(a[0].href).toBe("services/all/proxy1");
    expect(a[0].help).toContain("(NPM, Proxy Hosts n° 1)");
  });
  it("DNS absent sur une redirection : le conseil nomme le NPM, son onglet et le numéro", () => {
    const r = host({ id: "npm_echosystem/2" as never, type: "redirect", npm: "npm_echosystem", domains: ["wiki.example.org"], public: { err: "gaierror" } });
    const a = attention({ data: data([r]), now: NOW }).filter((x) => x.category === "services");
    expect(a[0].help).toContain("(npm_echosystem, Redirection Hosts n° 2)");
  });
  it("beaucoup d'entrées NPM avec avertissement : une ligne groupée", () => {
    const a = attention({ data: data([1, 2, 3, 4].map(dnsLost)), now: NOW }).filter((x) => x.text.includes("NPM avec avertissement"));
    expect(a).toHaveLength(1);
    expect(a[0].text).toContain("4 entrées");
    expect(a[0].href).toBeUndefined();
  });
});

describe("every attention line leads somewhere", () => {
  it("has a category, a button label and a target (filter or exact address)", () => {
    const d = { generated: "", hosts: [host({ backend: { up: false }, public: { code: 502 } })], machine_list: [{ name: "pc", ip: "10.0.0.2", ping: false, off: false, services: 0, npm: 0, down: 0 }],
      connectors: [{ type: "x", name: "c", ok: false, message: "m" }, { type: "docker", name: "d", ok: false, message: "m" }] } as unknown as Data;
    const got = attention({ data: d, now: NOW, backups: { generated: "", summary: { ok: 0, warn: 0, crit: 1, sets: 1, hosts: 1, volume: 0, no_offsite: 0 }, issues: [{ level: "crit", set: "s", text: "absente" }] } });
    expect(got.length).toBeGreaterThanOrEqual(5);
    expect(got.every((i) => !!i.category && i.action.length > 0 && (!!i.sel || !!i.href || i.tab))).toBe(true);
    expect(got.find((i) => i.category === "machines")?.sel).toEqual({ state: ["down"] });
    expect(got.find((i) => i.text.startsWith("Docker illisible"))?.href).toBe("settings/machines/ssh");
    expect(got.find((i) => i.category === "sauvegardes")?.action).toBe("Voir le jeu");
  });

  it("connector dot: a failed, stale or partial reading, never a point the tool reports", () => {
    const d = { generated: "", hosts: [], machine_list: [], connectors: [
      { type: "a", name: "fail", ok: false, message: "refused" }, { type: "b", name: "old", ok: true, stale: true, message: "" },
      { type: "c", name: "half", ok: true, warning: "lecture partielle : ss without root", message: "" }, { type: "process", name: "dev", ip: "10.0.0.2", ok: true, warning: "x", message: "" }, { type: "nextcloud", name: "fine", ok: true, message: "" }] } as unknown as Data;
    const texts = attention({ data: d, now: NOW }).filter((i) => i.dot === "connectors").map((i) => i.text);
    expect(texts).toHaveLength(3);
    expect(texts[1]).toContain("lecture périmée");
    expect(texts[2]).toContain("lecture partielle : ss without root");
    expect(attention({ data: d, now: NOW }).find((i) => i.dot === "connectors")?.edit).toEqual({ kind: "connector", type: "a", name: "fail" });   // its own window, over the dashboard
  });
});

describe("disk of a backup machine", () => {
  const summary = { ok: 1, warn: 1, crit: 0, sets: 1, hosts: 2, volume: 0, no_offsite: 0 };
  const backups = { generated: "", summary, issues: [
    { level: "warn" as const, set: "Dev", host_id: "dev", ip: "10.0.0.2", kind: "disk" as const, text: "disque / rempli à 81 %" },
    { level: "warn" as const, set: "NAS", host_id: "nas", ip: "10.0.0.3", kind: "disk" as const, text: "disque /data rempli à 90 %" }] };
  const health = { timestamp: "", hosts: [{ id: "dev", name: "dev · 10.0.0.2", reachable: true, level: "warn" as const, disks: [{ mount: "/", used_pct: 85, warning: true }] }] };

  it("is left to Health when Health reads that machine, kept with its own hint otherwise", () => {
    const items = attention({ data: data([]), health, backups, now: NOW }).filter((i) => i.category === "sauvegardes");
    expect(items.map((i) => i.text)).toEqual(["Sauvegarde **NAS** : disque /data rempli à 90 %"]);
    expect(items[0].help).toContain("garde moins de copies");
  });
});

describe("backup set with several reasons", () => {
  const haMachine = { ip: "10.0.0.20", name: "homeassistant", ping: true, off: false, services: 0, npm: 0, down: 0 };
  const why = ["aucune copie hors machine à jour", "copie Offsite : en retard sur la source : a.tar", "copie Proxmox : en retard sur la source : a.tar", "copie NAS : absente"];
  const backups: Backups = { generated: "", summary: { ok: 0, warn: 0, crit: 1, sets: 1, hosts: 1, volume: 0, no_offsite: 1 },
    hosts: [{ id: "h", label: "homeassistant", ip: "10.0.0.20", kind: "ssh" }] as unknown as Backups["hosts"],
    sets: [{ id: "ha", label: "HA : auto", origin: "h" }] as unknown as Backups["sets"],
    issues: why.map((text) => ({ level: "crit" as const, set: "HA : auto", set_id: "ha", text })) };
  const run = (ping: boolean) => {
    const d = data([]);
    d.machine_list = [...d.machine_list, { ...haMachine, ping } as unknown as Data["machine_list"][number]];
    return attention({ data: d, now: NOW, backups });
  };

  it("is one line, its copies in trouble named together", () => {
    expect(run(true).map((i) => i.text)).toEqual(["Sauvegarde **HA : auto** : aucune copie hors machine à jour ; 3 copies en retard ou en erreur (Offsite, Proxmox, NAS)"]);
  });

  it("goes on its machine's line when that machine no longer answers", () => {
    expect(run(false).map((i) => i.text)).toEqual(["[[m:homeassistant]] ne répond plus au ping (10.0.0.20) : coupés avec elle, la sauvegarde **HA : auto**"]);
  });
});
