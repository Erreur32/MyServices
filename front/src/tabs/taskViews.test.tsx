import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Snapshot } from "../api";
import { TaskViews } from "./SystemSettings";

const at = (hash: string) => {
  vi.stubGlobal("location", { hash });
  return renderToStaticMarkup(<TaskViews snap={{ data: { machine_list: [] } } as unknown as Snapshot}><p>the tasks</p></TaskViews>);
};

describe("Tasks and schedules, two tabs", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("shows the tasks first, the other schedules in their own tab", () => {
    expect(at("#settings/tasks")).toContain("the tasks");
    expect(at("#settings/tasks")).not.toContain("Vérification des mises à jour");
    expect(at("#settings/tasks/other")).toContain("Vérification des mises à jour");
    expect(at("#settings/tasks/other")).not.toContain("the tasks");
  });
});
