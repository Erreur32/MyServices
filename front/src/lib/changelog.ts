import { dropTrailingParens } from "./textScan";
// CHANGELOG.md -> sections par version : « ## v0.9.3 (2026-10-11) » ou « ## Unreleased (next version, not tagged yet) ».
export interface ChangelogSection { id: string; title: string; date: string | null; body: string; unreleased: boolean }

export function parseChangelog(raw: string): ChangelogSection[] {
  const out: ChangelogSection[] = [];
  const heads: { title: string; at: number; end: number }[] = [];
  let at = 0;
  for (const line of raw.split("\n")) {
    const title = /^##\s/.test(line) ? line.slice(2).trim() : "";
    if (title) heads.push({ title, at, end: at + line.length });
    at += line.length + 1;
  }
  heads.forEach((h, i) => {
    const date = /\((\d{4}-\d{2}-\d{2})\)/.exec(h.title)?.[1] ?? null;
    const unreleased = /^unreleased/i.test(h.title);
    const id = unreleased ? "unreleased" : (/^v?(\d+\.\d+\.\d+\S*)/.exec(h.title)?.[1] ?? h.title);
    out.push({ id, title: unreleased ? "Unreleased" : dropTrailingParens(h.title), date, unreleased, body: raw.slice(h.end, heads[i + 1]?.at ?? raw.length).trim() });
  });
  return out;
}
