import { afterEach, describe, expect, it, vi } from "vitest";
import { dismiss, subscribe, toast, TOAST_MS, type Toast } from "./toast";

function current(): Toast[] {
  let got: Toast[] = [];
  subscribe((t) => { got = t; })();
  return got;
}

describe("toast", () => {
  afterEach(() => { current().forEach((t) => dismiss(t.id)); vi.useRealTimers(); });

  it("shows a text, then lets it go after a few seconds", () => {
    vi.useFakeTimers();
    toast("recherche lancée");
    expect(current().map((t) => t.text)).toEqual(["recherche lancée"]);
    vi.advanceTimersByTime(TOAST_MS);
    expect(current()).toEqual([]);
  });

  it("does not double the same text, ignores an empty one, keeps the three newest", () => {
    toast("a"); toast("a"); toast("");
    expect(current().map((t) => t.text)).toEqual(["a"]);
    toast("b"); toast("c"); toast("d");
    expect(current().map((t) => t.text)).toEqual(["b", "c", "d"]);
  });

  it("closes one on demand and tells every listener", () => {
    const seen: number[] = [];
    const stop = subscribe((t) => seen.push(t.length));
    toast("x");
    dismiss(current()[0].id);
    stop();
    expect(seen).toEqual([0, 1, 0]);
  });
});
