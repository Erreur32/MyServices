// Settings › Connectors: what a compact card says, from the collection's own figures, and how the list is filtered.
import type { ConnectorInstance, ServiceStatus } from "../types";
import { connectorAdvice, type ConnectorAdvice } from "./connectorAdvice";
import { tx } from "./i18n";

export type CardTone = "ok" | "warn" | "bad" | "off" | "info";
/** Where a warning comes from: the reading by MyServices, or what the tool itself reports (a Nextcloud share) */
export type CardSource = "read" | "tool" | "";
export interface CardFigure { label: string; value: string; tone?: "ok" | "warn" | "bad" }
export interface CardView {
  tone: CardTone; state: string; source: CardSource; figures: CardFigure[]; facts: CardFigure[]; problems: string[];
}

// Plain words for what a connector counts; `facts` and `problems` are told by the card itself, the others say the same number twice
const HIDDEN = new Set(["facts", "problems", "unavailable_names", "netatmo", "devices", "home", "box", "threat_count", "bans", "stats", "metrics", "log_sources", "log_watch"]);
const WATCHED = new Set(["dead", "unavailable", "batteries_low"]);   // above zero: worth a look
const WORDS = (): Record<string, string> => ({
  hosts: tx("hôtes"), redirects: tx("redirections"), dead: tx("morts"), streams: tx("flux"), acls: tx("listes d'accès"), monitors: tx("sondes"),
  rewrites: tx("réécritures DNS"), user_rules: tx("règles"), entities: tx("entités"), unavailable: tx("indisponibles"), batteries_low: tx("piles faibles"),
  automations: tx("automatisations"), updates: tx("mises à jour"), addons: tx("modules"), machines: tx("machines"), agents: tx("agents"), alerts: tx("alertes"),
  devices: tx("appareils"), online: tx("en ligne"), unifi: "UniFi", freebox: "Freebox", jails: tx("jails"), bans_24h: tx("bannis sur 24 h"), banned_now: tx("bannis en ce moment"), threats: tx("menaces"),
  stream: tx("caméras"), modules: tx("appareils"), rooms: tx("pièces"), ai: tx("lignes IA"), host: tx("relevés"), frigate: "Frigate", checks: tx("contrôles"), environments: tx("environnements"),
});
const SHORT = 14;   // longer values wait for the open card

export function cardView(inst: ConnectorInstance, card?: ServiceStatus): CardView {
  const s = inst.status, words = WORDS();
  const counted: CardFigure[] = (s?.found ?? []).filter((f) => !HIDDEN.has(f.name) && (f.count || !WATCHED.has(f.name)))
    .map((f) => ({ label: words[f.name] ?? f.name, value: String(f.count), tone: WATCHED.has(f.name) ? "warn" : undefined }));
  const facts: CardFigure[] = (card?.facts ?? []).map((f) => ({ label: f.label, value: f.value, tone: f.tone }));
  const problems = card?.problems ?? [];
  const figures = [...facts.filter((f) => f.value.length <= SHORT), ...counted].slice(0, 3);
  const base = { figures, facts: facts.length ? facts : counted, problems, source: "" as CardSource };   // facts already tell what the counters say
  if (!inst.enabled) return { ...base, tone: "off", state: tx("Coupé") };
  if (!s) return { ...base, tone: "off", state: tx("Pas encore lu") };
  if (s.pending) return { ...base, tone: "off", state: tx("Relecture") };
  if (!s.ok) return { ...base, source: "read", tone: "bad", state: tx("En échec") };
  if (s.stale) return { ...base, source: "read", tone: "warn", state: tx("Lecture périmée") };
  if (s.standby) return { ...base, tone: "off", state: tx("En réserve") };
  if (s.warning) return { ...base, source: "read", tone: "warn", state: tx("Lecture partielle") };
  if (problems.length) return { ...base, source: "tool", tone: "info", state: problems.length > 1 ? tx("Signalé : {0} points", problems.length) : tx("Signalé : 1 point") };
  return { ...base, tone: "ok", state: tx("Lu") };
}

export interface CardNotice { text: string; tone: "bad" | "warn"; advice?: ConnectorAdvice; raw?: string }

/** What the state of a card says on hover, in the markup of the tooltips: the state as heading, its trouble, the words of the tool, then its other points */
export function noticeTip(notice: CardNotice | null, view: CardView): string | undefined {
  if (!notice) return undefined;
  const others = view.problems.filter((p) => p !== notice.text).map((p) => `• ${p}`);
  return [view.state, `[[${notice.tone}:${notice.text}]]`, ...(notice.raw && notice.raw !== notice.text ? [`\`${notice.raw}\``] : []), ...others].join("\n");
}

/** The one line a card gives to its trouble: on hover of its state, so the size of the card never depends on the length of a message */
export function cardNotice(inst: ConnectorInstance, view: CardView): CardNotice | null {
  const s = inst.status;
  if (!inst.enabled || !s || s.pending) return null;
  if (!s.ok || s.stale) {
    const advice = connectorAdvice(s.message);
    return { text: advice.short, tone: s.ok ? "warn" : "bad", advice, raw: s.message };
  }
  const point = s.warning || view.problems[0];
  return point ? { text: point, tone: "warn" } : null;
}

/** Why a connector that may stay in reserve is read all the same, for the hover of its state and its open card */
export function directLine(inst: ConnectorInstance): string | undefined {
  const s = inst.status;
  if (!inst.enabled || !s?.ok || s.stale || s.pending || s.standby || !s.direct?.length) return undefined;
  return tx("Lu en direct : {0}", s.direct.join(" ; "));
}

export const READ = "*read", TOOL = "*tool";   // chips of « My connectors »: a reading to look at (also ticked by the menu dot), a point the tool reports

/** The sentence above the list */
export function cardsTitle(views: CardView[]): string {
  const failing = views.filter((v) => v.tone === "bad").length, read = views.filter((v) => v.source === "read").length, tool = views.filter((v) => v.source === "tool").length;
  const head = failing ? tx("{0} connecteurs, {1} en échec.", views.length, failing) : tx("{0} connecteurs, aucun en échec.", views.length);
  const more = [read ? tx("{0} à revoir côté lecture", read) : "", tool ? tx("{0} signalés par l'outil", tool) : ""].filter(Boolean).join(", ");
  return more ? `${head} ${more}.` : head;
}
