import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { niceTop, type TilePoint } from "../lib/tileHistory";
import { RateChart } from "./RateChart";

const NOW = 1_790_000_000;
const show = (points: TilePoint[]) => renderToStaticMarkup(<RateChart series={[{ id: "down", label: "Descendant", color: "red", points }]} hours={24} now={NOW} />);

describe("RateChart", () => {
  it("the scale goes up to a round figure, the last reading is written", () => {
    const html = show([[NOW - 1200, 130_000, 0], [NOW - 600, 40_000, 0]]);
    expect(html).toContain("200 Mb/s");
    expect(html).toContain("40 Mb/s");
    expect(html).not.toContain("NaN");
  });

  it("one reading is no curve: said in words", () => expect(show([[NOW - 600, 40_000, 0]])).toContain("au moins deux relevés"));

  it("round tops", () => expect([0, 1, 3, 130, 600, 1000].map(niceTop)).toEqual([1, 1, 5, 200, 1000, 1000]));
});
