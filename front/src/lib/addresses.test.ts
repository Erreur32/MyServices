// Every address of the app written in the sources, page or server, leads to a page of the menu: a renamed page leaves no dead link behind.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NAV, activeNav } from "./tabs";

const FRONT = join(__dirname, ".."), SERVER = join(__dirname, "../../../msv");   // the server is not there while the image builds the front
/** Pages out of the menu: the account menu, the assistant, and the former addresses the app sends elsewhere itself */
const APART = new Set(["profile", "help", "assistant", "setup", "audit", "logs", "fail2ban", "home"]);
/** Former addresses a page only recognises, to open its new place; « #settings/ » is a prefix being tested */
const FORMER = new Set(["#services/watch", "#network/watch", "#cloudflare/checks", "#stream/overview", "#settings/agents/<ip>", "#settings"]);
/** An address in a string: "#dns", `#machines/${ip}`, `${base}/#history/events`, href: "settings/alerts/channels" */
const ADDRESS = /["'`/](#[a-z][a-z0-9]+(?:\/[^"'`\s)?]*)?)["'`]|\bhref: "([a-z]+\/[a-z/]+)"/g;

const sources = (dir: string, ext: RegExp): string[] => readdirSync(dir, { recursive: true, encoding: "utf-8" })
  .filter((f) => ext.test(f) && !f.includes(".test.")).map((f) => join(dir, f));

function addressesOf(file: string): string[] {
  const text = readFileSync(file, "utf-8");
  return [...text.matchAll(ADDRESS)].map((m) => (m[1] ?? `#${m[2]}`).split("${")[0].replace(/\/$/, "")).filter((a) => !/^#[0-9a-f]{3,8}$/.test(a));   // a colour is no address
}

describe("the addresses written in the sources", () => {
  const found = [...sources(FRONT, /\.tsx?$/), ...(existsSync(SERVER) ? sources(SERVER, /\.py$/) : [])].flatMap((f) => addressesOf(f).map((a) => ({ f, a })));
  it("are found, on the server side too when it is there", () => {
    expect(found.length).toBeGreaterThan(80);
    expect(found.some((x) => x.f.startsWith(SERVER))).toBe(existsSync(SERVER));
  });
  it("all lead to a page", () => {
    const dead = found.filter(({ a }) => !APART.has(a.slice(1).split("/")[0]) && !activeNav(a, NAV) && !FORMER.has(a));
    expect(dead).toEqual([]);
  });
});
