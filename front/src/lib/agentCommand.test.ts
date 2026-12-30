import { describe, expect, it } from "vitest";
import { agentBoxes, appRights, stillUsed, betterAddress, boxTitle, cleanAgentUrl, installCommand, isPublicIp, localClear, npmProblem, onTlsPort, outsideProblem, tlsAddress, type AgentOptions } from "./agentCommand";

describe("commande d'installation de l'agent", () => {
  it("accepte une adresse http(s)://hôte[:port] et retire le « / » final", () => {
    expect(cleanAgentUrl("http://192.168.1.10:8091/")).toBe("http://192.168.1.10:8091");
    expect(cleanAgentUrl(" https://ms.lan ")).toBe("https://ms.lan");
    expect(cleanAgentUrl("http://[fd00::1]:8091")).toBe("http://[fd00::1]:8091");
  });
  it("refuse ce que le serveur refuserait (chemin, autre schéma, caractères dangereux)", () => {
    for (const bad of ["", "ftp://x", "http://x/chemin", "http://a b", "javascript:alert(1)", "http://x'; calc; '", "192.168.1.10:8091"]) {
      expect(cleanAgentUrl(bad), bad).toBeNull();
    }
  });
  it("proposes the https address of MyServices instead of a clear one", () => {
    const clear = "http://192.168.1.10:8090";
    expect(betterAddress(clear, "https://ms.lan", clear)).toBe("https://ms.lan");
    expect(betterAddress(clear, null, "https://page.lan")).toBe("https://page.lan");
    expect(betterAddress(clear, null, clear)).toBeNull();
    expect(betterAddress("https://autre.lan", "https://ms.lan", clear)).toBeNull();
  });
  it("la commande suit l'adresse saisie", () => {
    const fake = ["msv", "agent", "factice"].join("_"), a = installCommand("http://192.168.1.10:5180", fake), b = installCommand("http://192.168.1.10:8091/", fake);
    expect(a).toContain("$env:MSV_URL = 'http://192.168.1.10:5180'");
    expect(b).toContain("$env:MSV_URL = 'http://192.168.1.10:8091'");
    expect(b?.split("\n")[2]).toBe(`$env:MSV_CODE = '${fake}'`);   // le code figure dans la troisième ligne, tel quel
    expect(installCommand("n'importe quoi", "t")).toBeNull();
  });
  it("commande Linux : variables exportées puis installateur sous sudo", () => {
    const fake = ["msv", "agent", "factice"].join("_"), c = installCommand("http://192.168.1.10:8091/", fake, "linux")?.split("\n");
    expect(c?.[0]).toBe("export MSV_URL='http://192.168.1.10:8091'");
    expect(c?.[1]).toBe(`export MSV_CODE='${fake}'`);
    expect(c?.[2]).toContain("/agent/install.sh");
    expect(c?.[2]).toContain("sudo env");
    expect(installCommand("n'importe quoi", "t", "linux")).toBeNull();
  });

  it("adds the sudo rules to a Linux command only when asked", () => {
    expect(installCommand("http://192.168.1.10:8091", "t", "linux")).not.toContain("MSV_SUDO");
    expect(installCommand("http://192.168.1.10:8091", "t", "linux", { sudo: true })).toContain("sudo env MSV_SUDO=1 MSV_URL=");
    expect(installCommand("http://192.168.1.10:8091", "t", "windows", { sudo: true })).not.toContain("MSV_SUDO");
  });
  it("says in both commands whether the machine takes new scripts, and nothing when it was not chosen", () => {
    const cmd = (kind: "linux" | "windows", updates?: boolean) => installCommand("http://192.168.1.10:8091", "t", kind, { updates });
    expect(cmd("linux", true)).toContain("sudo env MSV_UPDATES=1 MSV_URL=");
    expect(cmd("linux", false)).toContain("sudo env MSV_UPDATES=0 MSV_URL=");
    expect(cmd("windows", true)).toContain("$env:MSV_UPDATES = '1'\n$env:MSV_URL");
    expect(cmd("windows", false)).toContain("$env:MSV_UPDATES = '0'\n$env:MSV_URL");
    for (const kind of ["linux", "windows"] as const) expect(cmd(kind)).not.toContain("MSV_UPDATES");
    const disks = (smart?: boolean) => installCommand("http://192.168.1.10:8091", "t", "windows", { smart, updates: true });
    expect(disks(true)).toContain("$env:MSV_UPDATES = '1'\n$env:MSV_SMART = '1'\n$env:MSV_URL");
    expect(disks(false)).toContain("$env:MSV_SMART = '0'\n");   // unticked on purpose: the installer stops reading them
    expect(disks()).not.toContain("MSV_SMART");                 // nothing said: the installer keeps its choice
    const saves = (backups?: boolean, backupDirs?: string) => installCommand("http://192.168.1.10:8091", "t", "windows", { backups, backupDirs });
    expect(saves(true, "D:\\Backups\\, E:\\My Save, F:\\it's, G:\\..\\x, /srv")).toContain("$env:MSV_BACKUP_DIRS = 'D:\\Backups,E:\\My Save'\n");
    expect(saves(false)).toContain("$env:MSV_BACKUPS = '0'\n");
    expect(saves(true, "")).not.toContain("MSV_BACKUP");                // no folder: the installer keeps its own
    expect(saves()).not.toContain("MSV_BACKUP");
  });
  it("lets the installer detect sudo, disks and backups (MSV_AUTO), and keeps the boxes it never ticks", () => {
    const c = installCommand("http://10.0.0.5:8090", "msv_code_x", "linux", { auto: true, sudo: true, dns: true, smart: true, docker: true, backupDirs: "/srv/save" }) ?? "";
    expect(c).toContain("MSV_AUTO=1");
    expect(c).toContain("MSV_DOCKER=1");
    expect(c).toContain("MSV_BACKUP_DIRS=/srv/save");
    for (const flag of ["MSV_SUDO", "MSV_SMART", "MSV_BACKUPS="]) expect(c).not.toContain(flag);
    expect(c).toContain("MSV_DNS=1");   // never detected: said as soon as a connector needs it
  });

  it("adds the backup and NPM options, and only safe paths", () => {
    const env = (o: AgentOptions) => /sudo env (.*)MSV_URL=/.exec(installCommand("http://192.168.1.10:8091", "t", "linux", o) ?? "")?.[1];
    expect(env({ backups: true, backupDirs: "/mnt/a, /mnt/b" })).toBe("MSV_BACKUPS=1 MSV_BACKUP_DIRS=/mnt/a,/mnt/b ");
    expect(env({ backups: true, backupDirs: "/mnt/a;rm -rf /" })).toBe("MSV_BACKUPS=1 ");
    expect(env({ backups: false, backupDirs: "/mnt/a" })).toBe("");
    expect(env({ dns: true })).toBe("MSV_DNS=1 ");
    expect(env({ smart: true })).toBe("MSV_SMART=1 ");
    expect(env({ borgmatic: true })).toBe("MSV_BORGMATIC=1 ");
    expect(env({ npm: "" })).toBe("MSV_NPM=install ");
    expect(env({ npm: " ", npmUrl: "http://127.0.0.1:8081" })).toBe("MSV_NPM=install MSV_NPM_URL=http://127.0.0.1:8081 ");
    expect(env({ npm: "/opt/npm-api.sh", npmUrl: "http://x:1" })).toBe("MSV_NPM=/opt/npm-api.sh ");
    expect(env({ npm: "", npmAuto: false })).toBe("MSV_NPM=install MSV_NPM_AUTO=0 ");   // update turned off: said in the command
    expect(env({ npm: "", npmAuto: true })).toBe("MSV_NPM=install ");                   // on is the default: nothing to add
    expect(env({ npm: "/opt/npm-api.sh", npmAuto: false })).toBe("MSV_NPM=/opt/npm-api.sh ");   // a copy set by hand is never replaced
    expect(env({ npm: "/opt/$(id)" })).toBe("");
    expect(env({ npm: "", npmUrl: "https://x" })).toBe("");
    expect(npmProblem({ npm: "relatif/npm-api.sh" })).toBe(true);
    expect(npmProblem({})).toBe(false);
  });

  it("warns about plain http on the local network only", () => {
    for (const url of ["http://192.168.1.10:8090", "http://ms.lan", "http://nas:8090"]) expect(localClear(url), url).toBe(true);
    for (const url of ["https://192.168.1.10", "http://100.100.1.1:8090", "http://203.0.113.7:8032", "http://ms.example.org"]) expect(localClear(url), url).toBe(false);
  });
  it("never asks the installer to accept plain http across the internet", () => {
    for (const kind of ["linux", "windows"] as const) expect(installCommand("http://203.0.113.7:8032", "t", kind, { sudo: true })).not.toContain("ALLOW_HTTP");
  });

  it("tells a machine outside the network from one inside", () => {
    expect(isPublicIp("203.0.113.7")).toBe(true);
    for (const ip of ["192.168.1.10", "10.0.0.2", "172.16.0.1", "100.100.1.1", "ms.lan"]) expect(isPublicIp(ip), ip).toBe(false);
  });

  it("names what a machine outside the network cannot use", () => {
    for (const url of ["http://192.168.1.10:8090", "http://myservices:8090", "https://ms.lan"]) expect(outsideProblem(url), url).toBe("private");
    expect(outsideProblem("http://ms.example.org")).toBe("clear");
    for (const url of ["https://ms.example.org", "http://100.100.1.1:8090", "http://ms.tail1234.ts.net:8090", "pas une adresse"]) expect(outsideProblem(url), url).toBeNull();
  });
});

