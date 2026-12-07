import { describe, expect, it } from "vitest";
import { kernelPattern } from "./kernelKnown";

describe("kernelPattern", () => {
  it("leaves out the time, the host and the numbers, as the server does (tests/test_kernel_known.py)", () => {
    const line = "déc. 07 16:05:28 echosystem kernel: ACPI Error: AE_NOT_FOUND, while evaluating GPE method [_L24] (20240827/evgpe-511)";
    expect(kernelPattern(line)).toBe("ACPI Error: AE_NOT_FOUND, while evaluating GPE method [_L#] (#/evgpe-#)");
  });
  it("keeps a pattern as it is", () => {
    const p = "ACPI Error: AE_NOT_FOUND, while evaluating GPE method [_L#] (#/evgpe-#)";
    expect(kernelPattern(p)).toBe(p);
  });
});
