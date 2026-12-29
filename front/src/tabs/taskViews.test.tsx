import { describe, expect, it } from "vitest";
import { NETSCAN_SETTING } from "../lib/scan";
import { navTrail } from "../lib/tabs";
import { taskView } from "./SystemSettings";

describe("Tasks and schedules, two tabs", () => {
  it("the tasks first, the other schedules in their own tab", () => {
    expect(taskView("#settings/tasks")).toBe("main");
    expect(taskView("#settings/tasks/other")).toBe("other");
  });
  it("the link of the network search opens the tasks, under the same entry of the menu", () => {
    expect(taskView(NETSCAN_SETTING)).toBe("main");
    expect(navTrail(NETSCAN_SETTING).item?.id).toBe("tasks");
  });
});
