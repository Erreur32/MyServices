import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BackupHost } from "../types";

const seen = vi.hoisted(() => ({ rows: 0, rowKeys: [] as string[] }));
vi.mock("../components/ui", async (original) => ({
  ...await original<typeof import("../components/ui")>(),
  TableCard: (p: { rows: unknown[]; rowKeys?: string[] }) => { seen.rows = p.rows.length; seen.rowKeys = p.rowKeys ?? []; return null; },
}));
const { FoundFolders } = await import("./Backups");

describe("backup folders found", () => {
  it("names each row by its machine and folder, so that a number typed follows its folder when the table is sorted", () => {
    const host = (id: string) => ({ id, label: id }) as BackupHost;
    const row = (id: string, path: string) => ({ h: host(id), x: { path, size: 1, age: 1, covered: [] } });
    const rows = [row("nas", "/backup/b"), row("nas", "/backup/a"), row("srv", "/backup/a")] as unknown as Parameters<typeof FoundFolders>[0]["rows"];
    renderToStaticMarkup(<FoundFolders rows={rows} unlisted={3} />);
    expect(seen.rows).toBe(3);
    expect([...seen.rowKeys].sort((a, b) => a.localeCompare(b))).toEqual(["nas:/backup/a", "nas:/backup/b", "srv:/backup/a"]);
  });
});
