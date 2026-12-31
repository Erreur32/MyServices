import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Help, helpMatches } from "./Help";

describe("help", () => {
  it("an admin gets the steps and the ways to the settings; another account only what it can open", () => {
    const admin = renderToStaticMarkup(<Help admin />), viewer = renderToStaticMarkup(<Help admin={false} />);
    for (const t of ["Par où commencer", "Se repérer dans le menu", "Sources de données", "#settings/connectors/detected"]) expect(admin, t).toContain(t);
    expect(viewer).not.toContain('href="#settings');
    expect(viewer).not.toContain("Par où commencer");
    expect(viewer).toContain('href="#history/events"');
  });
  it("each trouble is a card of its own, in two columns, its title on one line and a pill that says it opens", () => {
    const html = renderToStaticMarkup(<Help admin />), cards = html.match(/<details.*?<\/details>/g) ?? [];
    expect(cards).toHaveLength(7);
    expect(html).toContain("lg:grid-cols-2");
    for (const c of cards) expect(c).toMatch(/<summary.*truncate[^>]*title="[^"]+".*>Ouvrir<.*>Fermer<.*<\/summary>/);
  });
  it("the search takes every word, accents and capitals aside", () => {
    expect(helpMatches("TELEPHONE perdu", "Téléphone perdu (double authentification)")).toBe(true);
    expect(helpMatches("telephone agent", "Téléphone perdu")).toBe(false);
    expect(helpMatches("", "Tout")).toBe(true);
  });
});
