import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { NpmScriptState } from "../types";
import { NpmHandNotice, NpmScript } from "./NpmScript";

const n = (o: Partial<NpmScriptState>): NpmScriptState => ({ version: "3.6.9", latest: "3.7.2", own: true, auto: true, outdated: true, ...o });
const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("npm-api.sh dans la page Agents", () => {
  it("avis rouge seulement pour une copie posée à la main", () => {
    expect(html(<NpmHandNotice n={n({ own: false, auto: false })} path="/srv/npm/npm-api.sh" />)).toContain("/srv/npm/npm-api.sh");
    expect(html(<NpmHandNotice n={n({ own: false, auto: false, outdated: false })} />)).toContain('role="alert"');   // even up to date: nobody updates it
    expect(html(<NpmHandNotice n={n({})} />)).toBe("");
    expect(html(<NpmHandNotice n={null} />)).toBe("");
  });
  it("ligne sous l'état de mise à jour", () => {
    const noop = () => undefined;
    expect(html(<NpmScript n={n({ outdated: false, version: "3.7.2" })} busy={false} onRequest={noop} />)).toContain("npm-api.sh v3.7.2");
    expect(html(<NpmScript n={n({})} busy={false} onRequest={noop} />)).toContain("v3.6.9 → v3.7.2");
    expect(html(<NpmScript n={n({ auto: false })} busy={false} onRequest={noop} />)).toContain("<button");
    expect(html(<NpmScript n={n({ version: null, outdated: false })} busy={false} onRequest={noop} />)).toContain("npm-api.sh ?");
  });
});
