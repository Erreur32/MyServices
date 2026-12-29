import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentInstall } from "../components/AgentInstall";
import { AgentWindow } from "./Agents";
import { NewAgentWindow } from "./NewAgent";

describe("clé d'un agent", () => {
  it("s'ouvre dans une fenêtre qui demande confirmation avant de remplacer le jeton", () => {
    const html = renderToStaticMarkup(<AgentWindow name="srv" target={{ ip: "10.0.0.2", name: "srv", kind: "linux", renew: true }} onChanged={() => undefined} onClose={() => undefined} />);
    for (const x of ["aria-modal=\"true\"", "Agent de srv", "cessera de marcher", "Confirmer", "Annuler"]) expect(html, x).toContain(x);
  });
});

describe("nouvel agent", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("rien n'est créé avant « Créer l'agent », et on peut annuler", () => {
    vi.stubGlobal("location", { origin: "http://10.0.0.5:8090", hash: "" });
    const html = renderToStaticMarkup(<AgentInstall target={{ ip: "10.0.0.2", name: "srv", kind: "linux" }} onClose={() => undefined} />);
    for (const x of ["Installer l&#x27;agent sur", "Créer l&#x27;agent", "Annuler", "Windows", "Linux", "Détecter tout seul", "Mises à jour automatiques"]) expect(html, x).toContain(x);
    expect(html).not.toContain("À copier maintenant");
  });
  it("s'ouvre dans une fenêtre, avec son bouton Fermer tant que rien n'est créé", () => {
    const html = renderToStaticMarkup(<NewAgentWindow machines={{}} onChanged={() => undefined} />);
    expect(html).toContain("aria-modal=\"true\"");
    expect(html).toContain("Nouvel agent");
    expect(html).toContain("Fermer");
  });
});
