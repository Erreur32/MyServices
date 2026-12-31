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
  it("the search takes every word, accents and capitals aside", () => {
    expect(helpMatches("TELEPHONE perdu", "Téléphone perdu (double authentification)")).toBe(true);
    expect(helpMatches("telephone agent", "Téléphone perdu")).toBe(false);
    expect(helpMatches("", "Tout")).toBe(true);
  });
});
