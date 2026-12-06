import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BackupsSettings, FollowEditor, SetEditor, sourceOf, type SetRow } from "./BackupsSettings";

const base: SetRow = { id: "a", label: "x", origin: "srv", path: null, veeam_job: null, pbs_group: null, max_age_days: 2, ha: false, editable: false, expect_offsite: false };

describe("Sauvegardes", () => {
  it("names the source of a set from its first location", () => {
    expect(sourceOf({ ...base, path: "/home/backup" })).toBe("folders");
    expect(sourceOf({ ...base, path: "/x", remote: true })).toBe("remote");
    expect(sourceOf({ ...base, veeam_job: "Docs" })).toBe("veeam");
    expect(sourceOf({ ...base, pbs_group: "vm/100" })).toBe("pbs");
    expect(sourceOf({ ...base, synology_task: "1" })).toBe("synology");
    expect(sourceOf({ ...base, path: "/dump", vzdump: "100" })).toBe("vzdump");
    expect(sourceOf({ ...base, ha: true })).toBe("ha");
  });
  it("says it is loading before the settings arrive", () => {
    (globalThis as { location?: unknown }).location = { hash: "#settings/backups" };
    expect(renderToStaticMarkup(<BackupsSettings />)).toContain("Chargement");
  });
  it("edits a set in a window, loading first", () => {
    const html = renderToStaticMarkup(<SetEditor id="a" machines={[]} issues={[]} />);
    expect(html).toContain("Régler le jeu");
    expect(html).toContain("Chargement");
  });
  it("follows a found folder from a window: its name, its age, or as an archive", () => {
    const html = renderToStaticMarkup(<FollowEditor ip="10.0.0.2" path="/srv/b" label="Srv : /srv/b" age={2} />);
    for (const t of ["Suivre ce dossier", "/srv/b", "Srv : /srv/b", "En retard après", "Suivre comme archive"]) expect(html).toContain(t);
  });
});
