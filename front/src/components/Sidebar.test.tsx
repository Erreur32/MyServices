import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Snapshot } from "../api";
import { Sidebar } from "./Sidebar";

const at = vi.hoisted(() => ({ route: "" }));   // the address, unknown to a server rendering
vi.mock("../lib/route", async (original) => ({ ...(await original<typeof import("../lib/route")>()), useRoute: () => at.route }));

const snap = (over: Record<string, unknown> = {}): Snapshot =>
  ({ me: { role: "admin" }, backups: { issues: [] }, data: {
    machine_list: [{ info: { sshd: true } }], hosts: [], services_status: [], containers: [], network: [{ unifi: {} }], virtualization: [], security: [{ id: "x" }], dns: null, ...over,
  } } as unknown as Snapshot);
const noop = () => undefined;
/** The folded groups this browser kept, for one test */
const keepFolds = (folds: Record<string, boolean>) => vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "ms.nav.groups" ? JSON.stringify(folds) : "0") });
afterEach(() => { vi.unstubAllGlobals(); at.route = ""; });

describe("Sidebar", () => {
  it("les groupes et leurs entrées, dans l'ordre", () => {
    keepFolds({ collect: false });
    const html = renderToStaticMarkup(<Sidebar snap={snap()} badges={{}} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />);
    const order = ["MyServices", "En bref", ">Accueil<", "Infrastructure", "Machines", "Réseau", "Applications", ">Services<", "Protection", "Sécurité", "Sauvegardes", "Sources de données", "Connecteurs", "Agents et SSH", "Tâches et horaires", "Administration"].map((l) => html.indexOf(l));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toContain('href="#security/overview"');   // Security opens its Overview, even with nothing to report
    const watched = renderToStaticMarkup(<Sidebar snap={snap()} badges={{ security: { warn: ["x"] } }} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />);
    expect(watched).toContain('href="#security/overview"');   // an entry with sub-pages opens its first one
    expect(html).toContain('href="#settings/connectors"');   // a category of the Collection group: its name opens its first page
    expect(html).toContain('href="#settings/tasks"');
  });
  it("the title of each group folds its pages; the settings of the app are folded at first, their dots on its title", () => {
    const html = renderToStaticMarkup(<Sidebar snap={snap()} badges={{ access: { crit: ["x"] } }} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />);
    const titles = [...html.matchAll(/<button[^>]*aria-expanded="(true|false)"[^>]*bg-line\/50[^>]*><span[^>]*>([^<]+)<\/span>(.*?)<\/button>/g)].map((m) => [m[2], m[1], m[3].includes("bg-bad")]);
    expect(titles).toEqual([["En bref", "true", false], ["Infrastructure", "true", false], ["Applications", "true", false], ["Protection", "true", false], ["Sources de données", "false", false], ["Administration", "false", true]]);
    expect(html).not.toContain("Comptes et accès");
  });
  it("the settings of the app sit in their own zone, Services stays with the applications; no zone for a viewer", () => {
    keepFolds({ collect: false });
    const draw = (role: string) => renderToStaticMarkup(<Sidebar snap={{ ...snap(), me: { role } } as unknown as Snapshot} badges={{}} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />);
    const [network, settings] = draw("admin").split("zone-app");
    expect(network).toContain(">Services<");
    expect(network).toContain("Sauvegardes");
    expect(network).not.toContain("Connecteurs");
    for (const l of ["Réglages application", "Sources de données", "Connecteurs", "Administration"]) expect(settings).toContain(l);
    expect(network).toMatch(/flex-1"><\/span><section[^>]*class="$/);   // a spacer keeps the zone at the bottom when the groups are folded
    expect(draw("viewer")).not.toContain("zone-app");
  });
  it("groups folded one after the other touch: no space left above the next title", () => {
    keepFolds({ infrastructure: true, apps: true, collect: false });
    const html = renderToStaticMarkup(<Sidebar snap={snap()} badges={{}} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />);
    const tight = [...html.matchAll(/<button[^>]*class="nav-group([^"]*)"[^>]*><span[^>]*>([^<]+)</g)].filter((m) => m[1].includes("-mt-[3px]")).map((m) => m[2]);
    expect(tight).toEqual(["Applications", "Protection"]);
  });
  it("the foot of the menu: the help, the date and time, then the published version and GitHub on its notes; the fold button has no text", () => {
    const draw = (version: string, released?: string) => renderToStaticMarkup(<Sidebar snap={{ ...snap(), me: { role: "admin", version, released } } as unknown as Snapshot} badges={{}} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />);
    expect(draw("v0.76.0-8bb46cc")).toContain(">v0.76.0<");
    expect(draw("v0.76.0-8bb46cc")).toMatch(/href="#help".*<time .*<a href="#about"[^>]*>v0\.76\.0<\/a><a href="[^"]*releases\/tag\/v0\.76\.0"/);
    expect(draw("dev", "v0.78.0")).toContain(">v0.78.0<");   // a development image: the last one published, its own stays in the header
    expect(draw("dev", "0.78.0")).toContain(">v0.78.0<");   // the label of an image may leave the « v » out
    expect(draw("dev")).not.toContain(">dev<");
    expect(draw("dev")).toMatch(/href="#help".*<time [^>]*>\d\d\/\d\d,? \d\d:\d\d<\/time>.*<a href="https:\/\/github\.com\/Erreur32\/MyServices"/);   // no published version known: the project
    expect(draw("dev")).toContain('aria-label="Réduire le menu"');
    expect(draw("dev")).not.toContain("Réduire le menu</button>");
  });
  it("une pastille cliquable sur l'entrée de l'onglet en alerte", () => {
    const html = renderToStaticMarkup(<Sidebar snap={snap()} badges={{ backups: { crit: ["x"] } }} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />);
    expect(html).toContain("Voir les problèmes");
  });
  it("une pastille sur l'entrée Connecteurs quand un connecteur est en alerte, et aucune sur l'onglet", () => {
    keepFolds({ collect: false });
    const html = renderToStaticMarkup(<Sidebar snap={snap()} badges={{ connectors: { warn: ["Connecteur **npm** (npm) : boom"] } }} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />);
    const dot = html.indexOf("Voir ce qui est à surveiller");
    expect(dot).toBeGreaterThan(html.indexOf("Connecteurs"));
    expect(html.slice(dot)).toContain("Connecteur **npm** (npm) : boom");   // the tooltip lists the alert, its names in bold
    expect(renderToStaticMarkup(<Sidebar snap={snap()} badges={{ settings: { warn: ["x"] } }} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />)).not.toContain("Voir ce qui est à surveiller");
  });
  it("deux pastilles côte à côte, rouge puis jaune, chacune avec ses alertes", () => {
    const html = renderToStaticMarkup(<Sidebar snap={snap()} badges={{ services: { crit: ["**a** ne répond plus"], warn: ["**b** : certificat"] } }} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />);
    const red = html.indexOf("Voir les problèmes"), yellow = html.indexOf("Voir ce qui est à surveiller");
    expect(red).toBeGreaterThan(0);
    expect(yellow).toBeGreaterThan(red);
    expect(html.slice(red, yellow)).toContain("**a** ne répond plus");
    expect(html.slice(red, yellow)).not.toContain("certificat");
    expect(html.slice(yellow)).toContain("**b** : certificat");
  });
  it("the Diagnostic of the open topic carries its own dot, inside its line", () => {
    at.route = "#backups/overview";
    const late = { ...snap(), backups: { issues: [{ set: "nas", set_id: "a", level: "warn", text: "en retard" }] } } as unknown as Snapshot;
    const html = renderToStaticMarkup(<Sidebar snap={late} badges={{}} onNavigate={noop} onBadge={noop} mobileOpen onClose={noop} />);
    expect(html).toMatch(/>Diagnostic<span class="ml-auto[^>]*><span title="1 à surveiller[^>]*bg-warn/);
  });
  it("en tiroir (téléphone) : un fond qui ferme le menu", () => {
    const html = renderToStaticMarkup(<Sidebar snap={snap()} badges={{}} onNavigate={noop} onBadge={noop} mobileOpen onClose={noop} />);
    expect(html).toContain("Fermer le menu");
  });
});

describe("tooltip of a menu dot", () => {
  it("counts its alerts in its heading, keeps machines and services in bold, ends on the click", () => {
    const html = renderToStaticMarkup(<Sidebar snap={snap()} badges={{ machines: { crit: ["[[m:ha|machines/10.0.0.20]] ne répond plus : coupés avec elle, le service **Home Assistant**", "[[m:nas]] disque plein"] } }} onNavigate={noop} onBadge={noop} mobileOpen={false} onClose={noop} />);
    expect(html).toContain("2 problèmes à regarder\n• **ha** ne répond plus : coupés avec elle, le service **Home Assistant**\n• **nas** disque plein\n[[act:Cliquer pour voir les éléments concernés]]");
    expect(html).toContain("data-tip-large");
  });
});
