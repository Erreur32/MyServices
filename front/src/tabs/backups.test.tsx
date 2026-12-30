import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../api";
import { HeadTags } from "../components/HeadTags";
import { Backups, backupsToLook } from "./Backups";

// Rendu de l'onglet sur un backups.json du format de backups.py (sans navigateur)
const snap = {
  me: { username: "a", role: "admin" },
  data: { page: { map: true }, machine_list: [{ ip: "10.0.0.2", name: "srv", ping: true, off: false, services: 0, npm: 0, down: 0 }] },
  backups: {
    generated: "2026-10-10T07:05:00+02:00",
    summary: { ok: 1, warn: 0, crit: 1, sets: 2, hosts: 2, volume: 5e9, no_offsite: 1, local_dirs: 1, local_unlisted: 1 },
    issues: [{ level: "crit", set: "srv: ha", set_id: "b", text: "aucune copie hors machine à jour" }, { level: "warn", set: "NAS", host_id: "nas", text: "disque plein à 91 %" }],
    sets: [{ id: "a", label: "srv: base", origin: "srv", origin_label: "srv", schedule: "03:00", level: "ok", archived: false, offsite: 1,
             locations: [{ host: "srv", label: "srv", level: "ok", role: "source", path: "/backup", newest: { name: "base.tar.gz", mtime: 1791600000 } }] },
           { id: "b", label: "srv: ha", origin: "srv", origin_label: "srv", schedule: "04:00", level: "crit", archived: false, offsite: 0, why: ["aucune copie hors machine à jour"], locations: [] },
           { id: "c", label: "srv: old", origin: "srv", origin_label: "srv", schedule: "", level: "archive", archived: true, offsite: 0, locations: [] }],
    hosts: [
      { id: "srv", label: "srv", ip: "10.0.0.2", kind: "serveur", reachable: true, level: "crit",
        disks: [{ mount: "/", pct: 91, avail: 1e9, size: 1e10, level: "crit" }], sets: ["a", "b"],
        last_local: { age: 0.4, mtime: 1791600000, set: "srv: base", level: "ok" },
        copies: [{ host: "nas", label: "NAS", vias: ["rsync"], sets: 1, level: "ok", age: 1.2, encrypted: true }],
        crons: [], local: [{ path: "/backup/x", size: 2e6, covered: [], age: 3 }] },
      { id: "nas", label: "NAS", ip: "10.0.0.5", kind: "stockage", reachable: false, level: "ok", storage: true,
        disks: [], sets: [], last_local: null, copies: [], crons: [], local: [] },
    ],
  },
} as unknown as Snapshot;

const show = (route: string, initial?: Record<string, string[]>) => renderToStaticMarkup(<Backups snap={snap} route={route} initial={initial} />);
const ALERTS_ON = /title="État : Alertes\./;   // named in the header of the list

describe("Backups", () => {
  it("Diagnostic: what to look at, the figures, then every machine in one table to sort, the worst first", () => {
    for (const route of ["#backups", "#backups/overview", "#backups/machines"]) {   // machines: its former address
      const html = show(route), at = ['aria-label="À regarder"', "Dernière archive", "Par machine</h3>", 'aria-label="Rechercher"'].map((t) => html.indexOf(t));
      expect(at.every((i) => i >= 0), route).toBe(true);
      expect(at).toEqual([...at].sort((a, b) => a - b));
    }
    const html = show("#backups/overview");
    for (const t of ["Absente ou en erreur", "base.tar.gz", "aria-sort", "aucune copie hors machine à jour", 'href="#machines/10.0.0.2"', "2 jeux"]) expect(html, t).toContain(t);
    const table = html.slice(html.indexOf("Par machine</h3>"));
    expect(table.indexOf("10.0.0.5")).toBeLessThan(table.indexOf("10.0.0.2"));   // unreachable before critical
  });
  it("one line per kind of trouble: only the sets have a way to them, nothing when all is well", () => {
    const open = () => undefined, b = snap.backups!;
    expect(backupsToLook(b, open).map((i) => [i.key, i.sev, !!i.open])).toEqual([["bad", "bad", true], ["host", "warn", false]]);
    expect(backupsToLook({ ...b, issues: [] }, open)).toEqual([]);
  });
  it("opened from the menu's dot, or by the old #backups/watch address: the sets on « Alerts »", () => {
    for (const html of [show("#backups", { alerts: ["on"] }), show("#backups/watch")]) {
      expect(html).toMatch(ALERTS_ON);
      expect(html).toContain(">ha<");   // the set in alert, its label without the machine prefix
      expect(html).not.toContain(">base<");
      expect(html).not.toContain(">old<");   // an archived set is no alert
    }
  });
  it("Sets: the ones in use, the archived ones behind the filter named in the header, no figures", () => {
    const html = show("#backups/all");
    for (const t of ["Jeux<", ">base<", ">ha<", "État : En service.", "Chercher les copies"]) expect(html, t).toContain(t);
    expect(html).not.toMatch(ALERTS_ON);
    expect(html).not.toContain(">old<");
    expect(html).not.toContain("Dernière archive</div>");
  });
  it("nothing read yet: the head says no date", () => {
    expect(renderToStaticMarkup(<HeadTags counts={["0"]} />)).not.toContain("relevé du");
  });
});
