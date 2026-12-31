import { describe, expect, it } from "vitest";
import { cleanHex, contrast, isHex, primaryVars } from "./primaryColor";

const rgb = (v: string) => v.split(" ").map(Number) as [number, number, number];

describe("main colour of a theme", () => {
  it.each(["#000000", "#ffffff", "#ffff00", "#0000ff", "#ec4899", "#94a3b8"])("%s stays readable: as a link on a card, under the white text of a button", (hex) => {
    expect(contrast(rgb(primaryVars(hex, false)["--link"]), [59, 66, 82])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(rgb(primaryVars(hex, true)["--link"]), [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
    for (const light of [true, false]) expect(contrast(rgb(primaryVars(hex, light)["--accent"]), [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
  });
  it("takes a full hexadecimal colour only", () => {
    expect([isHex("#3b82f6"), isHex("#fff"), isHex("red"), isHex(null)]).toEqual([true, false, false, false]);
  });
  it("writes a colour again from its number, zeros kept", () => {
    expect(cleanHex("#00AbCd")).toBe("#00abcd");
    expect(cleanHex("#000000")).toBe("#000000");
  });
});
