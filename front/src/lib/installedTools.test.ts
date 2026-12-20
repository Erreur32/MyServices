import { describe, expect, it } from "vitest";
import type { GithubStatus, Health, ServiceStatus, ToolItem } from "../types";
import { searchHit } from "./filter";
import { addLine, askedText, githubNote, ownerFix, versionKey, newer, readAt, serviceUpdate, shownState, toolRows, toolText, unreadMachines, updatesCount, withPref, type ToolReading } from "./installedTools";

const item = (o: Partial<ToolItem>): ToolItem => ({
  key: "croc", label: "croc", path: "/usr/local/bin/croc", src: "c", kind: "outil", repo: "schollz/croc", update: "", note: "",
  unit: null, unit_state: null, version: "10.4.3", raw: "", read: "1", latest: "11.6.8", state: "maj", ...o,
});
const health = (...hosts: object[]) => ({ hosts }) as unknown as Health;
const NONE = { ignored: {}, muted: [], hidden: [] };
const H = health(
  { id: "j", name: "Jarvis · 10.0.0.1", reachable: true, tools: { available: true, items: [
    item({}), item({ key: "hawser", label: "Hawser", path: "/usr/local/bin/hawser", kind: "continu", unit: "hawser", unit_state: "failed", state: "ok", latest: "0.2.54", version: "0.2.54" })] } },
  { id: "t", name: "Tower · 10.0.0.2", reachable: true, tools: { available: false, items: [] } },
  { id: "m", name: "Webhost · 10.0.0.3", reachable: false, tools: { available: true, items: [item({})] } },
  { id: "x", name: "Other · 10.0.0.4", reachable: true },
);

describe("installed tools", () => {
  it("one row per program of a machine read, its state once the choices apply", () => {
    const rows = toolRows(H, NONE);
    expect(rows.map((r) => [r.id, r.machine, r.shown, r.down])).toEqual([["j|/usr/local/bin/croc", "Jarvis", "maj", false], ["j|/usr/local/bin/hawser", "Jarvis", "ok", true]]);
    expect(updatesCount(rows)).toBe(1);
    expect(unreadMachines(H)).toEqual(["Tower"]);   // its agent does not read them yet
    expect(toolRows(null, NONE)).toEqual([]);
  });
  it("a version ignored is ok until a newer one, a hidden row is not counted", () => {
    expect(shownState(item({}), "11.6.8")).toBe("ok");
    expect(shownState(item({ latest: "11.7.0" }), "11.6.8")).toBe("maj");
    const rows = toolRows(H, { ...NONE, ignored: { "j|/usr/local/bin/croc": "11.6.8" } });
    expect([rows[0].shown, rows[0].ignored]).toEqual(["ok", true]);
    expect(updatesCount(toolRows(H, { ...NONE, hidden: ["j|/usr/local/bin/croc"] }))).toBe(0);
    expect(toolRows(H, { ...NONE, muted: ["hawser"] })[1].muted).toBe(true);
  });
  it("the choices change one at a time", () => {
    const p = withPref(withPref(NONE, "muted", "croc", true), "ignored", "a|b", true, "1.0");
    expect(p).toEqual({ ignored: { "a|b": "1.0" }, muted: ["croc"], hidden: [] });
    expect(withPref(withPref(p, "muted", "croc", false), "ignored", "a|b", false)).toEqual(NONE);
  });
  it("the line to add on the machine", () => {
    expect(addLine({ name: "websocat", path: "/usr/local/bin/websocat", repo: "vi/websocat", arg: "--version", unit: "" }))
      .toBe("echo 'websocat /usr/local/bin/websocat repo=vi/websocat' | sudo tee -a /etc/myservices-agent/tools");
    expect(addLine({ name: "my tool", path: "/opt/x/y", repo: "", arg: "version", unit: "x.service" }))
      .toBe("echo 'mytool /opt/x/y arg=version unit=x.service' | sudo tee -a /etc/myservices-agent/tools");
  });
  it("a service its connector reads, with a newer stable release", () => {
    expect([newer("v0.41.0", "0.40.19"), newer("0.40.19", "0.40.19"), newer("1.14", "1.14.0"), newer("2.0", "abc"), newer(null, "1")]).toEqual([true, false, false, false, false]);
    const h = { hosts: [], tools_latest: { "ollama/ollama": { version: "0.41.0", url: "u" } } } as unknown as Health;
    const card = (connector: string, version: string | null) => ({ connector, version }) as ServiceStatus;
    expect(serviceUpdate([card("adguard", "1.0"), card("ollama", "0.40.19")], h)).toEqual({ version: "0.40.19", latest: "0.41.0", url: "u" });
    expect(serviceUpdate([card("ollama", "0.41.0")], h)).toBeNull();
    expect(serviceUpdate([card("hermes", "0.1")], h)).toBeNull();   // its latest release not read yet
    expect(serviceUpdate([card("ollama", null)], null)).toBeNull();
  });

  it("a search finds a program by name, path, repository, machine or systemd unit", () => {
    const rows = toolRows(H, NONE);
    const hit = (q: string) => rows.filter((r) => searchHit(toolText(r), q)).map((r) => r.key);
    expect(hit("hawser")).toEqual(["hawser"]);
    expect(hit("10.4.3")).toEqual(["croc"]);
    expect(hit("/usr/local/bin")).toEqual(["croc", "hawser"]);
    expect(hit("jarvis HAWSER")).toEqual(["hawser"]);
    expect(hit("10.0.0.1 failed")).toEqual([]);
    expect(hit("10.0.0.1 0.2.54")).toEqual(["hawser"]);
    expect(hit("absent")).toEqual([]);
    expect(hit("")).toHaveLength(rows.length);
  });
});

