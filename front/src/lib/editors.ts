// The editing windows any page can open: one at a time, over the page, the address untouched. « Back » leaves the page as before
// (the window closes with it), and a former address of an edit page only opens its list with the window over it.
// Today: a followed set of backups, and a found folder to follow; a machine and a connector come next.

export type Editor =
  | { kind: "set"; id: string }
  | { kind: "follow"; ip: string; path: string; label: string; age: number };

type Open = Editor & { at: string };   // `at`: the address it was opened on; the window closes when the address changes

let current: Open | null = null;
const listeners = new Set<() => void>();
const savers = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

export const editorOf = (): Open | null => current;

export function openEditor(e: Editor): void {
  current = { ...e, at: location.hash };
  emit();
}

export function closeEditor(): void {
  if (!current) return;
  current = null;
  emit();
}

/** The address changed (a link, « Back »): the window belongs to the page it was opened on */
export function addressChanged(hash: string): void {
  if (current && hash !== current.at) closeEditor();
}

export function subscribeEditor(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** A page whose list a window changes reloads it (a set renamed, followed, removed) */
export function onEdited(fn: () => void): () => void {
  savers.add(fn);
  return () => { savers.delete(fn); };
}

export function edited(): void {
  savers.forEach((f) => f());
}
