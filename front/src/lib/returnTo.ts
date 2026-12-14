// The way back of a page opened from anywhere (a machine, a service): to the page it was opened from, at the same height, not always to
// its list. The addresses visited are noted (App, on every change), with how far each was scrolled; a page asks where it was entered from.
import { tx } from "./i18n";
import { navTrail } from "./tabs";

type Visit = { hash: string; y: number };

const MAX = 50;
let visits: Visit[] = [];
let swapping = false;

/** A new address (App, on every change): the one left keeps the height it was read at; after swapAddress, it takes the place of the last one */
export function noteAddress(hash: string): void {
  const swap = swapping;
  swapping = false;
  if (visits.at(-1)?.hash === hash) return;
  visits = swap && visits.length ? [...visits.slice(0, -1), { hash, y: 0 }] : [...visits, { hash, y: 0 }].slice(-MAX);
}

/** Goes to a page in place of the current one (the machine picker of a machine page): its way back stays the one of the page left */
export function swapAddress(hash: string): void {
  swapping = true;
  globalThis.location?.replace(hash);   // none in the tests
}

/** How far the current address is scrolled (App, on scroll) */
export function noteScroll(y: number): void {
  const last = visits.at(-1);
  if (last) last.y = y;
}

/** An address and the ones under it (its frames, its settings): #machines/<ip>, #machines/<ip>/watch/disk… */
export const under = (page: string) => (h: string): boolean => h === page || h.startsWith(`${page}/`);

/** The address the page was entered from: the last one before the run of addresses of the page, else none */
export function originOf(inPage: (hash: string) => boolean): Visit | undefined {
  let i = visits.length - 1;
  while (i >= 0 && inPage(visits[i].hash)) i--;
  return i >= 0 && i < visits.length - 1 ? visits[i] : undefined;
}

/** The name of a page, as its back button says it: the dashboard's own name on Home, else its menu entry */
export function pageName(hash: string): string {
  const { item, sub } = navTrail(hash);
  if (item?.id === "home") return sub?.label ?? item.label;
  return item?.label ?? tx("Retour");
}

/** The way back of a page: to where it was entered from, at the same height; opened by a link (nothing before): to its list */
export function returnTo(inPage: (hash: string) => boolean, list: string): { label: string; go: () => void } {
  const from = originOf(inPage);
  const to = from?.hash ?? `#${list.replace(/^#/, "")}`;
  return {
    label: pageName(to),
    go: () => {
      location.hash = to;
      if (from?.y) requestAnimationFrame(() => requestAnimationFrame(() => scrollTo({ top: from.y })));   // once the page is drawn
    },
  };
}

/** For the tests */
export function resetVisits(): void {
  visits = [];
  swapping = false;
}
