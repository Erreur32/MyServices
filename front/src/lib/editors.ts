// The editing windows any page can open: one at a time, over the page, the address untouched. « Back » leaves the page as before
// (the window closes with it), and a former address of an edit page only opens its list with the window over it.
// A followed set of backups, a found folder to follow, a machine (on one of its tabs: SSH, Agent, Connectors), a new SSH connection and a connector.
import { tx } from "./i18n";

/** The access tabs of a machine's window: each access on its own */
export type MachineTab = "ssh" | "agent" | "connectors";

export type Editor =
  | { kind: "set"; id: string }
  | { kind: "follow"; ip: string; path: string; label: string; age: number }
  | { kind: "machine"; ip: string; tab?: MachineTab }   // the window opened on that tab (agent: its frame open)
  | { kind: "ssh-new" }
  | { kind: "connector"; type: string; name: string };

// at: the address it was opened on (the window closes when the address changes); back: where closing it leads, when its address was the
// former page of the edit itself (#machines/<ip>/settings closes on #machines/<ip>)
type Open = Editor & { at: string; back?: string };

let current: Open | null = null;
let dirty = false;
const listeners = new Set<() => void>();
const savers = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

export const editorOf = (): Open | null => current;

export function openEditor(e: Editor, back?: string): void {
  current = { ...e, at: location.hash, ...(back ? { back } : {}) };
  dirty = false;
  emit();
}

export function closeEditor(): void {
  if (!current) return;
  const was = current;
  current = null;
  dirty = false;
  emit();
  if (was.back && location.hash === was.at) location.replace(was.back);
}

/** A form of the window has typed text not saved yet (its name, a free field): closing asks first */
export function markDirty(on: boolean): void {
  dirty = on;
}

/** « Close », Escape or a click beside the window: asks first when something typed is not saved */
export function askClose(): void {
  if (dirty && !confirm(tx("Des modifications ne sont pas enregistrées. Fermer quand même ?"))) return;
  closeEditor();
}

/** The address changed (a link, « Back »): the window belongs to the page it was opened on */
export function addressChanged(hash: string): void {
  if (current && hash !== current.at) closeEditor();
}

/** The window of this machine is open on its agent (a link « Install the agent »): its frame opens */
export const agentPointed = (): boolean => current?.kind === "machine" && current.tab === "agent";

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
