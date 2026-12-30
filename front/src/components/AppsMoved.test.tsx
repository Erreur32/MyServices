import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { npmEnv, changeCommand } from "../lib/agentAdd";
import { readByAgent } from "../lib/connectorModes";
import { MovesList, MovesNote, movesCount, movesToDo, type Moves } from "./AppsMoved";

const none: Moves = { done: [], proxmox: [], npm: [], unused: [] };
const html = (m: Partial<Moves>) => renderToStaticMarkup(<MovesList m={{ ...none, ...m }} />);

describe("applications moved to their connector", () => {
  it("shows only what there is", () => {
    expect(movesCount(none)).toBe(0);
    expect(html({}).includes("<section")).toBe(false);
    const done = html({ done: [{ name: "web 1", ip: "10.0.0.2", via: "agent" }] });
    expect(done).toContain("#settings/connectors/adguard/web%201");
    expect(done.match(/<section/g)).toHaveLength(1);
  });
  it("has nothing to do for what was taken over by itself", () => {
    expect(movesCount(movesToDo({ ...none, done: [{ name: "web", ip: "10.0.0.2", via: "ssh" }] }))).toBe(0);
    expect(movesCount(movesToDo({ ...none, proxmox: [{ name: "pve", ip: "10.0.0.3", via: "ssh" }] }))).toBe(1);
  });
  it("is one folded line on the page of the agents, absent when nothing moved", () => {
    expect(renderToStaticMarkup(<MovesNote m={none} />)).toBe("");
    const note = renderToStaticMarkup(<MovesNote m={{ ...none, done: [{ name: "web", ip: "10.0.0.2", via: "ssh" }] }} />);
    expect(note).toContain("rien à faire");
    expect(note).toContain("role=\"note\"");
    expect(note).toContain("C&#x27;est noté");
  });
  it("sends a NPM read by an agent to its connector, as something to do", () => {
    const m = { ...none, npm: [{ name: "web", ip: "10.0.0.2", connector: "npm 1" }] };
    expect(movesCount(movesToDo(m))).toBe(1);
    expect(html(m)).toContain("#settings/connectors/npm/npm%201");
  });
  it("gives each machine the command that takes back only what it no longer needs", () => {
    const out = html({ unused: [{ name: "pve", ip: "10.0.0.3", url: "http://10.0.0.1:8090", drop: ["dns", "pve"] }] });
    expect(out).toContain("Voir la commande");
    expect(out).toContain("DNS local, Proxmox VE");
    expect(html({ unused: [{ name: "web", ip: "10.0.0.2", url: "http://10.0.0.1:8090", drop: ["npm"], npm_by: "sites" }] })).toContain("connecteur « sites » vérifié");
    expect(changeCommand("http://10.0.0.1:8090", "MSV_DROP=dns,pve")).toContain("MSV_URL=http://10.0.0.1:8090 MSV_DROP=dns,pve bash");
  });
});

describe("one reading added to an agent in place", () => {
  it("sets NPM with its address and its updates", () => {
    expect(npmEnv("", true)).toBe("MSV_ADD=npm MSV_NPM_AUTO=1");
    expect(npmEnv(" http://10.0.0.2:81 ", false)).toBe("MSV_ADD=npm MSV_NPM_URL=http://10.0.0.2:81 MSV_NPM_AUTO=0");
    expect(changeCommand("http://10.0.0.1:8090", npmEnv("", true))).toBe("curl -fsSL http://10.0.0.1:8090/agent/install.sh | sudo env MSV_URL=http://10.0.0.1:8090 MSV_ADD=npm MSV_NPM_AUTO=1 bash");
  });
  it("knows which machine's agent reads a connector", () => {
    expect(readByAgent("npm", "agent", { agent: "10.0.0.2" })).toBe("10.0.0.2");
    expect(readByAgent("npm", "direct", { agent: "10.0.0.2" })).toBe("");
    expect(readByAgent("dns-agent", "", { ip: "10.0.0.2" })).toBe("10.0.0.2");
  });
});
