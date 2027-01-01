// The green line that follows an action (« ✓ search started »), shown in one place for the whole app: a pill fixed at the top centre of the
// screen, under the header (components/Toasts.tsx), visible wherever the page is scrolled. Errors keep their « Warning » window (components/form.tsx NoteLine).
export interface Toast { id: number; text: string }

export const TOAST_MS = 6000;
const MAX = 3;   // the newest ones; an older one leaves when a fourth comes
let shown: Toast[] = [], next = 1;
const listeners = new Set<(t: Toast[]) => void>();

function publish(list: Toast[]) {
  shown = list;
  listeners.forEach((f) => f(shown));
}

/** Shows `text` in the pill; the same text already shown is not doubled (two places saying the same action) */
export function toast(text: string): void {
  if (!text || shown.some((t) => t.text === text)) return;
  const t = { id: next++, text };
  publish([...shown, t].slice(-MAX));
  setTimeout(() => dismiss(t.id), TOAST_MS);
}

export function dismiss(id: number): void {
  if (shown.some((t) => t.id === id)) publish(shown.filter((t) => t.id !== id));
}

export function subscribe(f: (t: Toast[]) => void): () => void {
  listeners.add(f);
  f(shown);
  return () => { listeners.delete(f); };
}
