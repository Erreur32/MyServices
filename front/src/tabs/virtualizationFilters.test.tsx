import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { Snapshot } from "../api";

const stored: Record<string, string> = { "myservices-lang": "fr" };
vi.stubGlobal("location", { hash: "#virtualization" });
vi.stubGlobal("localStorage", { getItem: (k: string) => stored[k] ?? null, setItem: () => undefined });
const { Virtualization } = await import("./Virtualization");

const guest = (vmid: number, name: string, status: string, type = "qemu") => ({ vmid, name, status, type, node: "n1", template: false });
const page = (guests: object[]) => renderToStaticMarkup(<Virtualization onMachine={() => undefined} snap={{ me: { role: "admin" }, health: null, backups: null, data: { generated: "2026-01-01T10:00:00Z", machine_list: [], containers: [],
  virtualization: [{ connector: "proxmox", name: "pve", label: "Proxmox VE", ok: true, message: "", nodes: [{ name: "n1", online: true }], guests, storage: [] }] } } as unknown as Snapshot} />);

it("virtual machines: search and filters in the header of the list, the stopped ones hidden and one click away, even when all are", () => {
  const all = [guest(1, "web", "running"), guest(2, "old", "stopped", "lxc")];
  const html = page(all);
  for (const text of ['aria-label="Rechercher"', "Filtres", "Machines virtuelles</h3>", "old"]) expect(html).toContain(text);
  stored["myservices.virtualization.hideStopped"] = "1";
  expect(page(all)).not.toContain(">old<");
  expect(page([all[1]])).toContain("1 masquée : tout afficher");
});
