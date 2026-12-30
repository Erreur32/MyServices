import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AssistantStep } from "../lib/assistant";
import type { AssistantRecap } from "../lib/assistantRecap";
import type { Proposal } from "../types";
import { RecapView } from "./AssistantRecap";

const r: AssistantRecap = { active: 10, off: 0, ways: [{ way: "ssh", n: 6 }, { way: "connector", n: 4 }], todo: [] };
const html = (o: Partial<AssistantRecap>, found = 0, skipped: AssistantStep[] = []) =>
  renderToStaticMarkup(<RecapView r={{ ...r, ...o }} tools={{ linked: 12, types: [], found: Array.from({ length: found }, () => ({}) as Proposal) }} skipped={skipped} onMachine={() => undefined} onStep={() => undefined} />);

describe("last frame of the assistant", () => {
  it("nothing left: says so, with no empty count", () => {
    const out = html({});
    expect(out).toContain("Tout est en place");
    expect(out).toContain("6 par SSH · 4 par un connecteur");
    expect(out).not.toContain("Pour aller plus loin");
  });
  it("names what is left and opens it", () => {
    const todo = Array.from({ length: 7 }, (_, i) => ({ ip: `10.0.0.${i}`, name: `m${i}`, status: "optimize" as const, title: "Agent Linux" }));
    const out = html({ todo, off: 2 }, 1, ["network"]);
    for (const t of ["m4", "2 autres machines", "à optimiser : Agent Linux", "1 application reconnue", "#settings/connectors/detected", "étape passée", "2 éteintes"]) expect(out, t).toContain(t);
    expect(out).not.toContain("m5");
  });
});
