import { describe, expect, it } from "vitest";
import type { CheckTone } from "./cloudflare";
import { byDomain } from "./domainGroups";

const row = (name: string | null, tone: CheckTone = "ok") => ({ name, tone });
const groups = (rows: ReturnType<typeof row>[]) => byDomain(rows, (r) => r.name, (r) => r.tone);

describe("names by domain", () => {
  it("something to look at first, then from A, the local names then the other alerts last; the order inside is kept", () => {
    const got = groups([row("b.site.info"), row("nas"), row("git.serveur.fr", "bad"), row("a.site.info"), row("*.blog.fr"), row("krawl.lan"), row("serveur.fr", "warn")]);
    expect(got.map((d) => [d.key, d.rows.map((r) => r.name)])).toEqual([["serveur.fr", ["git.serveur.fr", "serveur.fr"]], ["blog.fr", ["*.blog.fr"]], ["site.info", ["b.site.info", "a.site.info"]], ["~local", ["nas", "krawl.lan"]]]);
    expect(got[0]).toMatchObject({ tone: "bad", todo: 2 });
  });
  it("a row about no name has its own group", () => {
    expect(groups([row(null, "warn"), row("x.site.info")]).map((d) => d.key)).toEqual(["~other", "site.info"]);
  });
});