describe("cases d'un agent", () => {
  const on = (o?: AgentOptions) => agentBoxes(o).filter((b) => b.on).map((b) => b.label);
  it("montre toutes les cases, cochées ou non", () => {
    expect(agentBoxes()).toHaveLength(4);
    expect(agentBoxes({ borgmatic: true }).at(-1)).toMatchObject({ label: "borgmatic", on: true });
    expect(on()).toEqual([]);
    expect(on({ sudo: true, dns: true, npm: "" })).toEqual(["sudo"]);   // the applications belong to their connector
  });
  it("Windows a les cases des disques et des sauvegardes", () => {
    expect(agentBoxes({ smart: true, sudo: true }, "windows").map((b) => [b.label, b.on])).toEqual([["disques", true], ["sauvegardes", false]]);
    expect(agentBoxes({ backups: true, backupDirs: "D:\\Backups" }, "windows")[1]).toMatchObject({ label: "sauvegardes", on: true, detail: "D:\\Backups" });
  });
  it("DNS and NPM: only where the right is installed, and said when no connector uses it", () => {
    const labels = (o?: AgentOptions, unused?: string[]) => appRights(o, unused).map((r) => r.label);
    expect(labels()).toEqual([]);
    expect(labels({ dns: true, npm: "" })).toEqual(["DNS local", "NPM"]);
    expect(labels({ dns: true, npm: "/a/npm-api.sh" }, ["dns", "pve"])).toEqual(["DNS local : droit inutile", "NPM"]);
    expect(appRights({ dns: true, npm: "" }, ["dns"]).map((r) => r.used)).toEqual([false, true]);
  });
  it("a new command leaves out what no connector asks for, and keeps the rest", () => {
    const now = { sudo: true, dns: true, npm: "", npmAuto: false };
    expect(stillUsed(now, ["dns", "npm", "pve"])).toEqual({ sudo: true, noPve: true });
    expect(stillUsed(now)).toEqual(now);
    expect(installCommand("http://10.0.0.5:8090", "c", "linux", stillUsed(now, ["dns", "npm", "pve"]))).toContain("sudo env MSV_SUDO=1 MSV_NO_PVE=1 MSV_URL=");
  });
  it("chaque case a son aide", () => {
    expect(agentBoxes().every((b) => b.help.length > 0)).toBe(true);
    expect(boxTitle({ on: true, detail: "/x", help: "aide" })).toBe("installé (/x). aide");
    expect(boxTitle({ on: false, help: "aide" })).toBe("non installé. aide");
  });
});