describe("githubNote", () => {
  const g = (o: Partial<GithubStatus>): GithubStatus => ({ at: 1, asked: 3, ok: 3, none: 0, refused: 0, quota: false, unreachable: false, remaining: 4987, limit: 5000, token: true, ...o });
  it("names the unreadable answers, before the quota", () => {
    expect(githubNote(g({ unreadable: 1 }))).toEqual({ tone: "warn", text: "1 réponse(s) GitHub illisible(s) au dernier passage : ces programmes sont redemandés au passage suivant (4987 sur 5000 requêtes restantes cette heure)." });
  });
  it("says nothing before GitHub was ever asked", () => expect(githubNote(null)).toBeNull());
  it("token read, quota left", () => expect(githubNote(g({}))).toEqual({ text: "GitHub : jeton lu, 4987 sur 5000 requêtes restantes cette heure." }));
  it("warns on a refused token first", () => expect(githubNote(g({ refused: 2, quota: true }))?.tone).toBe("warn"));
  it("anonymous quota reached: suggests a token", () => expect(githubNote(g({ token: false, quota: true, remaining: 0, limit: 60 }))?.text).toContain("MYSERVICES_GITHUB_TOKEN"));
});

describe("read again now", () => {
  const reading = (o: Partial<ToolReading>): ToolReading => ({ id: "j", machine: "Jarvis", ip: "10.0.0.1", via: "ssh", read_at: 1, asked_at: 2, pending: true,
    old_agent: false, expected_at: Date.UTC(2026, 11, 6, 14, 40) / 1000, ...o });
  it("when the programs were read, else when the machine was", () => {
    expect(readAt(1796567946, "2026-12-06T10:00:00Z")).toBe("2026-12-06T14:39:06.000Z");
    expect(readAt(null, "2026-12-06T10:00:00Z")).toBe("2026-12-06T10:00:00Z");
    expect(readAt(undefined, undefined)).toBe("");
  });
  it("names each machine awaited and how", () => {
    const text = askedText([reading({}), reading({ machine: "Tower", via: "agent" }), reading({ machine: "Monitor", via: "agent", old_agent: true })]);
    expect(text).toMatch(/^Relecture demandée : Jarvis vers .+ \(SSH\), Tower vers .+ \(agent\), Monitor vers .+ \(agent ancien/);
  });
  it("nothing awaited: a plain line", () => expect(askedText([])).toBe("Relecture demandée."));
  it("the row's « read » time comes from the programs' reading", () => {
    const rows = toolRows(health({ id: "j", name: "Jarvis · 10.0.0.1", reachable: true, read_at: "2026-12-06T15:00:00Z",
      tools: { available: true, read_at: 1796567946, items: [item({})] } }), NONE);
    expect(rows[0].readAt).toBe("2026-12-06T14:39:06.000Z");
  });
});

describe("ownerFix", () => {
  const base = { read: "owner", owner_uid: 1001, others_write: false, path: "/usr/local/bin/zellij" };
  it("un fichier d'un autre compte hors dossier personnel : chown root", () => {
    expect(ownerFix(base)?.cmd).toBe("chown root:root /usr/local/bin/zellij");
  });
  it("modifiable par d'autres : chmod go-w, chemin protégé", () => {
    expect(ownerFix({ ...base, others_write: true, path: "/opt/a b/x" })?.cmd).toBe("chmod go-w '/opt/a b/x'");
  });
  it("dans un dossier personnel : pas de chown, et rien quand le programme est lu", () => {
    expect(ownerFix({ ...base, path: "/home/u/.local/bin/herdr" })?.cmd).toBeNull();
    expect(ownerFix({ ...base, read: "as" })).toBeNull();
  });
});

describe("versionKey", () => {
  it("trie par les nombres, pas par le texte", () => {
    const sorted = ["1.10.0", "v1.9.2", "0.46.1", "0.9", null].map((v) => [v, versionKey(v)] as const).sort((a, b) => a[1].localeCompare(b[1])).map(([v]) => v);
    expect(sorted).toEqual([null, "0.9", "0.46.1", "v1.9.2", "1.10.0"]);
  });
});
