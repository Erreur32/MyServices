import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { delayText } from "../tabs/Alerts";
import { Fact, TileCard } from "./TileCard";

const card = (over: Partial<Parameters<typeof TileCard>[0]> = {}) =>
  renderToStaticMarkup(<TileCard icon={null} name="Pannes" kind="règle" facts={<Fact label="Canaux">Discord</Fact>} actions={<button type="button">Modifier</button>} {...over} />);

describe("the compact cards of Notifications", () => {
  it("a switch and a bin only where they do something (an example has neither)", () => {
    expect(card()).not.toContain('role="switch"');
    expect(card()).not.toContain("Supprimer Pannes");
    const full = card({ on: false, toggle: { label: "Activer", run: () => undefined }, remove: { ask: "Supprimer ?", run: () => undefined } });
    expect(full).toContain('aria-checked="false"');
    expect(full).toContain("Supprimer Pannes");
    expect(full).not.toContain("Supprimer ?");   // asked only after a click on the bin
  });
  it("the delay between two messages, in words", () => {
    expect([0, 15, 60, 1440].map(delayText)).toEqual(["", "15 min", "1 h", "24 h"]);
  });
});
