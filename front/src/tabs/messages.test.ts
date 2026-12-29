import { describe, expect, it } from "vitest";
import { kindTags } from "../lib/alertKinds";
import type { AlertsState, NotificationsState } from "../types";
import { ruleModels } from "./Messages";
import { partOf } from "./NotificationsHub";

const kinds = [{ id: "panne", label: "Panne", group: "services" }, { id: "unhealthy", label: "Malade", group: "services" }, { id: "dns", label: "DNS", group: "securite" }, { id: "menace", label: "Menace", group: "securite" }];
const groups = { services: "Services", securite: "Sécurité" };

describe("Notifications, three pages", () => {
  it("the former pages open Messages", () => {
    expect(["rules", "notifications", "examples", "messages"].map(partOf)).toEqual(Array(4).fill("messages"));
    expect([partOf(), partOf("channels"), partOf("sent")]).toEqual(["channels", "channels", "sent"]);
  });
  it("names a whole group in one tag, else each kind, none left out", () => {
    expect(kindTags(["panne", "unhealthy", "dns"], { kinds, groups })).toEqual(["Services : tout", "DNS"]);
    expect(kindTags([], { kinds, groups })).toEqual(["Tous les événements"]);
    expect(kindTags(kinds.map((k) => k.id), { kinds, groups })).toEqual(["Tous les événements"]);
  });
  it("offers the presets and the examples that follow everything, not what is already there", () => {
    const st = { kinds, groups, rules: [{ name: "Déjà là" }], presets: [{ name: "Déjà là", kinds: ["dns"], resolved: true, cooldown_min: 0 }, { name: "Pannes", kinds: ["panne"], resolved: true, cooldown_min: 60 }] } as unknown as AlertsState;
    const more = { machines: [{ ip: "10.0.0.2", name: "nas" }], examples: [
      { name: "Une machine", kind: "events", config: { kinds: [], machine: "@first" } }, { name: "Pannes en direct", kind: "events", config: { kinds: ["panne"] } }, { name: "Matin", kind: "report", config: {} },
    ] } as unknown as NotificationsState;
    const got = ruleModels(st, more);
    expect(got.map((m) => m.name)).toEqual(["Pannes", "Une machine"]);
    expect(got[1]).toMatchObject({ machine: "nas", kinds: kinds.map((k) => k.id) });   // a rule needs its kinds named
  });
});
