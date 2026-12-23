// Every state a row of the services can take, by kind of row: its colour, its label and what the sentence must name
import { describe, expect, it } from "vitest";
import type { Host } from "../types";
import { secondaryDown, status } from "./status";

const row = (extra: Record<string, unknown>) => ({ id: 1, type: "proxy", enabled: true, domains: ["app.lan"], ip: "10.0.0.2", port: 8081, machine: "srv", backend: { up: true, ms: 3 }, public: { code: 200 }, ...extra }) as unknown as Host;
type Case = [what: string, extra: Record<string, unknown>, tone: string, label: string, says: string];
const check = (cases: Case[]) => it.each(cases)("%s", (_what, extra, tone, label, says) => {
  const [cls, short, text] = status(row(extra));
  expect([cls, short]).toEqual([tone, label]);
  expect(text).toContain(says);
});

describe("a row not tested", () => check([
  ["paused", { paused: "by hand" }, "off", "en pause", "by hand"],
  ["machine off on purpose", { machine_off: true }, "off", "machine éteinte", "srv"],
  ["machine off, without a name", { machine_off: true, machine: undefined }, "off", "machine éteinte", "10.0.0.2"],
  ["container stopped on purpose", { stopped: "Exited (0)" }, "off", "arrêté exprès", "Exited (0)"],
  ["disabled, backend up", { enabled: false }, "off", "désactivé", "toujours joignable"],
  ["disabled, backend down", { enabled: false, backend: { up: false } }, "off", "désactivé", "éteint"],
  ["disabled redirect", { enabled: false, type: "redirect" }, "off", "désactivé", "redirection"],
  ["disabled 404 host", { enabled: false, type: "dead" }, "off", "désactivé", "404"],
]));

describe("a 404 host, a stream", () => check([
  ["404 as wanted", { type: "dead", public: { code: 404 } }, "ok", "OK · 404 voulu", "404"],
  ["another code", { type: "dead", public: { code: 200 } }, "warn", "HTTP 200", "404 attendu"],
  ["no answer", { type: "dead", public: { err: "ConnectionRefusedError" } }, "warn", "erreur", "connexion refusée"],
  ["stream up", { type: "stream", incoming_port: 2222 }, "ok", "en ligne", "2222"],
  ["stream down", { type: "stream", backend: { up: false } }, "bad", "injoignable", "10.0.0.2:8081"],
]));

describe("a redirect", () => check([
  ["works", { type: "redirect", target: "https://b.lan", public: { code: 301 } }, "ok", "redirige", "https://b.lan"],
  ["works, final page and service known", { type: "redirect", target: "https://b.lan", public: { code: 301 }, follow: { code: 200 }, service: { kind: "docker", name: "x" } }, "ok", "redirige", "page finale 200"],
  ["final page in error", { type: "redirect", target: "https://b.lan", public: { code: 301 }, follow: { code: 503 } }, "warn", "cible 503", "503"],
  ["no answer", { type: "redirect", public: { err: "ConnectionRefusedError" } }, "bad", "erreur", "connexion refusée"],
  ["name absent from the DNS", { type: "redirect", public: { err: "gaierror" } }, "warn", "DNS absent", "DNS"],
]));

describe("a port on the machine", () => check([
  ["up", { type: "local" }, "ok", "en ligne", "3 ms"],
  ["down", { type: "local", backend: { up: false, err: "ConnectionRefusedError" } }, "bad", "down", "10.0.0.2:8081"],
  ["internal, seen running", { type: "local", listen_addr: "127.0.0.1", backend: { up: true, internal: true } }, "ok", "en ligne", "127.0.0.1:8081"],
  ["internal, not testable", { type: "local", backend: { up: null, internal: true } }, "off", "interne", "?:8081"],
]));

describe("an NPM host", () => check([
  ["fine", {}, "ok", "OK", "HTTP 200"],
  ["backend down", { backend: { up: false, err: "ConnectionRefusedError" } }, "bad", "injoignable", "connexion refusée"],
  ["502", { public: { code: 502 } }, "bad", "erreur 502", "NPM ne joint pas"],
  ["500", { public: { code: 500 } }, "bad", "erreur 500", "erreur serveur"],
  ["name absent from the DNS", { public: { err: "gaierror" } }, "warn", "DNS absent", "DNS"],
  ["lookup missed, the DNS answers", { public: { err: "gaierror", dns_ok: true } }, "off", "résolution ratée", "non testé"],
  ["connection closed", { public: { err: "RemoteDisconnected" } }, "warn", "connexion coupée", "NPM ferme"],
  ["connection closed on purpose", { closes_root: true, public: { err: "RemoteDisconnected" } }, "ok", "OK · fermé", "444"],
  ["certificate refused", { public: { err: "SSLError" } }, "warn", "certificat", "échec de la connexion chiffrée"],
  ["certificate for another name", { public: { code: 200, cert_ok: false } }, "ok", "OK", "certificat"],
  ["Docker network, answers", { backend: { up: null, internal: true } }, "ok", "OK", "testé via NPM"],
  ["Docker network, in error", { backend: { up: null, internal: true }, public: { code: 502 } }, "bad", "HTTP 502", "docker"],
  ["Docker network, silent", { backend: { up: null, internal: true }, public: {} }, "bad", "erreur", "docker"],
]));

describe("a secondary port", () => {
  check([["a site in error is only to check", { secondary: true, public: { code: 502 } }, "warn", "port muet", "port secondaire"]]);
  it("is a reason only while it is down", () => {
    expect(secondaryDown(row({ secondary: true, public: { code: 502 } }))).toBe(true);
    expect(secondaryDown(row({ secondary: true, public: { err: "SSLError" } }))).toBe(false);
    expect(secondaryDown(row({ public: { code: 502 } }))).toBe(false);
  });
});
