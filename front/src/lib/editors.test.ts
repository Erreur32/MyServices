import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addressChanged, closeEditor, edited, editorOf, onEdited, openEditor, subscribeEditor } from "./editors";

describe("editing windows", () => {
  beforeEach(() => { vi.stubGlobal("location", { hash: "#backups/all" }); });
  afterEach(() => { closeEditor(); vi.unstubAllGlobals(); });

  it("opens over the page it was opened on, and tells who listens", () => {
    const seen = vi.fn(), stop = subscribeEditor(seen);
    openEditor({ kind: "set", id: "jarvis-backups" });
    expect(editorOf()).toEqual({ kind: "set", id: "jarvis-backups", at: "#backups/all" });
    expect(seen).toHaveBeenCalledTimes(1);
    stop();
  });

  it("closes when the address changes (a link, « Back »), not for its own page", () => {
    openEditor({ kind: "set", id: "x" });
    addressChanged("#backups/all");
    expect(editorOf()).not.toBeNull();
    addressChanged("#machines");
    expect(editorOf()).toBeNull();
  });

  it("a former address replaced before opening keeps the window", () => {
    location.hash = "#backups/all";   // #settings/backups/<id> replaced by Sets, then the window opened
    openEditor({ kind: "follow", ip: "10.0.0.2", path: "/srv/b", label: "S : /srv/b", age: 2 });
    addressChanged("#backups/all");   // the hashchange of that replace comes after
    expect(editorOf()?.kind).toBe("follow");
  });

  it("a change reloads the pages that listen, until they leave", () => {
    const reload = vi.fn(), stop = onEdited(reload);
    edited();
    stop();
    edited();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
