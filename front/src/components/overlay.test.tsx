import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Overlay } from "./Overlay";

const render = (form?: boolean) => renderToStaticMarkup(<Overlay title="T" onClose={() => undefined} form={form}><p>corps</p></Overlay>);

describe("fenêtre par-dessus la page", () => {
  it("consultation : bouton Fermer et fond cliquable", () => {
    const html = render();
    expect(html).toContain("<dialog open");
    expect(html.match(/aria-label="Fermer"/g)).toHaveLength(2);   // the button and the backdrop
  });
  it("formulaire : ne se ferme que par ses propres boutons", () => {
    const html = render(true);
    expect(html).toContain("corps");
    expect(html).not.toContain("Fermer");
  });
});
