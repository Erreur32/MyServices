import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { Ai } from "./Ai";

// « IA et agents » rendered without a browser, from connector rows in the shape of data.json
const conn = (c: object) => ({ name: "x", label: "X", ok: true, stale: false, message: "OK", problems: [], ...c });
const ollama = conn({ connector: "ollama", name: "o", label: "Ollama", url: "http://10.0.0.10:11434", version: "0.12.6",
  ai: { role: "engine", engine: "Ollama", models: [{ name: "qwen3:8b", loaded: true, vram: 6e9 }, { name: "gemma3:12b" }] } });
const hermes = conn({ connector: "hermes", name: "h", label: "Hermes", url: "http://10.0.0.9:19119", problems: ["plateforme « telegram » : bad token"],
  ai: { role: "agent", engine: "Hermes Agent", sessions: 3, platforms: [{ name: "telegram", state: "error", error: "bad token" }, { name: "discord", state: "connected" }], uses: [{ model: "qwen3:8b" }] } });
const gpu = conn({ connector: "gpuviewr", name: "g", label: "GpuViewR", url: "http://10.0.0.10:7510",
  machines: [{ name: "Box", online: true, ips: ["10.0.0.10"], gpus: [{ name: "RTX", index: 0, mem_used: 9500, mem_total: 10000 }], models: [], processes: [] }] });
const mcpo = { id: 1, type: "local", enabled: true, domains: [], backend: { up: true, ms: 1 }, ip: "10.0.0.9", port: 8055, category: "IA", name: "mcpo", app: { key: "mcpo", label: "mcpo", confidence: "sure", connector: null } };

const snapOf = (status: object[], hosts: object[] = []) => ({ me: { role: "admin" }, data: { generated: "2026-12-30T10:00:00", hosts, services_status: status, machine_list: [{ ip: "10.0.0.10", name: "Engines" }, { ip: "10.0.0.9", name: "Helpers" }] } }) as unknown as Snapshot;
const show = (route: string, snap = snapOf([ollama, hermes, gpu], [mcpo])) => renderToStaticMarkup(<Ai snap={snap} route={route} />);

describe("AI and agents page", () => {
  it("Diagnostic: what to look at first, then the figures, then one line per service", () => {
    const html = show("#ai/overview");
    for (const t of ["bad token", 'href="#ai/agents"', 'href="#ai/gpu"', "Charge GPU", "Services IA", "en mémoire : qwen3:8b", "1/2 plateformes connectées", "mcpo"]) expect(html, t).toContain(t);
    for (const t of ['aria-label="Rechercher"', "Filtres"]) expect(html.indexOf(t), t).toBeGreaterThan(html.indexOf("Services IA"));
    expect(html.indexOf("À regarder")).toBeLessThan(html.indexOf("Charge GPU"));
    expect(html.indexOf("Charge GPU")).toBeLessThan(html.indexOf("Services IA"));
  });
  it("nothing to look at: no frame for it", () => expect(show("#ai/overview", snapOf([ollama]))).not.toContain("À regarder"));
  it("Models: searched, sortable", () => {
    const html = show("#ai/models");
    for (const t of ['aria-label="Rechercher"', "qwen3:8b", "gemma3:12b", "aria-sort"]) expect(html, t).toContain(t);
  });
  it("Models: filters even with one engine on one machine and nothing loaded", () => {
    const models = [{ name: "a", size: 2e9, family: "llama" }, { name: "b", size: 30e9, family: "qwen3" }];
    expect(show("#ai/models", snapOf([{ ...ollama, ai: { role: "engine", engine: "Ollama", models } }]))).toContain("Filtres");
  });
  it("Agents: platforms with their error, MCP servers, links, no link of the page to itself", () => {
    const html = show("#ai/agents");
    for (const t of ["discord", "bad token", "mcpo", "8055", "MCP de MyServices", "Qui parle à qui", "déduit"]) expect(html, t).toContain(t);
    expect(html).not.toContain('href="#ai/agents"');
  });
  it("GPU: the panels of GpuViewR, else the memory the engines give", () => {
    expect(show("#ai/gpu")).toContain("RTX");
    const html = show("#ai/gpu", snapOf([ollama]));
    for (const t of ["GpuViewR n&#x27;est pas relié", "qwen3:8b"]) expect(html, t).toContain(t);
    expect(html).not.toContain("gemma3:12b");
  });
  it("no AI service: said", () => expect(show("#ai/overview", snapOf([]))).toContain("Aucun service IA"));
});
