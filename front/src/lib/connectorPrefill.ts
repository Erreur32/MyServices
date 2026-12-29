// Passage de « Premiers pas » vers Réglages -> Connecteurs : le connecteur proposé s'y ouvre déjà rempli
// (type, nom, adresse trouvée). Lu une seule fois par l'onglet Connecteurs.
const KEY = "myservices-connector-prefill";

export interface Prefill { type: string; name: string; url: string }

/** The value a proposal gives to a field: its address, or the machine of that address for a connector that has no address of its own (local DNS) */
export function prefilled(type: { fields: { name: string }[] }, field: string, p?: Prefill | null): string | undefined {
  if (!p) return undefined;
  if (field === "url") return p.url;
  return field === "ip" && !type.fields.some((f) => f.name === "url") ? /^https?:\/\/([^:/]+)/.exec(p.url)?.[1] : undefined;
}

export function openConnector(p: Prefill): void {
  sessionStorage.setItem(KEY, JSON.stringify(p));
  location.hash = "settings/connectors";
}

// Connecteur à mettre en évidence (cadre bleu, défilement jusqu'à sa carte) : « Machines › Agents » y envoie depuis une machine lue par un connecteur
const FOCUS_KEY = "myservices-connector-focus";

export function focusConnector(type: string, name: string): void {
  try { sessionStorage.setItem(FOCUS_KEY, `${type}/${name}`); } catch { /* navigation privée : tant pis */ }
}

/** « type/nom » du connecteur à montrer, lu une seule fois */
export function takeFocus(): string {
  try { const v = sessionStorage.getItem(FOCUS_KEY) || ""; sessionStorage.removeItem(FOCUS_KEY); return v; } catch { return ""; }
}

const POINT_KEY = "myservices-connectors-pointed";

/** What a page's connector button points at: its connector types, or its category */
export interface Pointed { types: string[]; category: string }

export function pointConnectors(types: string[] = [], category = ""): void {
  try { sessionStorage.setItem(POINT_KEY, JSON.stringify({ types, category })); } catch { /* navigation privée : tant pis */ }
}

/** Read once, like the two others */
export function takePointed(): Pointed {
  try { const v = sessionStorage.getItem(POINT_KEY); sessionStorage.removeItem(POINT_KEY); return v ? (JSON.parse(v) as Pointed) : { types: [], category: "" }; } catch { return { types: [], category: "" }; }
}

/** The instances a button points at: one is opened for editing, several are listed */
export function pointedHits<I extends { type: string }>(instances: I[], categories: { type: string; category?: string }[], p: Pointed): I[] {
  const of = (type: string) => categories.find((t) => t.type === type)?.category;
  return instances.filter((i) => p.types.includes(i.type) || (!!p.category && of(i.type) === p.category));
}

/** What to show for it: the only match opened, or the list kept on its types. A tool of these types read by its machine (AdGuard over SSH) counts as a
 *  match too, so that a single connector is not shown as the only one, nor the whole list when a machine reads them all */
export function pointedTo<I extends { type: string }>(instances: I[], categories: { type: string; category?: string }[], elsewhere: { type: string }[], p: Pointed): { one?: I; only: string[] } {
  const hits = pointedHits(instances, categories, p), others = elsewhere.filter((o) => p.types.includes(o.type)).length;
  if (hits.length === 1 && !others) return { one: hits[0], only: [] };
  return { only: hits.length + others > 0 ? p.types : [] };
}

export function takePrefill(): Prefill | null {
  const raw = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  try { return raw ? (JSON.parse(raw) as Prefill) : null; } catch { return null; }
}
