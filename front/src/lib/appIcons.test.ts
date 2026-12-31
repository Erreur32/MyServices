import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { appIcon, modelIcon, toolIcon } from "./appIcons";

describe("appIcon", () => {
  it("trouve l'icône d'après le nom lisible de l'appli", () => {
    expect(appIcon(["Proxmox VE"])).toMatch(/icons\/proxmox\.svg$/);
    expect(appIcon(["Home Assistant"])).toMatch(/icons\/home-assistant\.svg$/);
  });
  it("connaît les icônes des connecteurs (Proxmox Backup = Proxmox)", () => {
  expect(appIcon(["Proxmox Backup Server"])).toMatch(/icons\/proxmox\.svg$/);
  for (const [n, f] of [["Dockhand", "dockhand"], ["LogviewR", "logviewr"], ["MynetworK", "mynetwork"], ["Web-Check", "web-check"], ["Veeam Backup & Replication", "veeam"]]) expect(appIcon([n])).toMatch(new RegExp(`icons/${f}\\.svg$`));
});
it("connaît Docker et Nginx", () => {
    expect(appIcon(["Docker"])).toMatch(/icons\/docker\.svg$/);
    expect(appIcon(["Nginx"])).toMatch(/icons\/nginx\.svg$/);
  });
  it("prend la première appli qui a une icône ; rien sinon", () => {
    expect(appIcon(["Gotify", "UniFi"])).toMatch(/icons\/unifi\.svg$/);
    expect(appIcon(["Gotify"])).toBeNull();
    for (const [n, f] of [["Healthchecks", "healthchecks"], ["CrowdSec", "crowdsec"], ["Technitium DNS", "technitium"], ["Onduleur (NUT)", "nut"], ["Nextcloud", "nextcloud"]]) expect(appIcon([n])).toMatch(new RegExp(`icons/${f.replace(/[()]/g, "")}\\.svg$`));
    expect(appIcon(undefined)).toBeNull();
  });
});

describe("toolIcon", () => {
  it("every program with a logo points to a file of public/icons, an agent to its server's", () => {
    const keys = ["croc", "beszel-agent", "hawser", "patchmon-agent", "pulse-agent", "ollama", "uv", "yt-dlp", "herdr", "superfile", "yazi", "llmfit", "starship", "zellij", "nnn", "sshm", "docker-compose", "go-hass-agent"];
    for (const key of keys) {
      const file = toolIcon({ key, label: "" })?.split("/").pop() ?? "none";
      expect(existsSync(join(import.meta.dirname, "../../public/icons", file)), key).toBe(true);
    }
    expect(toolIcon({ key: "hawser", label: "Hawser" })).toMatch(/dockhand\.svg$/);
  });
  it("a program added by an admin: by its whole name, nothing when unknown", () => {
    expect(toolIcon({ key: "my-gitea", label: "Gitea" })).toMatch(/gitea\.svg$/);
    expect(toolIcon({ key: "gdu", label: "gdu" })).toBeNull();
  });
});

describe("icon files", () => {
  it("every name points to a file of public/icons, and the new connectors have one", async () => {
    const { readdirSync } = await import("node:fs");
    const files = new Set(readdirSync(new URL("../../public/icons", import.meta.url)));
    const names = ["Pulse", "Arcane", "Glances", "GpuViewR", "NetAlertX", "Speedtest Tracker", "OpenSpeedTest", "Umami", "Rybbit", "Wazuh", "Webmin", "Tautulli", "Dozzle (agent)",
      "Bazarr", "Overseerr / Jellyseerr", "qBittorrent", "Transmission", "Backrest", "borgmatic (Borg)", "UrBackup", "Veeam Backup for Microsoft 365", "Veeam Agent",
      "Unraid", "Proxmox Datacenter Manager", "KVM / libvirt", "Incus", "LXD", "VirtualBox", "Hyper-V", "Whisparr", "Box internet (UPnP IGD)", "OpenWrt", "MikroTik RouterOS", "Routeur Asus (AsusWRT / Merlin)", "TP-Link Archer (routeur)", "FRITZ!Box", "SFR Box", "Livebox", "Vodafone Station", "Sagemcom F@st", "Bbox Bouygues", "Swisscom Internet-Box", "Compal Connect Box", "Telekom Speedport", "Passerelle Technicolor (Homeware)", "T-Mobile Home Internet", "Hitron CODA", "Verizon Fios Router", "Arris SURFboard"];
    for (const n of names) {
      const src = appIcon([n]);
      expect(src, n).not.toBeNull();
      expect(files.has(src!.split("/").pop()!), n).toBe(true);
    }
  });
});

