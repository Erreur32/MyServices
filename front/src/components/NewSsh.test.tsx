import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Advice } from "../types";
import { SshLastResort, withSsh } from "./NewSsh";

const adv = (o: Partial<Advice>): Advice => ({ kind: "linux", method: "agent", why: "agent_linux", current: [], alternatives: [], agent_possible: true, agent_kind: "linux", agent_state: null, ...o });
const html = (o?: Partial<Advice>) => renderToStaticMarkup(<SshLastResort ip="10.0.0.5" advice={o && adv(o)} />);

describe("a new SSH connection", () => {
  it("offers the agent first where one can be installed, and nothing where SSH is the way", () => {
    expect(html({})).toContain("Installer l&#x27;agent");
    expect(html({ current: ["agent"] })).toContain("lit déjà cette machine");
    expect(html({ current: ["agent"] })).not.toContain("Installer");
    expect(html({ agent_possible: false })).toBe("");
    expect(html()).toBe("");
  });
  it("Windows keeps its access for its health, the others for everything", () => {
    expect(withSsh({ name: "pc", os: "windows" }, "m-1")).toEqual({ name: "pc", os: "windows", health: "m-1" });
    expect(withSsh({ name: "srv", health: "old" }, "m-1")).toEqual({ name: "srv", ssh: "m-1", health: undefined });
  });
});
