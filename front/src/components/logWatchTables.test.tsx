import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LogWatch, SecurityConnector } from "../types";
import { LogviewrLogs } from "./LogviewrLogs";

const show = (log_watch?: LogWatch) => renderToStaticMarkup(<LogviewrLogs c={{ connector: "logviewr", name: "lv", label: "LogviewR", ok: true, stale: false, message: "", log_sources: 3, log_watch } as SecurityConnector} />);
const file = { machine: "web1", plugin: "apache", path: "/var/log/apache2/error.log", errors: 4, warnings: 2, s4xx: 0, s5xx: 1 };

describe("LogviewR's dashboard tools", () => {
  it("an older LogviewR shows nothing of them", () => {
    for (const t of ["Machines lues", "dernières lignes", "Lecture partielle"]) expect(show(), t).not.toContain(t);
  });
  it("its machines, the silent agent, and the errors over the last lines", () => {
    const html = show({ problems: ["web_stats : trop long"], errors: { enabled: true, lines: 500, files: [file] }, machines: [{ id: "a", name: "nas", status: "active", last_seen: 1_798_000_000, agent: "0.26.0", services: ["apache"], mute: true }] });
    for (const t of ["agent muet", "0.26.0", "500 dernières lignes", "/var/log/apache2/error.log", "Lecture partielle : web_stats"]) expect(html, t).toContain(t);
  });
  it("says when the summary is off", () => expect(show({ errors: { enabled: false, files: [] } })).toContain("désactivé dans LogviewR"));
});
