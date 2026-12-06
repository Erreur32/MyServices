import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Snapshot } from "../api";
import { closeEditor, openEditor } from "../lib/editors";
import { Editors } from "./Editors";

// The editing window rendered without a browser: the one asked, for an administrator only
const snap = (role: string) => ({ me: { role }, data: { machine_list: [{ ip: "192.0.2.5", name: "srv" }], hosts: [], generated: 1 }, backups: null }) as unknown as Snapshot;

describe("Editors", () => {
  afterEach(() => { closeEditor(); vi.unstubAllGlobals(); });
  const open = (e: Parameters<typeof openEditor>[0]) => { vi.stubGlobal("location", { hash: "#machines" }); openEditor(e); };

  it("shows nothing while no window is open", () => {
    expect(renderToStaticMarkup(<Editors snap={snap("admin")} />)).toBe("");
  });

  it("opens the window asked: a connector, a machine, a new SSH connection", () => {
    open({ kind: "connector", type: "npm", name: "proxy" });
    expect(renderToStaticMarkup(<Editors snap={snap("admin")} />)).toContain("Chargement");
    open({ kind: "machine", ip: "192.0.2.5", tab: "access" });
    const machine = renderToStaticMarkup(<Editors snap={snap("admin")} />);
    expect(machine).toContain("srv");
    expect(machine).toContain("Page de la machine");
    open({ kind: "ssh-new" });
    expect(renderToStaticMarkup(<Editors snap={snap("admin")} />)).toContain("Nouvelle connexion SSH");
  });

  it("a reader gets no window", () => {
    open({ kind: "set", id: "a" });
    expect(renderToStaticMarkup(<Editors snap={snap("viewer")} />)).toBe("");
  });
});
