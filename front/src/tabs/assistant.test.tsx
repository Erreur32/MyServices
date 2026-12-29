import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { Assistant } from "./Assistant";

const mem = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
  configurable: true,
});

Object.defineProperty(globalThis, "location", { value: { hostname: "serveur.lan" }, configurable: true });   // la page n'est pas ouverte par l'adresse d'une machine

const snap = {
  me: { username: "admin", role: "admin" },
  data: { machine_list: [{ ip: "10.0.0.1", name: "passerelle", ping: true, services: 0 }, { ip: "10.0.0.2", name: "srv", ping: true, local: true, services: 3, info: { apache: true } }], hosts: [{ machine: "srv", app: { label: "Plex" } }] },
} as unknown as Snapshot;

describe("Assistant de démarrage", () => {
  beforeEach(() => mem.clear());

  it("étape 1 : bienvenue, trois principes, cinq étapes en haut", () => {
    const html = renderToStaticMarkup(<Assistant snap={snap} />);
    for (const t of ["Bienvenue sur MyServices", "Il lit, il ne modifie rien", "Étape 1 sur 6", "Cette machine", "Vos applications", "Continuer"]) expect(html, t).toContain(t);
    expect(html).not.toContain("Retour");   // pas de retour depuis la première étape
    expect(html).not.toContain("Passer cette étape");   // bienvenue n'a rien à régler : seulement « Continuer »
  });

  it("étape 2 : la machine qui héberge, ses services et ses applis, sans SSH", () => {
    mem.set("myservices-assistant", JSON.stringify({ current: "machine", done: ["welcome"], skipped: [] }));
    const html = renderToStaticMarkup(<Assistant snap={snap} />);
    for (const t of ["Étape 2 sur 6", "srv", "10.0.0.2", "3 services trouvés", "Plex", "Apache", "Retour"]) expect(html, t).toContain(t);
  });

  it("étape 5 : les applications et leur connecteur, rien à passer", () => {
    for (const [step, title] of [["tools", "Vos applications"]]) {
      mem.set("myservices-assistant", JSON.stringify({ current: step, done: [], skipped: [] }));
      const html = renderToStaticMarkup(<Assistant snap={snap} />);
      expect(html, step).toContain(title);
      expect(html, step).toContain("Ajouter une machine");
      expect(html, step).toContain("Choisir un autre connecteur");
      expect(html, step).not.toContain("Passer");
      expect(html, step).not.toContain("arrive bientôt");
    }
  });

  it("après les applications, « Continuer » mène au résumé, sixième étape", () => {
    mem.set("myservices-assistant", JSON.stringify({ current: "tools", done: ["welcome"], skipped: [] }));
    const html = renderToStaticMarkup(<Assistant snap={snap} />);
    for (const t of ["Étape 5 sur 6", "Continuer", "Résumé"]) expect(html, t).toContain(t);
    expect(html).not.toContain("Terminer");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*title="Résumé"/);   // rien à résumer avant la fin
  });

  it("ne plante pas avec une progression d'un serveur plus ancien, sans le champ « accepted »", () => {
    for (const step of ["welcome", "machine", "access", "tools"]) {   // « network » lit le scan par un abonnement qui ne se rend pas hors navigateur
      mem.set("myservices-assistant", JSON.stringify({ current: step, done: [], skipped: [] }));   // ni host ni accepted
      expect(() => renderToStaticMarkup(<Assistant snap={snap} />), step).not.toThrow();
    }
  });

  it("le résumé ne s'affiche pas sous une autre étape, même quand tout est fait", () => {
    mem.set("myservices-assistant", JSON.stringify({ current: "tools", done: ["welcome", "machine", "network", "access", "tools"], skipped: [] }));
    expect(renderToStaticMarkup(<Assistant snap={snap} />)).not.toContain("Voici ce que MyServices lit");
  });

  it("sans machine identifiable, ne montre pas la première au hasard et demande laquelle", () => {
    mem.set("myservices-assistant", JSON.stringify({ current: "machine", done: [], skipped: [] }));
    const unknown = { ...snap, data: { machine_list: [{ ip: "10.0.0.1", name: "passerelle" }, { ip: "10.0.0.5", name: "autre" }], hosts: [] } } as unknown as Snapshot;
    const html = renderToStaticMarkup(<Assistant snap={unknown} />);
    expect(html).toContain("Choisissez-la");
    expect(html).not.toContain("services trouvés");
  });

  it("aucune machine détectée : un message au lieu d'une page vide", () => {
    mem.set("myservices-assistant", JSON.stringify({ current: "machine", done: [], skipped: [] }));
    const empty = { ...snap, data: { machine_list: [], hosts: [] } } as unknown as Snapshot;
    expect(renderToStaticMarkup(<Assistant snap={empty} />)).toContain("Aucune machine détectée");
  });
});
