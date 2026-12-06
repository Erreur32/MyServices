import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addressChanged, agentPointed, askClose, closeEditor, edited, editorOf, markDirty, onEdited, openEditor, subscribeEditor } from "./editors";

describe("editing windows", () => {
  beforeEach(() => { vi.stubGlobal("location", { hash: "#backups/all", replace: vi.fn() }); });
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

  it("opened on the former address of its page, closing leads back to the page", () => {
    location.hash = "#machines/10.0.0.2/settings";
    openEditor({ kind: "machine", ip: "10.0.0.2" }, "#machines/10.0.0.2");
    closeEditor();
    expect(location.replace).toHaveBeenCalledWith("#machines/10.0.0.2");
  });

  it("« Back » closes it without moving the address again", () => {
    location.hash = "#machines/10.0.0.2/settings";
    openEditor({ kind: "machine", ip: "10.0.0.2" }, "#machines/10.0.0.2");
    location.hash = "#machines";
    addressChanged("#machines");
    expect(editorOf()).toBeNull();
    expect(location.replace).not.toHaveBeenCalled();
  });

  it("asks before closing on something typed and not saved", () => {
    const ask = vi.fn(() => false);
    vi.stubGlobal("confirm", ask);
    openEditor({ kind: "machine", ip: "10.0.0.2", tab: "agent" });
    expect(agentPointed()).toBe(true);
    markDirty(true);
    askClose();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(editorOf()).not.toBeNull();
    markDirty(false);
    askClose();
    expect(editorOf()).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
