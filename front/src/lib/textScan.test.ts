import { describe, expect, it } from "vitest";
import { dropMarks, dropTrailingParens, firstWord, inlineParts, leadWords, trimEndChar } from "./textScan";

describe("textScan", () => {
  it("trims a trailing character", () => {
    expect(trimEndChar("https://a.lan///", "/")).toBe("https://a.lan");
    expect(trimEndChar("///", "/")).toBe("");
    expect(trimEndChar("/var/www", "/")).toBe("/var/www");
  });
  it("splits the first word", () => {
    expect(firstWord("10.0.0.5 admin pass with spaces")).toEqual(["10.0.0.5", "admin pass with spaces"]);
    expect(firstWord("alone")).toEqual(["alone", ""]);
  });
  it("reads leading words", () => {
    expect(leadWords("oct.  17 21:02:11 host kernel: x", 4)).toEqual({ words: ["oct.", "17", "21:02:11", "host"], end: 22, rest: "kernel: x" });
    expect(leadWords("a b", 4)).toBeNull();
    expect(leadWords("a b c d", 4)).toBeNull();
  });
  it("cuts inline Markdown", () => {
    expect(inlineParts("a **b** `c` [d](https://e.f) g")).toEqual(["a ", "**b**", " ", "`c`", " ", "[d](https://e.f)", " g"]);
    expect(inlineParts("***x** [no](ftp://x) [sp](https://a b) ``")).toEqual(["*", "**x**", " [no](ftp://x) [sp](https://a b) ``"]);
  });
  it("drops trailing parentheses", () => {
    expect(dropTrailingParens("v0.9.3 (2026-10-11)")).toBe("v0.9.3");
    expect(dropTrailingParens("v1 (a) b (c)  ")).toBe("v1");
    expect(dropTrailingParens("v1 (a) b")).toBe("v1 (a) b");
  });
  it("drops marks", () => {
    expect(dropMarks("Intel(R) Core(TM) i7 (r)", ["(TM)", "(R)"])).toBe("Intel Core i7");
  });
});
