import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentWindow } from "./Agents";
import { NewAgentWindow } from "./NewAgent";

describe("clé d'un agent", () => {
  it("s'ouvre dans une fenêtre qui demande confirmation avant de remplacer le jeton", () => {
    const html = renderToStaticMarkup(<AgentWindow name="srv" target={{ ip: "10.0.0.2", name: "srv", kind: "linux", auto: true, renew: true }} onChanged={() => undefined} onClose={() => undefined} />);
    for (const x of ["aria-modal=\"true\"", "Agent de srv", "cessera de marcher", "Confirmer", "Annuler"]) expect(html, x).toContain(x);
  });
});

describe("nouvel agent", () => {
  it("s'ouvre dans une fenêtre, avec son bouton Fermer tant que rien n'est créé", () => {
    const html = renderToStaticMarkup(<NewAgentWindow machines={{}} onChanged={() => undefined} />);
    expect(html).toContain("aria-modal=\"true\"");
    expect(html).toContain("Nouvel agent");
    expect(html).toContain("Fermer");
  });
});