describe("the HTTPS port of the agents", () => {
  const tls = { port: 8091, pin: "sha256//abc=", sha256: "ab12", check: "public static class MsvPin {}" };
  it("replaces a plain address, never an https one nor a closed port", () => {
    expect(tlsAddress("http://192.168.1.10:8090", tls)).toBe("https://192.168.1.10:8091");
    expect(tlsAddress("http://[fd00::1]:8090/", tls)).toBe("https://[fd00::1]:8091");
    expect(tlsAddress("https://ms.example.org", tls)).toBeNull();
    expect(tlsAddress("http://192.168.1.10:8090", null)).toBeNull();
    expect(onTlsPort("https://192.168.1.10:8091", tls)).toBe(true);
    for (const url of ["https://ms.example.org", "http://192.168.1.10:8091", "https://192.168.1.10:18091"]) expect(onTlsPort(url, tls), url).toBe(false);
  });
  it("makes a command that accepts this server only", () => {
    const linux = installCommand("https://192.168.1.10:8091", "c", "linux", {}, tls), windows = installCommand("https://192.168.1.10:8091", "c", "windows", {}, tls);
    expect(linux).toContain(`curl -fsSk --pinnedpubkey "$MSV_PIN" "$MSV_URL/agent/install.sh" | sudo env MSV_PIN="$MSV_PIN" MSV_URL=`);
    expect(linux).toContain("export MSV_PIN='sha256//abc='");
    expect(windows).toContain("$env:MSV_CERT = 'ab12'");
    expect(windows?.indexOf("ServerCertificateValidationCallback")).toBeLessThan(windows?.indexOf("DownloadString") ?? 0);
  });
  it("changes nothing for another address: no unchecked certificate", () => {
    for (const kind of ["linux", "windows"] as const) {
      expect(installCommand("https://ms.example.org", "c", kind, {}, tls)).toBe(installCommand("https://ms.example.org", "c", kind));
      expect(installCommand("https://ms.example.org", "c", kind)).not.toMatch(/-k |MSV_PIN|MSV_CERT/);
    }
  });
});
