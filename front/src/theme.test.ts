import { afterEach, describe, expect, it, vi } from "vitest";
import { applyTheme, savedTheme, setPrimary, THEMES } from "./theme";

const store = (v: Record<string, string>) => vi.stubGlobal("localStorage", { getItem: (k: string) => v[k] ?? null });

describe("theme", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("an unknown saved value falls back to the original dark theme", () => {
    store({ "myservices-theme": "github-dark" });
    expect(savedTheme()).toBe("github-dark");
    store({ "myservices-theme": "solarized" });
    expect(savedTheme()).toBe("dark");
  });

  it("one class per extra dark theme, « light » only for the light one", () => {
    const classes = new Set<string>(), vars = new Map<string, string>();
    vi.stubGlobal("document", { documentElement: { classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) }, style: { setProperty: (k: string, v: string) => vars.set(k, v), removeProperty: (k: string) => vars.delete(k) } } });
    applyTheme("night-owl");
    expect([...classes]).toEqual(["theme-night-owl"]);
    applyTheme("light");
    expect([...classes]).toEqual(["light"]);
    applyTheme("dark");
    expect([...classes]).toEqual([]);
    applyTheme("dracula");
    expect([...classes]).toEqual(["theme-dracula"]);
    setPrimary("dracula", "#ec4899");   // the colour chosen for a theme stays with it
    expect([...vars.keys()]).toEqual(["--link", "--accent", "--zone"]);
    applyTheme("nord");
    expect(vars.size).toBe(0);
    applyTheme("dracula");
    expect(vars.size).toBe(3);
    setPrimary("dracula", null);
    expect(vars.size).toBe(0);
    expect(THEMES).toEqual(expect.arrayContaining(["one-dark", "nord", "dracula"]));
  });
});
