import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AddBanner, AddWindow, PickBar } from "./AgentAdd";
import type { AgentInfo } from "../types";

const nop = () => undefined;
const A = ["nas", "srv"].map((name, i) => ({ ip: `192.168.1.2${i}`, name, kind: "linux", state: "actif", url: "http://192.168.1.10:8090" }) as AgentInfo);

describe("new option of the agents", () => {
  it("is said in a banner, and nothing shows when no machine can take it", () => {
    expect(renderToStaticMarkup(<AddBanner todo={A} onAdd={nop} />)).toContain("2 machines peuvent l&#x27;ajouter.");
    expect(renderToStaticMarkup(<AddBanner todo={[]} onAdd={nop} />)).toBe("");
    expect(renderToStaticMarkup(<PickBar pick={{ todo: new Set(), on: new Set(), set: nop }} onAdd={nop} />)).toBe("");
  });

  it("counts the machines picked", () => {
    const html = renderToStaticMarkup(<PickBar pick={{ todo: new Set(["a", "b"]), on: new Set(["a"]), set: nop }} onAdd={nop} />);
    expect(html).toContain("Tout sélectionner (1 sur 2)");
    expect(html).toContain("Ajouter à 1 machine");
  });

  it("gives one command for all and follows each machine", () => {
    const html = renderToStaticMarkup(<AddWindow agents={A} waiting={new Set([A[1].ip])} nameOf={(a) => a.name} page="http://192.168.1.10:8090" reload={nop} onClose={nop} />);
    expect(html.split("MSV_ADD=smart")).toHaveLength(3);   // the command, then the same one in the SSH loop
    expect(html).toContain("✓ Fait");
    expect(html).toContain("⏳ En attente");
  });
});
