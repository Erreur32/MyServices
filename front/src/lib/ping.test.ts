import { describe, expect, it } from "vitest";
import { pingText, pingTone } from "./ping";

describe("the time of a ping", () => {
  it("one decimal under 10 ms, none above, a dash without a reading", () => {
    expect([2.44, 9.9, 31.4, null, undefined].map(pingText)).toEqual(["2.4 ms", "9.9 ms", "31 ms", "-", "-"]);
  });
  it("green, yellow from 100 ms, red from 300 ms, grey without a reading", () => {
    expect([0, 99.9, 100, 299, 300, null].map(pingTone)).toEqual(["ok", "ok", "warn", "warn", "bad", "off"]);
  });
});
