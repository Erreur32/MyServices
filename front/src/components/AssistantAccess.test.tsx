import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { describeAdvice } from "../lib/access";
import type { Advice, Machine } from "../types";
import { AssistantAccess } from "./AssistantAccess";

const adv = (o: Partial<Advice>): Advice => ({ kind: "linux", method: "agent", why: "agent_linux", current: [], alternatives: [], agent_possible: true, agent_kind: "linux", agent_state: null, ...o });
const row = (name: string, a: Partial<Advice>, kept = false) => ({ m: { ip: `ip-${name}`, name, ping: true } as Machine, v: describeAdvice("", adv(a), kept) });
const html = (rows: ReturnType<typeof row>[], first = "", asleep = 0) =>
  renderToStaticMarkup(<AssistantAccess rows={rows} asleep={asleep} first={first} onSetup={() => undefined} onAccept={() => undefined} />);

describe("step 4: how each machine is read", () => {
  const rows = [row("new", {}), row("tool", { current: ["connector"] }), row("srv", { current: ["ssh"] })];
  it("opens the first machine left, or the one asked for", () => {
    expect(html(rows).match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(html(rows)).not.toContain("C&#x27;est suffisant ainsi");   // never read: it cannot be kept as it is
    expect(html(rows, "ip-tool")).toContain("C&#x27;est suffisant ainsi");
  });
  it("says how the others are read, and what is off", () => {
    const out = html(rows, "", 2);
    expect(out).toContain("Lue par SSH");
    expect(out).toContain("Éteintes ou hors ligne : 2");
  });
  it("nothing left: says so; a machine kept as it is can be looked at again", () => {
    const out = html([row("tool", { current: ["connector"] }, true)]);
    expect(out).toContain("Rien à régler");
    expect(out).toContain("Revoir");
  });
});
