import { beforeEach, describe, expect, it } from "vitest";
import { noteAddress, noteScroll, originOf, pageName, resetVisits, returnTo, swapAddress, under } from "./returnTo";

const machine = under("#machines/10.0.0.20");

describe("way back of a page opened from anywhere", () => {
  beforeEach(resetVisits);

  it("goes back to the dashboard it was opened from, at the same height, past the page's own frames", () => {
    noteAddress("");
    noteScroll(640);
    noteAddress("#machines/10.0.0.20");
    noteAddress("#machines/10.0.0.20/watch/disk");
    expect(originOf(machine)).toEqual({ hash: "", y: 640 });
    expect(returnTo(machine, "machines").label).toBe("Tableau de bord");
  });

  it("names the list when opened from it, and falls back on the list when opened by a link", () => {
    noteAddress("#machines");
    noteAddress("#machines/10.0.0.20");
    expect(returnTo(machine, "machines").label).toBe("Machines");
    resetVisits();
    noteAddress("#machines/10.0.0.20");
    expect(originOf(machine)).toBeUndefined();
    expect(returnTo(machine, "machines").label).toBe("Machines");
  });

  it("is none when the page is not the current one", () => {
    noteAddress("#machines/10.0.0.20");
    noteAddress("#backups/all");
    expect(originOf(machine)).toBeUndefined();
  });

  it("names a page by its menu entry", () => {
    expect(pageName("#backups/all")).toBe("Sauvegardes");
    expect(pageName("#history/events")).toBe("Événements");
  });

  it("keeps the way back of the page left when another machine is picked in its place", () => {
    noteAddress("#backups/all");
    noteScroll(300);
    noteAddress("#machines/10.0.0.20");
    swapAddress("#machines/10.0.0.30");
    noteAddress("#machines/10.0.0.30");
    expect(originOf(under("#machines/10.0.0.30"))).toEqual({ hash: "#backups/all", y: 300 });
    noteAddress("#machines/10.0.0.40");   // an ordinary link adds the page after it
    expect(originOf(under("#machines/10.0.0.40"))?.hash).toBe("#machines/10.0.0.30");
  });
});
