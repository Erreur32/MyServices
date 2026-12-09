import { describe, expect, it } from "vitest";
import { eventHref } from "./eventLinks";
import type { Health, Host, StoredEvent } from "../types";

const ev = (kind: string, key: string): StoredEvent => ({ ts: 1, source: "watcher", kind, key });
const hosts = [{ id: 344, type: "proxy" }, { id: "10.0.0.5:8080", type: "local" }, { id: "npm_x/8", type: "proxy" }] as unknown as Host[];
const health = { timestamp: "", hosts: [{ id: "tower", name: "Tower · 10.0.0.9" }] } as unknown as Health;
const href = (kind: string, key: string) => eventHref(ev(kind, key), hosts, health);

describe("event links", () => {
  it("leads a machine's events to its page, on the tab that explains them", () => {
    expect(href("hors_ligne", "machine:10.0.0.2")).toBe("#machines/10.0.0.2");
    expect(href("ssh_down", "machine:10.0.0.2")).toBe("#machines/10.0.0.2/acces");
    expect(href("agent_revenu", "agent_silencieux:10.0.0.2")).toBe("#machines/10.0.0.2/agent");
    expect(href("health_warn", "health:tower")).toBe("#machines/10.0.0.9");
    expect(href("maj_machine", "maj_machine:tower")).toBe("#machines/10.0.0.9/systeme");
    expect(href("maj_logiciel", "maj_logiciel:tower:/usr/local/bin/croc:11.7.2")).toBe("#machines/10.0.0.9/systeme");
    expect(href("health_down", "health:unknown")).toBeNull();
  });

  it("leads a service's events to its page, and the rest to their page", () => {
    expect(href("panne", "proxy:344")).toBe("#services/all/proxy344");
    expect(href("ui_hors", "local:10.0.0.5:8080")).toBe(`#services/all/${encodeURIComponent("local10.0.0.5:8080")}`);
    expect(href("dns", "proxy:npm_x/8")).toBe(`#services/all/${encodeURIComponent("proxynpm_x/8")}`);
    expect(href("disparu", "proxy:344")).toBeNull();   // gone: no page left
    expect(href("panne", "proxy:999")).toBeNull();
    expect(href("connecteur", "connecteur:glances/glances")).toBe("#settings/connectors");
    expect(href("vm_arret", "vm:proxmox/108")).toBe("#virtualization");
    expect(href("menace", "menace:logviewr:ip:1.2.3.4")).toBe("#security/fail2ban");
  });
});