describe("logo d'un service", () => {
  it("appli reconnue, nom ou image, puis type", async () => {
    const { serviceIcon } = await import("./appIcons");
    expect(serviceIcon({ app: { label: "Home Assistant" } })).toMatch(/home-assistant\.svg$/);
    expect(serviceIcon({ service: { name: "npm", image: "jc21/nginx-proxy-manager:latest", kind: "docker" } })).toMatch(/nginx-proxy-manager\.svg$/);
    expect(serviceIcon({ service: { name: "monappli", image: "x/y", kind: "docker" } })).toMatch(/docker\.svg$/);
    expect(serviceIcon({ service: { name: "site", kind: "web" } })).toBeNull();
    expect(serviceIcon({ favicon: "a.png", service: { name: "monappli", kind: "docker" } })).toMatch(/api\/v1\/favicon\/a\.png$/);
    expect(serviceIcon({ favicon: "a.png", app: { label: "Home Assistant" } })).toMatch(/home-assistant\.svg$/);
    expect(serviceIcon({})).toBeNull();
  });
});

describe("programs without a connector", () => {
  it("a known process has its logo, by its whole name; the icon its site gives comes first", async () => {
    const { serviceIcon } = await import("./appIcons");
    const process = (name: string, o = {}) => serviceIcon({ service: { name, kind: "process" }, ...o });
    for (const [n, f] of [["node", "nodejs.svg"], ["python3", "python.svg"], ["python3.13", "python.svg"], ["croc", "croc.png"], ["vmms", "hyper-v.svg"], ["spiceproxy work", "proxmox.svg"]]) expect(process(n), n).toContain(`icons/${f}`);
    expect(process("node-thing")).toBeNull();
    expect(process("python3", { favicon: "a.png" })).toContain("favicon/a.png");
    expect(process("exim4", { app: { label: "Exim" } })).toContain("exim.png");
  });
  it("every logo of these tables is a file of public/icons", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const files = new Set(readdirSync(new URL("../../public/icons", import.meta.url)));
    const source = readFileSync(new URL("./appIcons.ts", import.meta.url), "utf8");
    const tables = source.slice(source.indexOf("const EXACT"), source.indexOf("/** Adresse")) + source.slice(source.indexOf("const PROCESS"), source.indexOf("function processIcon"));
    const names = [...tables.matchAll(/[:,] "([a-z0-9.-]+)"[,\]\s]/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(40);
    for (const n of names) expect(files.has(n.includes(".") ? n : `${n}.svg`), n).toBe(true);
  });
});

describe("photos par modèle", () => {
  it("Freebox : Ultra (aussi « v9 »), Revolution (« v6 »), Pop (aussi « v8 ») ; une autre Freebox a le logo Freebox, un modèle absent rien", () => {
    expect(modelIcon("Freebox v9 (r1)")).toMatch(/freebox-ultra\.png$/);
    expect(modelIcon("Freebox Ultra")).toMatch(/freebox-ultra\.png$/);
    expect(modelIcon("Freebox Revolution")).toMatch(/freebox-revolution\.png$/);
    expect(modelIcon("Freebox v6")).toMatch(/freebox-revolution\.png$/);
    expect(modelIcon("Freebox Pop")).toMatch(/freebox-pop\.png$/);
    expect(modelIcon("Freebox v8 (r1)")).toMatch(/freebox-pop\.png$/);
    expect(modelIcon("Freebox Delta")).toMatch(/freebox\.svg$/);
    expect(modelIcon("Freebox v7 (r1)")).toMatch(/freebox\.svg$/);
    expect(modelIcon(undefined)).toBeNull();
  });
  it("UniFi : les bornes ont leur photo, une console ou un switch le logo UniFi", () => {
    for (const m of ["U6-Pro", "U7 Pro", "UAP-AC-Lite", "UniFi AP", "nanoHD"]) expect(modelIcon(m), m).toMatch(/unifi-ap\.png$/);
    for (const m of ["UCG-Fiber", "UDMA6A8", "UDM-Pro", "USW-24", "USW Flex 2.5G 8 PoE", "USG-3P", "UNVR"]) expect(modelIcon(m), m).toMatch(/unifi\.svg$/);
    expect(modelIcon("Raspberry Pi")).toBeNull();
  });
  it("chaque photo existe dans public/icons", () => {
    for (const m of ["Freebox Ultra", "Freebox Revolution", "Freebox Pop", "Freebox Delta", "U6-Pro", "UDM-Pro"]) {
      const file = modelIcon(m)!.split("/icons/")[1];
      expect(existsSync(join(__dirname, "../../public/icons", file)), file).toBe(true);
    }
  });
});
